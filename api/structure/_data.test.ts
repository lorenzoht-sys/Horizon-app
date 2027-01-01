// GET /api/structure/data : portail structure par lien à token (lot Q-72, 2026-12-18).
//
// Fichier préfixé `_` : tout ce qui est sous api/ sans underscore devient une
// fonction Vercel (plafond de 12, même convention que api/patient/_me.test.ts).
//
// La route lit avec la clé service_role, donc SANS RLS : le seul rempart entre
// un lien et les données de santé d'une structure, ce sont la validation du
// token et les filtres que la route pose elle-même. Ces tests figent donc :
//   - qu'aucune donnée métier n'est lue avant la validation du token ni après
//     un refus (méthode, token, structure inactive ou expirée, rate-limit) ;
//   - que chaque lecture est bornée au périmètre de CE token (structure,
//     praticien, bénéficiaires de la structure, cours de la structure) ;
//   - que les colonnes internes (code d'accès, dossier médical, notes du
//     praticien, mesures brutes des bilans) ne sont ni demandées ni renvoyées.
//
// structureAuth.ts n'est PAS simulé : le vrai helper tourne contre le faux
// client, ce qui permet de vérifier la requête de validation elle-même
// (`.eq('token_acces', …)`). Seuls getServiceClient et getClientIp le sont.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { COLONNES_SEANCE_PORTAIL } from '../_lib/colonnesSeancesExposees.js';

// ── Faux client Supabase ────────────────────────────────────────────────────
// Chaque `from()` ouvre un « appel » qui enregistre les méthodes chaînées ; le
// résultat est fourni par une fonction de réponse selon la table et les filtres.
type Op = [string, unknown[]];
type Appel = { table: string; ops: Op[] };
type Resultat = { data?: unknown; error?: unknown; count?: number | null };

function fauxClient(repondre: (a: Appel) => Resultat) {
  const appels: Appel[] = [];
  const client = {
    from(table: string) {
      const appel: Appel = { table, ops: [] };
      appels.push(appel);
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'in', 'or', 'gte', 'order', 'range', 'single', 'maybeSingle', 'insert']) {
        b[m] = (...args: unknown[]) => { appel.ops.push([m, args]); return b; };
      }
      b.then = (ok: (v: Resultat) => unknown, ko: (e: unknown) => unknown) =>
        Promise.resolve().then(() => repondre(appel)).then(ok, ko);
      return b;
    },
  };
  return { client, appels };
}

const op = (a: Appel, m: string) => a.ops.filter(([nom]) => nom === m).map(([, args]) => args);
const aFiltre = (a: Appel, m: string, ...args: unknown[]) =>
  op(a, m).some(x => JSON.stringify(x) === JSON.stringify(args));
const colonnes = (a: Appel) => String(op(a, 'select')[0]?.[0] ?? '');
const estPlanifiees = (a: Appel) => a.table === 'seances' && aFiltre(a, 'eq', 'statut', 'planifiee');

// ── Jeu de données fictif ───────────────────────────────────────────────────
const TOKEN = 'jeton-fictif-structure-a';
const STRUCTURE = { id: 'struct-A', nom: 'Résidence Fictive', actif: true, praticien_id: 'prat-A', expires_at: null as string | null };

function scenario(surcharges: Partial<Record<string, Resultat | ((a: Appel) => Resultat)>> = {}) {
  const base: Record<string, (a: Appel) => Resultat> = {
    structures: () => ({ data: { ...STRUCTURE }, error: null }),
    audit_logs: a => (op(a, 'insert').length ? { error: null } : { count: 0 }),
    praticiens: () => ({ data: { prenom: 'Jean', nom: 'Exemple', titre: 'EAPA', email: 'jean@exemple.test', telephone: '0000000000' } }),
    participants: () => ({
      data: [
        {
          id: 'p1', prenom: 'Alpha', nom: 'Testeur', date_naissance: '1940-01-01', date_creation: '2026-01-01',
          structure_id: 'struct-A', archive: false,
          bilans: [{
            id: 'b1', date: '2026-06-01', equilibre_droite: 12, equilibre_gauche: 9, chair_stand_30: 11,
            hand_grip_droite: 20, hand_grip_gauche: 18, tug_3m: 9.5, tm6_distance_metres: 380, tm6_mode: 'marche', souplesse_valeur: -4,
          }],
          programmes: [{ id: 'prog1', titre: 'Programme fictif', nom: null, objectif: 'Marcher', actif: true, date_creation: '2026-02-01' }],
        },
        { id: 'p2', prenom: 'Beta', nom: 'Testeur', date_naissance: '1945-01-01', date_creation: '2026-01-01', structure_id: 'struct-A', archive: true, bilans: null, programmes: [] },
      ],
    }),
    cours_collectifs: () => ({ data: [{ id: 'cours-1', date: '2026-12-20', heure_debut: '10:00', duree_minutes: 60, statut: 'planifie', titre: 'Gym douce' }] }),
    seances: a => estPlanifiees(a)
      ? {
          data: [
            { participant_id: 'p1', date: '2026-12-20', type: 'bilan', categorie_id: null },
            { participant_id: 'p1', date: '2026-12-21', type: 'bilan_initial', categorie_id: null },
            { participant_id: 'p2', date: '2026-12-22', type: 'individuelle', categorie_id: 'cat-bilan' },
            { participant_id: 'p2', date: '2026-12-23', type: 'individuelle', categorie_id: 'cat-autre' },
            { participant_id: 'p1', date: '2026-12-24', type: 'individuelle', categorie_id: null },
          ],
        }
      : { data: [{ id: 's1', participant_id: 'p1', date: '2026-11-01', statut: 'realisee' }] },
    documents_partages: () => ({ data: [{ id: 'd1', structure_id: 'struct-A', participant_id: 'p1', type_document: 'synthese', contenu: 'Texte fictif' }] }),
    participations_cours_collectifs: () => ({ data: [{ cours_id: 'cours-1', participant_id: 'p1', statut_presence: 'present' }] }),
    bilans_auto: () => ({ data: [{ participant_id: 'p1', suivi: 'regulier', frequence_mois: 3, date_ponctuel: null }] }),
    categories_seance: () => ({ data: { id: 'cat-bilan' } }),
  };
  return (a: Appel): Resultat => {
    const s = surcharges[a.table];
    if (s !== undefined) return typeof s === 'function' ? s(a) : s;
    const f = base[a.table];
    if (!f) throw new Error(`table inattendue : ${a.table}`);
    return f(a);
  };
}

// ── Mocks ───────────────────────────────────────────────────────────────────
let clientCourant: ReturnType<typeof fauxClient>['client'] | null = null;
const getServiceClient = vi.fn(() => {
  if (!clientCourant) throw new Error('SUPABASE_SERVICE_ROLE_KEY manquante (détail interne)');
  return clientCourant;
});
vi.mock('../_lib/patientAuth.js', () => ({
  getServiceClient: () => getServiceClient(),
  getClientIp: (req: { headers: Record<string, string | undefined> }) => req.headers['x-forwarded-for'] ?? 'unknown',
}));

type Route = (req: object, res: object) => Promise<unknown>;
const handler = (await import('./data.js')).default as Route;

function reponse() {
  const res = {
    statut: 0,
    corps: undefined as unknown,
    headersSent: false,
    status(s: number) { res.statut = s; return res; },
    json(c: unknown) { res.corps = c; res.headersSent = true; return res; },
  };
  return res;
}

function requete(headers: Record<string, string | string[] | undefined> = { 'x-structure-token': TOKEN }, method = 'GET') {
  return { method, url: '/api/structure/data', headers: { 'x-forwarded-for': '203.0.113.7', ...headers } };
}

async function appeler(repondre = scenario(), req = requete()) {
  const { client, appels } = fauxClient(repondre);
  clientCourant = client;
  const res = reponse();
  await handler(req, res);
  return { res, appels, corps: res.corps as Record<string, unknown> };
}

const TABLES_METIER = ['praticiens', 'participants', 'cours_collectifs', 'seances', 'documents_partages', 'participations_cours_collectifs', 'bilans_auto', 'categories_seance'];
const tablesMetierLues = (appels: Appel[]) => appels.filter(a => TABLES_METIER.includes(a.table));
const insertionsJournal = (appels: Appel[]) => appels.filter(a => a.table === 'audit_logs' && op(a, 'insert').length > 0);

beforeEach(() => {
  clientCourant = null;
  getServiceClient.mockClear();
  vi.useFakeTimers();
  // 23h30 UTC le 17 = 00h30 à Paris le 18 : le « aujourd'hui » des bilans planifiés est le 18.
  vi.setSystemTime(new Date('2026-12-17T23:30:00Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Refus ───────────────────────────────────────────────────────────────────
describe('/api/structure/data : refus avant toute donnée', () => {
  it.each(['POST', 'PUT', 'DELETE'])('méthode %s : 405, aucun client ouvert', async methode => {
    const { res, appels } = await appeler(scenario(), requete(undefined, methode));
    expect(res.statut).toBe(405);
    expect(res.corps).toEqual({ error: 'Method not allowed' });
    expect(getServiceClient).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it('en-tête x-structure-token absent : 401, aucun client ouvert', async () => {
    const { res, appels } = await appeler(scenario(), requete({ 'x-structure-token': undefined }));
    expect(res.statut).toBe(401);
    expect(res.corps).toEqual({ error: 'Token manquant' });
    expect(getServiceClient).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it('en-tête vide : traité comme absent (401)', async () => {
    const { res, appels } = await appeler(scenario(), requete({ 'x-structure-token': '' }));
    expect(res.statut).toBe(401);
    expect(appels).toEqual([]);
  });

  it('en-tête répété : seule la première valeur est validée', async () => {
    const { res, appels } = await appeler(scenario(), requete({ 'x-structure-token': [TOKEN, 'autre-jeton'] }));
    expect(res.statut).toBe(200);
    expect(aFiltre(appels[0], 'eq', 'token_acces', TOKEN)).toBe(true);
  });

  it('le token est cherché tel quel dans structures.token_acces, en PREMIÈRE requête', async () => {
    const { appels } = await appeler();
    expect(appels[0].table).toBe('structures');
    expect(op(appels[0], 'eq')).toEqual([['token_acces', TOKEN]]);
    expect(op(appels[0], 'single')).toHaveLength(1);
  });

  it('client service indisponible : 500 générique, sans le détail de l\'erreur', async () => {
    const res = reponse();
    clientCourant = null;
    await handler(requete(), res);
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
    expect(JSON.stringify(res.corps)).not.toContain('SUPABASE');
  });

  const refus: [string, Resultat][] = [
    ['token inconnu (aucune ligne)', { data: null, error: { code: 'PGRST116', message: 'détail interne' } }],
    ['erreur Supabase à la validation', { data: { ...STRUCTURE }, error: { message: 'détail interne' } }],
    ['structure inactive', { data: { ...STRUCTURE, actif: false }, error: null }],
    ['token expiré', { data: { ...STRUCTURE, expires_at: '2026-12-17T23:29:59Z' }, error: null }],
    ['token expirant à l\'instant même', { data: { ...STRUCTURE, expires_at: '2026-12-17T23:30:00Z' }, error: null }],
  ];
  it.each(refus)('%s : 401, rien d\'autre lu ni journalisé', async (_cas, resultat) => {
    const { res, appels } = await appeler(scenario({ structures: resultat }));
    expect(res.statut).toBe(401);
    expect(res.corps).toEqual({ error: 'Lien invalide ou structure inactive' });
    expect(appels.map(a => a.table)).toEqual(['structures']);
    expect(JSON.stringify(res.corps)).not.toContain('détail interne');
  });

  it('expires_at dans le futur ou NULL : accès accordé', async () => {
    expect((await appeler(scenario({ structures: { data: { ...STRUCTURE, expires_at: '2026-12-17T23:30:01Z' } } }))).res.statut).toBe(200);
    expect((await appeler(scenario({ structures: { data: { ...STRUCTURE, expires_at: null } } }))).res.statut).toBe(200);
  });
});

// ── Rate-limit et journal ───────────────────────────────────────────────────
describe('/api/structure/data : rate-limit et journal d\'accès', () => {
  const comptage = (n: number | null) => (a: Appel): Resultat => (op(a, 'insert').length ? { error: null } : { count: n });

  it('60 accès dans la minute : 429, ni journalisation ni donnée métier', async () => {
    const { res, appels } = await appeler(scenario({ audit_logs: comptage(60) }));
    expect(res.statut).toBe(429);
    expect(res.corps).toEqual({ error: 'Trop de requêtes, réessayez dans une minute' });
    expect(insertionsJournal(appels)).toEqual([]);
    expect(tablesMetierLues(appels)).toEqual([]);
  });

  it('le comptage porte sur la structure du token', async () => {
    const { appels } = await appeler();
    const compte = appels.find(a => a.table === 'audit_logs' && op(a, 'insert').length === 0)!;
    expect(aFiltre(compte, 'eq', 'structure_id', 'struct-A')).toBe(true);
    expect(aFiltre(compte, 'gte', 'created_at', '2026-12-17T23:29:00.000Z')).toBe(true);
  });

  it('59 accès, ou comptage en échec (count null) : la requête passe', async () => {
    expect((await appeler(scenario({ audit_logs: comptage(59) }))).res.statut).toBe(200);
    expect((await appeler(scenario({ audit_logs: comptage(null) }))).res.statut).toBe(200);
  });

  it('accès accordé : une ligne de journal (structure, IP), AVANT toute lecture métier', async () => {
    const { appels } = await appeler();
    const journal = insertionsJournal(appels);
    expect(journal).toHaveLength(1);
    expect(op(journal[0], 'insert')).toEqual([[{ event_type: 'structure_acces', structure_id: 'struct-A', ip: '203.0.113.7', success: true }]]);
    const premiereMetier = appels.findIndex(a => TABLES_METIER.includes(a.table));
    expect(appels.indexOf(journal[0])).toBeLessThan(premiereMetier);
  });
});

// ── Périmètre des lectures ──────────────────────────────────────────────────
describe('/api/structure/data : lectures bornées au périmètre du token', () => {
  it('chaque table métier est filtrée sur la structure, le praticien ou les bénéficiaires du token', async () => {
    const { res, appels } = await appeler();
    expect(res.statut).toBe(200);
    const une = (table: string) => {
      const l = appels.filter(a => a.table === table && !estPlanifiees(a));
      expect(l).toHaveLength(1);
      return l[0];
    };
    expect(op(une('praticiens'), 'eq')).toEqual([['id', 'prat-A']]);
    expect(op(une('participants'), 'eq')).toEqual([['structure_id', 'struct-A']]);
    expect(op(une('cours_collectifs'), 'eq')).toEqual([['structure_id', 'struct-A'], ['praticien_id', 'prat-A']]);
    expect(op(une('documents_partages'), 'eq')).toEqual([['structure_id', 'struct-A']]);
    expect(op(une('seances'), 'in')).toEqual([['participant_id', ['p1', 'p2']]]);
    expect(op(une('bilans_auto'), 'in')).toEqual([['participant_id', ['p1', 'p2']]]);
    expect(op(une('participations_cours_collectifs'), 'in')).toEqual([['cours_id', ['cours-1']], ['participant_id', ['p1', 'p2']]]);
    expect(op(une('categories_seance'), 'eq')).toEqual([['praticien_id', 'prat-A'], ['est_bilan', true]]);
    const planifiees = appels.filter(estPlanifiees);
    expect(planifiees).toHaveLength(1);
    expect(op(planifiees[0], 'in')).toEqual([['participant_id', ['p1', 'p2']]]);
  });

  it('participants et séances : écarte les lignes d\'un autre praticien, garde celles sans praticien', async () => {
    const { appels } = await appeler();
    const meme = [['praticien_id.eq.prat-A,praticien_id.is.null']];
    expect(op(appels.find(a => a.table === 'participants')!, 'or')).toEqual(meme);
    expect(op(appels.find(a => a.table === 'seances' && !estPlanifiees(a))!, 'or')).toEqual(meme);
    expect(op(appels.find(estPlanifiees)!, 'or')).toEqual(meme);
  });

  it('les tables lues sont exactement celles attendues (aucune facture, aucun contrat)', async () => {
    const { appels } = await appeler();
    expect([...new Set(appels.map(a => a.table))].sort()).toEqual([
      'audit_logs', 'bilans_auto', 'categories_seance', 'cours_collectifs', 'documents_partages', 'participants',
      'participations_cours_collectifs', 'praticiens', 'seances', 'structures',
    ]);
  });

  it('aucun bénéficiaire dans la structure : aucune lecture des séances, cours, documents, présences', async () => {
    const { res, appels, corps } = await appeler(scenario({ participants: { data: [] } }));
    expect(res.statut).toBe(200);
    expect(appels.map(a => a.table).filter(t => TABLES_METIER.includes(t)).sort()).toEqual(['participants', 'praticiens']);
    expect(corps).toMatchObject({ participants: [], seances: [], documents: [], cours: [], presences: [], suiviBilans: [], bilansPlanifies: [] });
  });

  it('aucun cours de la structure : les présences ne sont pas lues', async () => {
    const { appels, corps } = await appeler(scenario({ cours_collectifs: { data: [] } }));
    expect(appels.some(a => a.table === 'participations_cours_collectifs')).toBe(false);
    expect(corps.presences).toEqual([]);
  });
});

// ── Colonnes exposées ───────────────────────────────────────────────────────
describe('/api/structure/data : colonnes internes jamais demandées ni renvoyées', () => {
  it('participants : liste fermée, sans code d\'accès, IBAN ni dossier médical', async () => {
    const { appels } = await appeler();
    const sel = colonnes(appels.find(a => a.table === 'participants')!);
    expect(sel).not.toContain('*');
    for (const interdit of ['code_acces', 'iban', 'bic', 'anamnese', 'antecedents_medicaux', 'allergies', 'traitements', 'medecin_traitant', 'pathologie', 'notes_professionnelles', 'points_vigilance', 'notes_bilan', 'interpretation_ia', 'suivi_semaines', 'exercices']) {
      expect(sel).not.toContain(interdit);
    }
    expect(sel).toContain('programmes(id, titre, nom, objectif, actif, date_creation)');
  });

  it('séances : colonnes COLONNES_SEANCE_PORTAIL (ni notes, ni motif d\'annulation, ni adresse, coordonnées, contrat)', async () => {
    const { appels } = await appeler();
    const sel = colonnes(appels.find(a => a.table === 'seances' && !estPlanifiees(a))!);
    expect(sel).toBe(COLONNES_SEANCE_PORTAIL);
    expect(sel).not.toMatch(/notes|motif_annulation|adresse|coordonnees|contrat_id/);
  });

  it('cours et présences : listes fermées, sans notes ni ressentis', async () => {
    const { appels } = await appeler();
    expect(colonnes(appels.find(a => a.table === 'cours_collectifs')!)).toBe('id, date, heure_debut, duree_minutes, statut, titre');
    expect(colonnes(appels.find(a => a.table === 'participations_cours_collectifs')!)).toBe('cours_id, participant_id, statut_presence');
  });

  it('bilans : seuls id, date et profil sortent, jamais les mesures brutes', async () => {
    const { corps } = await appeler();
    const [p1, p2] = corps.participants as { bilans: Record<string, unknown>[] }[];
    expect(p1.bilans).toHaveLength(1);
    expect(Object.keys(p1.bilans[0]).sort()).toEqual(['date', 'id', 'profil']);
    expect(p1.bilans[0]).toMatchObject({ id: 'b1', date: '2026-06-01' });
    const texte = JSON.stringify(corps.participants);
    for (const mesure of ['equilibre_droite', 'chair_stand_30', 'hand_grip_droite', 'tug_3m', 'tm6_distance_metres', 'souplesse_valeur']) {
      expect(texte).not.toContain(mesure);
    }
    // bilans null côté base : liste vide, pas null.
    expect(p2.bilans).toEqual([]);
  });

  it('structure : id, nom, actif seulement (ni praticien_id, ni expiration, ni token)', async () => {
    const { corps } = await appeler();
    expect(corps.structure).toEqual({ id: 'struct-A', nom: 'Résidence Fictive', actif: true });
    expect(JSON.stringify(corps)).not.toContain(TOKEN);
    expect(Object.keys(corps).sort()).toEqual(['bilansPlanifies', 'cours', 'documents', 'participants', 'praticien', 'presences', 'seances', 'structure', 'suiviBilans']);
  });

  it('praticien : prénom, nom, titre, email, téléphone', async () => {
    const { appels } = await appeler();
    expect(colonnes(appels.find(a => a.table === 'praticiens')!)).toBe('prenom, nom, titre, email, telephone');
  });

  // Liste fermée depuis le 2026-12-18 (select('*') jusque-là) : une colonne
  // ajoutée plus tard à la table ne partira pas sans décision explicite.
  it('documents partagés : liste fermée', async () => {
    const { appels } = await appeler();
    expect(colonnes(appels.find(a => a.table === 'documents_partages')!)).toBe('id, participant_id, type_document, contenu, date_document, partage_le');
  });
});

// ── Bilans planifiés ────────────────────────────────────────────────────────
describe('/api/structure/data : bilans planifiés', () => {
  it('à partir d\'aujourd\'hui à Paris (00h30 le 18 = 23h30 UTC le 17)', async () => {
    const { appels } = await appeler();
    const planifiees = appels.find(estPlanifiees)!;
    expect(op(planifiees, 'gte')).toEqual([['date', '2026-12-18']]);
  });

  it('types bilan / bilan_initial et catégorie Bilan du praticien ; bénéficiaire et date seulement', async () => {
    const { corps } = await appeler();
    expect(corps.bilansPlanifies).toEqual([
      { participant_id: 'p1', date: '2026-12-20' },
      { participant_id: 'p1', date: '2026-12-21' },
      { participant_id: 'p2', date: '2026-12-22' },
    ]);
  });

  it('sans catégorie Bilan : seuls les types bilan comptent', async () => {
    const { corps } = await appeler(scenario({ categories_seance: { data: null } }));
    expect(corps.bilansPlanifies).toEqual([
      { participant_id: 'p1', date: '2026-12-20' },
      { participant_id: 'p1', date: '2026-12-21' },
    ]);
  });
});

// ── Erreurs Supabase ────────────────────────────────────────────────────────
describe('/api/structure/data : erreurs Supabase', () => {
  // Depuis le 2026-12-18, une lecture en échec donne 500 au lieu de 200 avec
  // des listes vides (la structure voyait « aucun bénéficiaire »). Seul le
  // code d'erreur est journalisé, jamais le message.
  const erreur = { data: null, error: { code: 'XX000', message: 'détail interne' } };
  const lectures: [string, Partial<Record<string, Resultat | ((a: Appel) => Resultat)>>][] = [
    ['praticiens', { praticiens: erreur }],
    ['participants', { participants: erreur }],
    ['cours_collectifs', { cours_collectifs: erreur }],
    ['seances', { seances: a => (estPlanifiees(a) ? { data: [] } : erreur) }],
    ['seances planifiées', { seances: a => (estPlanifiees(a) ? erreur : { data: [] }) }],
    ['documents_partages', { documents_partages: erreur }],
    ['participations_cours_collectifs', { participations_cours_collectifs: erreur }],
    ['bilans_auto', { bilans_auto: erreur }],
  ];
  it.each(lectures)('erreur sur %s : 500 générique, code seul dans le journal', async (table, surcharge) => {
    const { res } = await appeler(scenario(surcharge));
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
    const journal = vi.mocked(console.error).mock.calls.map(c => c.join(' ')).join('\n');
    expect(journal).toContain(`lecture ${table} en échec (code XX000)`);
    expect(journal).not.toContain('détail interne');
  });

  it('catégorie Bilan illisible : la route répond quand même, types bilan seuls', async () => {
    const { res, corps } = await appeler(scenario({ categories_seance: erreur }));
    expect(res.statut).toBe(200);
    expect(corps.bilansPlanifies).toEqual([
      { participant_id: 'p1', date: '2026-12-20' },
      { participant_id: 'p1', date: '2026-12-21' },
    ]);
  });

  it('praticien sans fiche (aucune ligne) : 200 avec praticien null', async () => {
    const { res, corps } = await appeler(scenario({ praticiens: { data: null, error: null } }));
    expect(res.statut).toBe(200);
    expect(corps.praticien).toBeNull();
  });

  it('journal d\'accès ou comptage en échec : la requête passe, le code est journalisé sans l\'IP', async () => {
    const { res } = await appeler(scenario({
      audit_logs: a => (op(a, 'insert').length ? { error: { code: 'XX001' } } : { count: null, error: { code: 'XX002' } }),
    }));
    expect(res.statut).toBe(200);
    const journal = vi.mocked(console.error).mock.calls.map(c => c.join(' ')).join('\n');
    expect(journal).toContain('XX001');
    expect(journal).toContain('XX002');
    expect(journal).not.toContain('203.0.113.7');
  });

  it('exception levée pendant une lecture : 500 générique (withSentry), sans le détail', async () => {
    const { res } = await appeler(scenario({ praticiens: () => { throw new Error('détail interne praticiens'); } }));
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
  });
});

describe('grande structure (2027-01-01)', () => {
  it('au-delà de 1000 séances, rien ne manque', async () => {
    const lignes = Array.from({ length: 2300 }, (_, i) => ({ id: `s${i}`, participant_id: 'p1', date: '2026-11-01', statut: 'realisee' }));
    const { corps } = await appeler(scenario({
      seances: a => {
        if (estPlanifiees(a)) return { data: [] };
        const [de, fin] = op(a, 'range')[0] as [number, number];
        return { data: lignes.slice(de, fin + 1) };
      },
    }));
    expect((corps as { seances: unknown[] }).seances).toHaveLength(2300);
  });

  it('beaucoup de cours : présences lues par lots de 100 cours au plus', async () => {
    const cours = Array.from({ length: 250 }, (_, i) => ({ id: `c${i}`, date: '2026-12-01' }));
    const { appels } = await appeler(scenario({ cours_collectifs: { data: cours } }));
    const lots = appels.filter(a => a.table === 'participations_cours_collectifs').map(a => (op(a, 'in')[0][1] as string[]).length);
    expect(lots).toEqual([100, 100, 50]);
  });

  it('un document d’une personne qui a quitté la structure ne part plus', async () => {
    const { corps } = await appeler(scenario({
      documents_partages: { data: [{ id: 'd1', participant_id: 'p1' }, { id: 'd2', participant_id: 'parti' }, { id: 'd3', participant_id: null }] },
    }));
    expect((corps as { documents: { id: string }[] }).documents.map(d => d.id)).toEqual(['d1', 'd3']);
  });
});
