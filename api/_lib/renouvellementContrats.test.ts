import { describe, it, expect, beforeAll } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, format } from 'date-fns';
import {
  MARGE_RENOUVELLEMENT_JOURS,
  calculerNouvelleDateFin,
  calculerDebutGeneration,
  calculerSeancesARenouveler,
  chargerContratsEligibles,
  renouvelerUnContrat,
  renouvelerContratsEligibles,
  type ContratEligible,
} from './renouvellementContrats.js';
import { rythmeDuContrat } from '../../src/lib/rythmeContrat.js';

// Le cron tourne sur Vercel (Node en UTC) — on fixe le fuseau du test pour
// refléter ça, indépendamment du fuseau de la machine qui exécute la suite.
// Sans ça, un range d'un an (le cas normal ici, +1 an à chaque renouvellement)
// traverse forcément un changement d'heure DST : genererDatesSeances
// (src/utils/horaires.ts) compare current.getDay() (lu en heure LOCALE) à
// dateStr (dérivé de .toISOString(), en UTC) — sur un poste réglé sur un
// fuseau à décalage positif observant le DST (ex: Europe/Paris), ces deux
// horloges se désynchronisent pendant la période d'heure d'été et
// génère des dates dont l'étiquette (le jour du mois) ne correspond plus au
// jour de la semaine testé. Bug préexistant dans horaires.ts, sans impact en
// production (le cron tourne en UTC sur Vercel) mais qui affecte
// potentiellement la génération manuelle (PlanningGrilleView / ModalInsererPatient,
// exécutée dans le navigateur de Pierre, donc dans SON fuseau) — hors
// périmètre de cette tâche, signalé séparément plutôt que corrigé ici.
beforeAll(() => {
  process.env.TZ = 'UTC';
});

// ── Faux client Supabase en mémoire ─────────────────────────────────────────
// Simule juste assez de l'API supabase-js pour ce module : select/eq/neq/lte
// (lecture filtrée), insert (ajoute des lignes), update+eq (modifie les
// lignes correspondantes). Les tables sont de simples tableaux mutables —
// ce qui permet de vérifier l'idempotence en relisant l'état après coup.
type Table = 'contrats' | 'seances' | 'participants' | 'praticiens' | 'evenements_agenda';
type Row = Record<string, unknown>;
type Filtre = { field: string; kind: 'eq' | 'neq' | 'lte' | 'gte' | 'in'; value: unknown };

function creerSupabaseFake(initial: { contrats?: Row[]; seances?: Row[]; participants?: Row[]; praticiens?: Row[]; evenements_agenda?: Row[] }) {
  const store: Record<Table, Row[]> = {
    contrats: (initial.contrats ?? []).map(r => ({ ...r })),
    seances: (initial.seances ?? []).map(r => ({ ...r })),
    participants: (initial.participants ?? []).map(r => ({ ...r })),
    praticiens: (initial.praticiens ?? []).map(r => ({ ...r })),
    evenements_agenda: (initial.evenements_agenda ?? []).map(r => ({ ...r })),
  };

  function matches(row: Row, filtres: Filtre[]) {
    return filtres.every(f => {
      if (f.kind === 'eq') return row[f.field] === f.value;
      if (f.kind === 'neq') return row[f.field] !== f.value;
      if (f.kind === 'lte') return (row[f.field] as string) <= (f.value as string);
      if (f.kind === 'gte') return (row[f.field] as string) >= (f.value as string);
      if (f.kind === 'in') return (f.value as unknown[]).includes(row[f.field]);
      return true;
    });
  }

  function from(table: Table) {
    const filtres: Filtre[] = [];
    let mode: 'select' | 'insert' | 'update' = 'select';
    let insertRows: Row[] = [];
    let updatePatch: Row = {};

    const builder = {
      select() { mode = 'select'; return builder; },
      eq(field: string, value: unknown) { filtres.push({ field, kind: 'eq', value }); return builder; },
      neq(field: string, value: unknown) { filtres.push({ field, kind: 'neq', value }); return builder; },
      lte(field: string, value: unknown) { filtres.push({ field, kind: 'lte', value }); return builder; },
      gte(field: string, value: unknown) { filtres.push({ field, kind: 'gte', value }); return builder; },
      in(field: string, value: unknown[]) { filtres.push({ field, kind: 'in', value }); return builder; },
      insert(rows: Row[]) { mode = 'insert'; insertRows = rows; return builder; },
      update(patch: Row) { mode = 'update'; updatePatch = patch; return builder; },
      then(resolve: (v: { data: Row[]; error: null } | { error: null }) => void) {
        if (mode === 'select') {
          resolve({ data: store[table].filter(r => matches(r, filtres)), error: null });
        } else if (mode === 'insert') {
          for (const row of insertRows) {
            store[table].push({ id: `gen-${store[table].length}-${Math.random().toString(36).slice(2)}`, ...row });
          }
          resolve({ error: null });
        } else if (mode === 'update') {
          for (const row of store[table]) {
            if (matches(row, filtres)) Object.assign(row, updatePatch);
          }
          resolve({ error: null });
        }
      },
    };
    return builder;
  }

  return { client: { from } as unknown as SupabaseClient, store };
}

function contrat(overrides: Partial<ContratEligible & { duree_indeterminee: boolean; statut: string }> = {}) {
  return {
    id: 'contrat-1',
    participant_id: 'participant-1',
    praticien_id: 'praticien-1',
    date_debut: '2025-01-05',
    date_fin: '2026-01-05',
    periodicite: 'semaine',
    jours_fixe: ['lun', 'mer', 'ven'],
    nb_seances_semaine: 3,
    durees_seances: [45, 45, 60],
    heure_debut: '09:00',
    duree_indeterminee: true,
    statut: 'actif',
    ...overrides,
  };
}

function participant(overrides: Row = {}) {
  return {
    id: 'participant-1',
    adresse_rue: '12 rue des Lilas',
    adresse_code_postal: '75011',
    adresse_ville: 'Paris',
    coordonnees_lat: 48.86,
    coordonnees_lng: 2.35,
    ...overrides,
  };
}

describe('calculerNouvelleDateFin', () => {
  it('prolonge d\'exactement un an, même jour et mois', () => {
    expect(calculerNouvelleDateFin('2026-01-05')).toBe('2027-01-05');
  });
});

describe('calculerDebutGeneration', () => {
  it('reprend le lendemain de l\'ancienne date_fin quand elle est future', () => {
    expect(calculerDebutGeneration('2026-09-20', '2026-09-11')).toBe('2026-09-21');
  });

  it('ne remonte jamais avant aujourd\'hui pour un contrat déjà expiré (remédiation)', () => {
    expect(calculerDebutGeneration('2026-03-01', '2026-09-11')).toBe('2026-09-11');
  });
});

describe('calculerSeancesARenouveler (pure, selon le rythme donné)', () => {
  const base = {
    debutGeneration: '2026-01-06',
    finGeneration: '2026-01-31',
    periodicite: 'semaine' as const,
    participantId: 'participant-1',
    praticienId: 'praticien-1',
    contratId: 'contrat-1',
    adresse: '12 rue des Lilas, 75011, Paris',
    coordonnees: { lat: 48.86, lng: 2.35 },
  };
  const rythmeContrat = (joursFixe: string[], dureesSeances: number[]) =>
    rythmeDuContrat({ dateDebut: '2025-01-05', joursFixe, dureesSeances, heureDebut: '09:00' });

  it('génère une occurrence par jour déclaré, avec la durée correspondante dans l\'ordre chronologique', () => {
    const nouvelles = calculerSeancesARenouveler({
      ...base,
      datesCouvertes: [],
      rythme: rythmeContrat(['ven', 'lun'], [45, 60]), // ordre de saisie quelconque : 45 = lundi, 60 = vendredi
    });
    const lundis = nouvelles.filter(s => new Date(s.date + 'T12:00').getDay() === 1);
    const vendredis = nouvelles.filter(s => new Date(s.date + 'T12:00').getDay() === 5);
    expect(lundis.every(s => s.duree_minutes === 45)).toBe(true);
    expect(vendredis.every(s => s.duree_minutes === 60)).toBe(true);
    expect(nouvelles.every(s => s.heure_debut === '09:00' && s.adresse === base.adresse)).toBe(true);
  });

  it('ne génère rien sans aucun créneau (cas intercepté avant appel par renouvelerUnContrat)', () => {
    expect(calculerSeancesARenouveler({ ...base, datesCouvertes: [], rythme: rythmeContrat([], [45]) })).toEqual([]);
  });

  it('exclut les dates déjà couvertes (idempotence)', () => {
    const premier = calculerSeancesARenouveler({ ...base, datesCouvertes: [], rythme: rythmeContrat(['lun'], [45]) });
    expect(premier.length).toBeGreaterThan(0);
    const deuxieme = calculerSeancesARenouveler({ ...base, datesCouvertes: premier.map(s => s.date), rythme: rythmeContrat(['lun'], [45]) });
    expect(deuxieme).toEqual([]);
  });
});

describe('renouvelerUnContrat (avec faux Supabase)', () => {
  it('étend date_fin et génère les séances d\'après jours_fixe/durees_seances/heure_debut du contrat', async () => {
    const { client, store } = creerSupabaseFake({ participants: [participant()] });
    const c = contrat({ date_fin: '2026-01-05' });

    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');

    expect('erreur' in resultat).toBe(false);
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');
    expect(resultat.nouvelleDateFin).toBe('2027-01-05');
    expect(resultat.seancesCreees).toBeGreaterThan(0);

    const nouvelles = store.seances.filter(s => s.statut === 'planifiee');
    expect(nouvelles.length).toBe(resultat.seancesCreees);
    for (const s of nouvelles) {
      expect((s.date as string) > '2026-01-05').toBe(true);
      expect(s.heure_debut).toBe('09:00');
      expect(s.adresse).toBe('12 rue des Lilas, 75011, Paris');
    }
  });

  it('suit le rythme réel de l\'agenda et remet le contrat d\'accord (retour de Pierre du 20/12/2026)', async () => {
    // Contrat déclaré lundi 09:00, 1 par semaine ; l'agenda dit jeudi 14:00, 60 min, depuis 8 semaines.
    const jeudis = ['2025-11-13', '2025-11-20', '2025-11-27', '2025-12-04', '2025-12-11', '2025-12-18', '2025-12-25', '2026-01-01'];
    const c = contrat({ date_fin: '2026-01-05', jours_fixe: ['lun'], nb_seances_semaine: 1, durees_seances: [45] });
    const { client, store } = creerSupabaseFake({
      participants: [participant()],
      contrats: [c],
      seances: jeudis.map(date => ({ contrat_id: 'contrat-1', statut: 'realisee', date, heure_debut: '14:00:00', heure_fin: '15:00:00', duree_minutes: 60, type: 'seance' })),
    });
    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');
    expect(resultat.sourceRythme).toBe('agenda');
    const nouvelles = store.seances.filter(s => s.statut === 'planifiee');
    expect(nouvelles.length).toBe(52);
    expect(nouvelles.every(s => new Date((s.date as string) + 'T12:00').getDay() === 4 && s.heure_debut === '14:00' && s.heure_fin === '15:00' && s.duree_minutes === 60)).toBe(true);
    expect(store.contrats[0]).toMatchObject({ date_fin: '2027-01-05', jours_fixe: ['jeu'], durees_seances: [60], nb_seances_semaine: 1, heure_debut: '14:00' });
  });

  it("ne baisse jamais la fréquence : agenda régulier à 1 séance, contrat à 3, le contrat fait foi", async () => {
    const jeudis = ['2025-11-13', '2025-11-20', '2025-11-27', '2025-12-04', '2025-12-11', '2025-12-18', '2025-12-25', '2026-01-01'];
    const { client, store } = creerSupabaseFake({
      participants: [participant()],
      contrats: [contrat({ date_fin: '2026-01-05' })],
      seances: jeudis.map(date => ({ contrat_id: 'contrat-1', statut: 'realisee', date, heure_debut: '14:00', heure_fin: '15:00', duree_minutes: 60, type: 'seance' })),
    });
    const resultat = await renouvelerUnContrat(client, contrat({ date_fin: '2026-01-05' }), '2026-01-02');
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');
    expect(resultat.sourceRythme).toBe('contrat');
    expect(store.contrats[0]).toMatchObject({ jours_fixe: ['lun', 'mer', 'ven'], nb_seances_semaine: 3 });
  });

  it('trois reports au jeudi ne font jamais passer le contrat à 2 séances par semaine', async () => {
    const c = contrat({ date_fin: '2026-01-05', jours_fixe: ['mar'], nb_seances_semaine: 1, durees_seances: [45], heure_debut: '10:00' });
    const mardis = ['2025-11-18', '2025-11-25', '2025-12-02', '2025-12-09', '2025-12-16', '2025-12-23', '2025-12-30'];
    const { client, store } = creerSupabaseFake({
      participants: [participant()],
      contrats: [c],
      seances: [
        ...mardis.map((date, i) => ({ contrat_id: 'contrat-1', statut: i >= 4 ? 'reportee' : 'realisee', date, heure_debut: '10:00', heure_fin: '10:45', duree_minutes: 45, type: 'seance' })),
        ...['2025-12-18', '2025-12-25', '2026-01-01'].map(date => ({ contrat_id: 'contrat-1', statut: 'realisee', date, heure_debut: '10:00', heure_fin: '10:45', duree_minutes: 45, type: 'seance' })),
      ],
    });
    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');
    expect(resultat.sourceRythme).toBe('contrat');
    expect(store.contrats[0]).toMatchObject({ jours_fixe: ['mar'], nb_seances_semaine: 1 });
    // Mardis du 06/01/2026 au 05/01/2027 inclus (deux mardis) : 53, un seul par semaine.
    expect(store.seances.filter(s => s.statut === 'planifiee')).toHaveLength(53);
  });

  it('une séance annulée occupe sa date mais compte pour le rythme', async () => {
    const mardis = ['2025-12-02', '2025-12-09', '2025-12-16', '2025-12-23', '2025-12-30'];
    const c = contrat({ date_fin: '2026-01-05', jours_fixe: ['lun'], nb_seances_semaine: 1, durees_seances: [45] });
    const { client, store } = creerSupabaseFake({
      participants: [participant()],
      contrats: [c],
      seances: [
        ...mardis.map((date, i) => ({ contrat_id: 'contrat-1', statut: i >= 3 ? 'annulee' : 'realisee', date, heure_debut: '10:00', heure_fin: '10:45', duree_minutes: 45, type: 'seance' })),
        { contrat_id: 'contrat-1', statut: 'annulee', date: '2026-01-13', heure_debut: '10:00', heure_fin: '10:45', duree_minutes: 45, type: 'seance' },
      ],
    });
    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');
    expect(resultat.sourceRythme).toBe('agenda');
    const creees = store.seances.filter(s => s.statut === 'planifiee').map(s => s.date as string);
    // L'annulation du 13/01 ne bloque pas la date : une séance planifiée y est recréée.
    expect(creees).toContain('2026-01-13');
    expect(creees.every(d => new Date(d + 'T12:00').getDay() === 2)).toBe(true);
  });

  it('des séances isolées (une seule par créneau) ne remplacent pas le rythme du contrat', async () => {
    // Historique : seulement lundi et mercredi (2 séances/semaine), alors que
    // le contrat déclare 3 jours (lun, mer, ven). La génération doit suivre
    // les 3 jours du contrat, jamais se limiter aux 2 jours vus en historique.
    const { client, store } = creerSupabaseFake({
      participants: [participant()],
      seances: [
        { contrat_id: 'contrat-1', statut: 'realisee', date: '2025-12-01', heure_debut: '09:00', heure_fin: '09:45', duree_minutes: 45, type: 'seance', adresse: 'ancienne adresse jamais réutilisée' },
        { contrat_id: 'contrat-1', statut: 'realisee', date: '2025-12-03', heure_debut: '09:00', heure_fin: '09:45', duree_minutes: 45, type: 'seance', adresse: 'ancienne adresse jamais réutilisée' },
      ],
    });
    const c = contrat({ date_fin: '2026-01-05', jours_fixe: ['lun', 'mer', 'ven'], nb_seances_semaine: 3, durees_seances: [45, 45, 60] });

    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');

    const nouvelles = store.seances.filter(s => s.statut === 'planifiee');
    const joursVus = new Set(nouvelles.map(s => new Date((s.date as string) + 'T12:00').getDay()));
    // 1 = lundi, 3 = mercredi, 5 = vendredi : les 3 jours du CONTRAT doivent
    // apparaître, y compris vendredi qui n'existait jamais dans l'historique.
    expect(joursVus.has(1)).toBe(true);
    expect(joursVus.has(3)).toBe(true);
    expect(joursVus.has(5)).toBe(true);

    // L'adresse vient du participant ACTUEL, jamais de l'instantané historique.
    for (const s of nouvelles) expect(s.adresse).toBe('12 rue des Lilas, 75011, Paris');
  });

  it('sans aucune séance existante, génère quand même le motif déclaré (aucune dépendance à l\'historique)', async () => {
    const { client, store } = creerSupabaseFake({ participants: [participant()] });
    const c = contrat({ date_fin: '2026-01-05' });
    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');
    if (!('seancesCreees' in resultat)) throw new Error('résultat inattendu');
    expect(resultat.seancesCreees).toBeGreaterThan(0);
    expect(store.seances.length).toBe(resultat.seancesCreees);
  });

  it('exécuté deux fois de suite (course cron/génération manuelle) ne crée aucun doublon', async () => {
    const { client, store } = creerSupabaseFake({ participants: [participant()] });
    const c = contrat({ date_fin: '2026-01-05' });

    const premier = await renouvelerUnContrat(client, c, '2026-01-02');
    const second = await renouvelerUnContrat(client, c, '2026-01-02');

    if (!('seancesCreees' in premier) || !('seancesCreees' in second)) throw new Error('résultat inattendu');
    expect(premier.seancesCreees).toBeGreaterThan(0);
    expect(second.seancesCreees).toBe(0);

    const dates = store.seances.map(s => s.date);
    expect(dates.length).toBe(new Set(dates).size);
  });

  it.each([[[]], [null]])('contrat à jours variables (jours_fixe %j) : prolongé, sans créer de séance', async jours_fixe => {
    const c = contrat({ jours_fixe, date_fin: '2026-01-05' });
    const { client, store } = creerSupabaseFake({ participants: [participant()], contrats: [c] });

    const resultat = await renouvelerUnContrat(client, c, '2026-01-02');

    expect(resultat).toMatchObject({ contratId: 'contrat-1', nouvelleDateFin: '2027-01-05', seancesCreees: 0 });
    expect(store.seances.length).toBe(0);
    expect(store.contrats.find(x => x.id === 'contrat-1')?.date_fin).toBe('2027-01-05');
  });
});

describe('jours non travaillés et heures par jour (23/12/2026)', () => {
  const venMar = contrat({ jours_fixe: ['mar', 'ven'], nb_seances_semaine: 2, durees_seances: [45, 60], heure_debut: '09:00', date_debut: '2025-12-20', date_fin: '2026-12-20' });

  it('saute les fériés décochés et les absences posées ; les autres fériés sont créés', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [venMar], participants: [{ id: 'participant-1' }],
      praticiens: [{ id: 'praticien-1', feries_territoire: null, feries_non_travailles: ['noel'] }],
      evenements_agenda: [
        { praticien_id: 'praticien-1', type: 'indisponibilite', date: '2026-12-29', heure_debut: '00:00:00', heure_fin: '23:59:00' },
        { praticien_id: 'praticien-1', type: 'indisponibilite', date: '2027-01-05', heure_debut: '12:00', heure_fin: '14:00' },
      ],
    });
    await renouvelerUnContrat(client, venMar, '2026-12-20');
    const dates = store.seances.map(s => s.date);
    expect(dates).not.toContain('2026-12-25'); // Noël, décoché
    expect(dates).not.toContain('2026-12-29'); // absence d'une journée
    expect(dates).toContain('2027-01-01'); // férié travaillé
    expect(dates).toContain('2027-01-05'); // indisponible deux heures seulement
  });

  it('garde l’heure de chaque jour quand l’agenda ne dit rien', async () => {
    const c = { ...venMar, heures_seances: ['09:00', '14:30'] };
    const { client, store } = creerSupabaseFake({ contrats: [c], participants: [{ id: 'participant-1' }] });
    await renouvelerUnContrat(client, c, '2026-12-20');
    expect(new Set(store.seances.map(s => `${new Date(`${s.date}T12:00Z`).getUTCDay()} ${s.heure_debut}`))).toEqual(new Set(['2 09:00', '5 14:30']));
  });
});

describe('chargerContratsEligibles / renouvelerContratsEligibles (avec faux Supabase)', () => {
  it('ne sélectionne que duree_indeterminee=true ET statut=actif ET date_fin <= seuil', async () => {
    const { client } = creerSupabaseFake({
      contrats: [
        contrat({ id: 'a', duree_indeterminee: true, statut: 'actif', date_fin: '2026-09-15' }),
        contrat({ id: 'b', duree_indeterminee: false, statut: 'actif', date_fin: '2026-09-15' }),
        contrat({ id: 'c', duree_indeterminee: true, statut: 'suspendu', date_fin: '2026-09-15' }),
        contrat({ id: 'd', duree_indeterminee: true, statut: 'actif', date_fin: '2027-06-01' }),
      ],
    });
    const eligibles = await chargerContratsEligibles(client, '2026-09-16');
    expect(eligibles.map(c => c.id)).toEqual(['a']);
  });

  it('exclut explicitement un contrat suspendu ET un contrat terminé, même à durée indéterminée et à échéance', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [
        contrat({ id: 'pause', duree_indeterminee: true, statut: 'suspendu', date_fin: '2026-03-01' }),
        contrat({ id: 'fini', duree_indeterminee: true, statut: 'termine', date_fin: '2026-03-01' }),
      ],
    });
    const seuil = format(addDays(new Date('2026-09-11'), -1), 'yyyy-MM-dd');
    const resultats = await renouvelerContratsEligibles(client, seuil, '2026-09-11');
    expect(resultats).toEqual([]);
    expect(store.contrats.find(c => c.id === 'pause')?.date_fin).toBe('2026-03-01');
    expect(store.contrats.find(c => c.id === 'fini')?.date_fin).toBe('2026-03-01');
  });

  it('un contrat non-indéterminé n\'est jamais touché, même déjà expiré', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [contrat({ id: 'normal', duree_indeterminee: false, date_fin: '2026-01-01' })],
    });
    const seuil = format(addDays(new Date('2026-09-11'), -1), 'yyyy-MM-dd');
    const resultats = await renouvelerContratsEligibles(client, seuil, '2026-09-11');
    expect(resultats).toEqual([]);
    expect(store.contrats[0].date_fin).toBe('2026-01-01');
  });

  it('un contrat déjà expiré au moment du déploiement est remis en état (remédiation)', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [contrat({ id: 'expire', date_fin: '2026-03-01' })],
      participants: [participant()],
    });
    const aujourdhui = '2026-09-11';
    const seuilDejaExpire = format(addDays(new Date(aujourdhui), -1), 'yyyy-MM-dd');

    const resultats = await renouvelerContratsEligibles(client, seuilDejaExpire, aujourdhui);

    expect(resultats.length).toBe(1);
    const [r] = resultats;
    if (!('seancesCreees' in r)) throw new Error('résultat inattendu');
    expect(r.nouvelleDateFin).toBe('2027-03-01');

    const contratMisAJour = store.contrats.find(c => c.id === 'expire');
    expect(contratMisAJour?.date_fin).toBe('2027-03-01');

    const nouvelles = store.seances.filter(s => s.statut === 'planifiee');
    for (const s of nouvelles) expect((s.date as string) >= aujourdhui).toBe(true);
  });

  it('le cron marge-based sélectionne un contrat qui expire bientôt, pas seulement les déjà-expirés', async () => {
    const { client } = creerSupabaseFake({
      contrats: [contrat({ id: 'bientot', date_fin: '2026-09-14' })],
      participants: [participant()],
    });
    const aujourdhui = '2026-09-11';
    const seuil = format(addDays(new Date(aujourdhui), MARGE_RENOUVELLEMENT_JOURS), 'yyyy-MM-dd');
    const resultats = await renouvelerContratsEligibles(client, seuil, aujourdhui);
    expect(resultats.length).toBe(1);
  });
});

// ── Bénéficiaires archivés ───────────────────────────────────────────────────

// L'archivage arrête le renouvellement automatique, sans toucher au contrat : il garde son
// statut et sa date de fin, et un désarchivage reprend sans réparation. Cas réel qui a motivé
// ce test : en production, un bénéficiaire archivé (43f24e0e) a un contrat actif à durée
// indéterminée qui arrive à échéance le 09/12/2026 — sans exclusion, le cron l'aurait prolongé
// d'un an et aurait créé un an de séances planifiées, en silence.
describe('bénéficiaires archivés (avec faux Supabase)', () => {
  // « aujourd'hui » = 05/12/2026 → seuil du cron = aujourd'hui + 5 jours = 10/12/2026 : l'échéance
  // du 09/12 est dans la fenêtre de renouvellement.
  const AUJOURDHUI = '2026-12-05';
  const SEUIL = '2026-12-10';

  function contratArchive() {
    return contrat({ id: 'contrat-archive', participant_id: 'p-archive', date_fin: '2026-12-09' });
  }

  it('exclut le contrat à durée indéterminée d’un archivé, même à échéance (cas 43f24e0e)', async () => {
    const { client } = creerSupabaseFake({
      contrats: [
        contratArchive(),
        contrat({ id: 'contrat-actif', participant_id: 'p-actif', date_fin: '2026-12-09' }),
      ],
      participants: [participant({ id: 'p-archive', archive: true }), participant({ id: 'p-actif', archive: false })],
    });
    const eligibles = await chargerContratsEligibles(client, SEUIL);
    expect(eligibles.map(c => c.id)).toEqual(['contrat-actif']);
  });

  it('le renouvellement complet ne touche pas au contrat ni aux séances d’un archivé', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [contratArchive()],
      participants: [participant({ id: 'p-archive', archive: true })],
      seances: [{ id: 's1', contrat_id: 'contrat-archive', participant_id: 'p-archive', date: '2026-12-07', statut: 'planifiee' }],
    });
    const resultats = await renouvelerContratsEligibles(client, SEUIL, AUJOURDHUI);
    expect(resultats).toEqual([]);
    const c = store.contrats[0];
    expect(c.date_fin).toBe('2026-12-09');      // pas prolongé
    expect(c.statut).toBe('actif');              // statut inchangé : pas de clôture forcée
    expect(store.seances).toHaveLength(1);       // aucune séance créée, celle qui existe est intacte
    expect(store.seances[0].statut).toBe('planifiee');
  });

  it('contre-épreuve : le même contrat, bénéficiaire NON archivé, est bien renouvelé', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [contratArchive()],
      participants: [participant({ id: 'p-archive', archive: false })],
    });
    const resultats = await renouvelerContratsEligibles(client, SEUIL, AUJOURDHUI);
    expect(resultats).toHaveLength(1);
    expect('nouvelleDateFin' in resultats[0]).toBe(true);
    expect(store.contrats[0].date_fin).toBe('2027-12-09');
    expect(store.seances.length).toBeGreaterThan(0);
  });

  it('désarchivage : le contrat repart au passage suivant, sans réparation', async () => {
    const { client, store } = creerSupabaseFake({
      contrats: [contratArchive()],
      participants: [participant({ id: 'p-archive', archive: true })],
    });
    expect(await renouvelerContratsEligibles(client, SEUIL, AUJOURDHUI)).toEqual([]);

    // désarchivage (rien d'autre n'est modifié : ni contrat, ni séances)
    store.participants[0].archive = false;

    const resultats = await renouvelerContratsEligibles(client, SEUIL, AUJOURDHUI);
    expect(resultats).toHaveLength(1);
    expect(store.contrats[0].date_fin).toBe('2027-12-09');
    expect(store.contrats[0].statut).toBe('actif');
  });

  it('mélange : seuls les contrats des archivés sont écartés', async () => {
    const { client } = creerSupabaseFake({
      contrats: [
        contrat({ id: 'c1', participant_id: 'p1', date_fin: '2026-12-08' }),
        contrat({ id: 'c2', participant_id: 'p2', date_fin: '2026-12-08' }),
        contrat({ id: 'c3', participant_id: 'p3', date_fin: '2026-12-08' }),
      ],
      participants: [
        participant({ id: 'p1', archive: false }), participant({ id: 'p2', archive: true }), participant({ id: 'p3' }),
      ],
    });
    expect((await chargerContratsEligibles(client, SEUIL)).map(c => c.id).sort()).toEqual(['c1', 'c3']);
  });

  it('état d’archivage illisible : lève et ne renouvelle rien (jamais « personne n’est archivé »)', async () => {
    const { client: base, store } = creerSupabaseFake({
      contrats: [contratArchive()],
      participants: [participant({ id: 'p-archive', archive: true })],
    });
    const client = {
      from: (table: string) => table === 'participants'
        ? { select: () => ({ in: () => ({ eq: () => Promise.resolve({ data: null, error: { message: 'panne' } }) }) }) }
        : (base as unknown as { from: (t: string) => unknown }).from(table),
    } as unknown as SupabaseClient;

    await expect(chargerContratsEligibles(client, SEUIL)).rejects.toThrow(/archivage/);
    await expect(renouvelerContratsEligibles(client, SEUIL, AUJOURDHUI)).rejects.toThrow(/archivage/);
    expect(store.contrats[0].date_fin).toBe('2026-12-09');
    expect(store.seances).toHaveLength(0);
  });
});
