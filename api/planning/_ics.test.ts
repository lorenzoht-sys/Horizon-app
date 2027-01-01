// GET /api/planning/ics?token=… : flux webcal du planning d'un praticien (lot Q-72, 2026-12-18).
//
// Fichier préfixé `_` : tout ce qui est sous api/ sans underscore devient une
// fonction Vercel (plafond de 12, même convention que api/patient/_me.test.ts).
//
// Endpoint PUBLIC lu avec la clé service_role (sans RLS) : le jeton en query
// string est le seul rempart. Les fonctions pures de api/_lib/planningIcs.ts
// (génération, conversions) sont déjà couvertes par planningIcs.test.ts ; ce
// fichier couvre ce qui ne l'était pas : la route elle-même et les trois
// accès base (validatePraticienIcsToken, chargerSeancesPourIcs,
// chargerAutresEvenementsPourIcs). Il fige :
//   - les refus (méthode, jeton absent ou inconnu) avant toute lecture métier,
//     avec une réponse 404 identique quel que soit le motif ;
//   - que chaque lecture est bornée au praticien du jeton et à la fenêtre
//     glissante, annulées exclues ;
//   - que les colonnes internes (notes, motif d'annulation) ne sont ni
//     demandées ni écrites dans le flux, et que le nom complet n'en sort pas ;
//   - le comportement face aux erreurs Supabase.
//
// planningIcs.ts n'est PAS simulé : seul getServiceClient l'est.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import ical, { type VEvent } from 'node-ical';
import { chargerSeancesPourIcs } from '../_lib/planningIcs.js';

// ── Faux client Supabase ────────────────────────────────────────────────────
type Op = [string, unknown[]];
type Appel = { table: string; ops: Op[] };
type Resultat = { data?: unknown; error?: unknown };

function fauxClient(repondre: (a: Appel) => Resultat) {
  const appels: Appel[] = [];
  const client = {
    from(table: string) {
      const appel: Appel = { table, ops: [] };
      appels.push(appel);
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'neq', 'in', 'gte', 'lte', 'order', 'range', 'single', 'maybeSingle', 'delete', 'insert', 'update']) {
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
const colonnes = (a: Appel) => String(op(a, 'select')[0]?.[0] ?? '');

// ── Jeu de données fictif ───────────────────────────────────────────────────
const JETON = 'jeton-fictif-planning-ics';
const PRATICIEN = 'prat-fictif-A';

const LIGNE_SEANCE_HIVER = {
  id: 'seance-hiver', date: '2026-12-18', heure_debut: '10:00', heure_fin: '11:00', type: 'seance',
  adresse: '1 rue Imaginaire, 00000 Nulle-Part', statut: 'planifiee',
  // Colonnes qu'un select élargi par erreur pourrait ramener : elles ne
  // doivent jamais atteindre le flux.
  notes: 'NOTE-INTERNE-FICTIVE', motif_annulation: 'MOTIF-INTERNE-FICTIF', motif_annulation_detail: 'DETAIL-INTERNE-FICTIF',
  participants: { prenom: 'Alpha', nom: 'Testeur', code_portail: 'A000', personne_contact: 'Contact Fictif', telephone: '0000000000' },
};
const LIGNE_SEANCE_ETE = {
  id: 'seance-ete', date: '2026-07-15', heure_debut: '10:00', heure_fin: '11:00', type: 'bilan',
  adresse: null, statut: 'realisee', participants: [{ prenom: 'Beta', nom: 'Essai', code_portail: null, personne_contact: null }],
};

function scenario(surcharges: Partial<Record<string, Resultat | ((a: Appel) => Resultat)>> = {}) {
  const base: Record<string, (a: Appel) => Resultat> = {
    praticiens: () => ({ data: { id: PRATICIEN, prenom: 'Jean' }, error: null }),
    seances: () => ({ data: [LIGNE_SEANCE_ETE, LIGNE_SEANCE_HIVER], error: null }),
    cours_collectifs: () => ({ data: [{ id: 'c1', titre: 'Gym douce', date: '2026-12-19', heure_debut: '14:00:00', duree_minutes: 45, notes: 'NOTE-COURS-FICTIVE' }], error: null }),
    evenements_agenda: () => ({
      data: [{ id: 'e1', type: 'prospect', titre: 'Mme Gamma Prospect', date: '2026-12-21', heure_debut: '09:00', heure_fin: '09:30', nom: 'Prospect', prenom: 'Gamma', adresse: null, telephone: '0000000001' }],
      error: null,
    }),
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
}));

type Route = (req: object, res: object) => Promise<unknown>;
const handler = (await import('./ics.js')).default as Route;

function reponse() {
  const res = {
    statut: 0,
    corps: undefined as unknown,
    entetes: {} as Record<string, string>,
    headersSent: false,
    status(s: number) { res.statut = s; return res; },
    json(c: unknown) { res.corps = c; res.headersSent = true; return res; },
    send(c: unknown) { res.corps = c; res.headersSent = true; return res; },
    setHeader(nom: string, valeur: string) { res.entetes[nom] = valeur; return res; },
  };
  return res;
}

function requete(query: Record<string, string | string[] | undefined> = { token: JETON }, method = 'GET') {
  return { method, url: `/api/planning/ics?token=${JETON}`, headers: {}, query };
}

async function appeler(repondre = scenario(), req = requete()) {
  const { client, appels } = fauxClient(repondre);
  clientCourant = client;
  const res = reponse();
  await handler(req, res);
  return { res, appels, texte: typeof res.corps === 'string' ? res.corps : '' };
}

function evenements(texte: string): VEvent[] {
  return Object.values(ical.sync.parseICS(texte)).filter((e): e is VEvent => e?.type === 'VEVENT');
}

const TABLES_METIER = ['seances', 'cours_collectifs', 'evenements_agenda'];
const tablesMetierLues = (appels: Appel[]) => appels.filter(a => TABLES_METIER.includes(a.table));
const appelDe = (appels: Appel[], table: string) => {
  const l = appels.filter(a => a.table === table);
  expect(l).toHaveLength(1);
  return l[0];
};

// Fuseau du processus : celui de Vercel en production (UTC). Depuis le
// 2026-12-20, la fenêtre glissante est calculée sur la date civile de Paris
// et ne dépend plus de ce fuseau, voir le test dédié plus bas.
let tzInitial: string | undefined;
beforeAll(() => {
  tzInitial = process.env.TZ;
  process.env.TZ = 'UTC';
});
afterAll(() => {
  if (tzInitial === undefined) delete process.env.TZ;
  else process.env.TZ = tzInitial;
});

beforeEach(() => {
  clientCourant = null;
  getServiceClient.mockClear();
  vi.useFakeTimers({ toFake: ['Date'] });
  // 23h30 UTC le 17 = 00h30 à Paris le 18.
  vi.setSystemTime(new Date('2026-12-17T23:30:00Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Refus ───────────────────────────────────────────────────────────────────
describe('/api/planning/ics : refus avant toute donnée', () => {
  it.each(['POST', 'PUT', 'DELETE'])('méthode %s : 405, aucun client ouvert', async methode => {
    const { res, appels } = await appeler(scenario(), requete(undefined, methode));
    expect(res.statut).toBe(405);
    expect(res.corps).toEqual({ error: 'Method not allowed' });
    expect(getServiceClient).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it.each<[string, Record<string, string | string[] | undefined>]>([
    ['absent', {}],
    ['vide', { token: '' }],
    ['tableau vide', { token: [] }],
  ])('jeton %s : 404 générique, aucun client ouvert', async (_cas, query) => {
    const { res, appels } = await appeler(scenario(), requete(query));
    expect(res.statut).toBe(404);
    expect(res.corps).toEqual({ error: 'Not found' });
    expect(getServiceClient).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it('query absente de la requête : 404', async () => {
    const res = reponse();
    clientCourant = fauxClient(scenario()).client;
    await handler({ method: 'GET', url: '/api/planning/ics', headers: {} }, res);
    expect(res.statut).toBe(404);
    expect(getServiceClient).not.toHaveBeenCalled();
  });

  it('client service indisponible : 500 générique, sans le détail de l\'erreur', async () => {
    const res = reponse();
    clientCourant = null;
    await handler(requete(), res);
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
  });

  it('le jeton est cherché tel quel dans praticiens.token_planning_ics, en PREMIÈRE requête', async () => {
    const { appels } = await appeler();
    expect(appels[0].table).toBe('praticiens');
    expect(colonnes(appels[0])).toBe('id, prenom');
    expect(op(appels[0], 'eq')).toEqual([['token_planning_ics', JETON]]);
    expect(op(appels[0], 'single')).toHaveLength(1);
  });

  it('jeton cherché sans normalisation (espaces conservés)', async () => {
    const { appels } = await appeler(scenario(), requete({ token: ` ${JETON} ` }));
    expect(op(appels[0], 'eq')).toEqual([['token_planning_ics', ` ${JETON} `]]);
  });

  it('jeton répété dans la query : seule la première valeur est validée', async () => {
    const { res, appels } = await appeler(scenario(), requete({ token: [JETON, 'autre-jeton'] }));
    expect(res.statut).toBe(200);
    expect(op(appels[0], 'eq')).toEqual([['token_planning_ics', JETON]]);
  });

  it.each<[string, Resultat]>([
    ['jeton inconnu (aucune ligne)', { data: null, error: { code: 'PGRST116', message: 'détail interne' } }],
    ['erreur Supabase avec données', { data: { id: PRATICIEN, prenom: 'Jean' }, error: { message: 'détail interne' } }],
    ['data null sans erreur', { data: null, error: null }],
  ])('%s : 404 identique au jeton absent, aucune lecture métier', async (_cas, resultat) => {
    const { res, appels } = await appeler(scenario({ praticiens: resultat }));
    expect(res.statut).toBe(404);
    expect(res.corps).toEqual({ error: 'Not found' });
    expect(appels.map(a => a.table)).toEqual(['praticiens']);
  });

  // Comportement actuel, à examiner : la route n'a pas de limite de débit
  // (contrairement au portail structure) ; seul le caractère imprévisible du
  // jeton protège le flux. Figé ici : deux requêtes successives avec un jeton
  // inconnu sont traitées de la même façon, sans compteur consulté.
  it('aucune limite de débit consultée (comportement actuel, à examiner)', async () => {
    for (let i = 0; i < 2; i++) {
      const { res, appels } = await appeler(scenario({ praticiens: { data: null, error: null } }));
      expect(res.statut).toBe(404);
      expect(appels.map(a => a.table)).toEqual(['praticiens']);
    }
  });
});

// ── Réponse ─────────────────────────────────────────────────────────────────
describe('/api/planning/ics : réponse', () => {
  it('200, en-têtes calendrier, cache privé de 5 minutes', async () => {
    const { res, texte } = await appeler();
    expect(res.statut).toBe(200);
    expect(res.entetes).toEqual({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="planning.ics"',
      'Cache-Control': 'private, max-age=300',
    });
    expect(texte.startsWith('BEGIN:VCALENDAR')).toBe(true);
  });

  it('contient séances, cours et événements, avec des UID distincts', async () => {
    const { texte } = await appeler();
    expect(evenements(texte).map(e => e.uid).sort()).toEqual(['cours-c1', 'evenement-e1', 'seance-ete', 'seance-hiver']);
  });

  it('horaires en heure de Paris, hiver comme été, et cours avec heure en secondes', async () => {
    const { texte } = await appeler();
    const parUid = Object.fromEntries(evenements(texte).map(e => [e.uid, e]));
    expect(parUid['seance-hiver'].start.toISOString()).toBe('2026-12-18T09:00:00.000Z');
    expect(parUid['seance-hiver'].end?.toISOString()).toBe('2026-12-18T10:00:00.000Z');
    expect(parUid['seance-ete'].start.toISOString()).toBe('2026-07-15T08:00:00.000Z');
    expect(parUid['cours-c1'].start.toISOString()).toBe('2026-12-19T13:00:00.000Z');
    expect(parUid['cours-c1'].end?.toISOString()).toBe('2026-12-19T13:45:00.000Z');
  });

  it('« Prénom I. » seulement, participant objet ou tableau ; première rencontre sans le titre libre', async () => {
    const { texte } = await appeler();
    const parUid = Object.fromEntries(evenements(texte).map(e => [e.uid, e]));
    expect(parUid['seance-hiver'].summary).toBe('Alpha T.');
    expect(parUid['seance-ete'].summary).toBe('Beta E.');
    expect(parUid['evenement-e1'].summary).toBe('Première rencontre — Gamma P.');
    expect(parUid['seance-hiver'].description).toBe('Code portail : A000\nPersonne à contacter : Contact Fictif');
    expect(parUid['seance-hiver'].location).toBe('1 rue Imaginaire, 00000 Nulle-Part');
  });

  it('rien d\'interne dans le flux : ni notes, ni motif d\'annulation, ni nom complet, ni téléphone', async () => {
    const { texte } = await appeler();
    for (const interdit of ['NOTE-INTERNE-FICTIVE', 'MOTIF-INTERNE-FICTIF', 'DETAIL-INTERNE-FICTIF', 'NOTE-COURS-FICTIVE', 'Testeur', 'Essai', 'Mme Gamma Prospect', '0000000000', '0000000001', JETON]) {
      expect(texte).not.toContain(interdit);
    }
  });
});

// ── Périmètre des lectures ──────────────────────────────────────────────────
describe('/api/planning/ics : lectures bornées au praticien du jeton', () => {
  it('les tables lues sont exactement celles attendues, sans aucune écriture', async () => {
    const { appels } = await appeler();
    expect(appels.map(a => a.table).sort()).toEqual(['cours_collectifs', 'evenements_agenda', 'praticiens', 'seances']);
    for (const a of appels) {
      expect(op(a, 'delete').length + op(a, 'insert').length + op(a, 'update').length).toBe(0);
    }
  });

  it('séances : colonnes explicites sans notes ni motif, praticien du jeton, annulées exclues, fenêtre 24 mois / 12 mois', async () => {
    const { appels } = await appeler();
    const s = appelDe(appels, 'seances');
    expect(colonnes(s)).toBe('id, date, heure_debut, heure_fin, type, adresse, statut, participants(prenom, nom, code_portail, personne_contact)');
    expect(colonnes(s)).not.toMatch(/\*|notes|motif_annulation|telephone/);
    expect(op(s, 'eq')).toEqual([['praticien_id', PRATICIEN]]);
    expect(op(s, 'neq')).toEqual([['statut', 'annulee']]);
    expect(op(s, 'gte')).toEqual([['date', '2024-12-18']]);
    expect(op(s, 'lte')).toEqual([['date', '2027-12-18']]);
    expect(op(s, 'order')).toEqual([['date', { ascending: true }], ['id']]);
  });

  it('cours collectifs : colonnes explicites, praticien du jeton, annulés exclus, même fenêtre', async () => {
    const { appels } = await appeler();
    const c = appelDe(appels, 'cours_collectifs');
    expect(colonnes(c)).toBe('id, titre, date, heure_debut, duree_minutes');
    expect(op(c, 'eq')).toEqual([['praticien_id', PRATICIEN]]);
    expect(op(c, 'neq')).toEqual([['statut', 'annule']]);
    expect(op(c, 'gte')).toEqual([['date', '2024-12-18']]);
    expect(op(c, 'lte')).toEqual([['date', '2027-12-18']]);
  });

  it('événements d\'agenda : colonnes explicites sans notes ni téléphone, praticien du jeton, tous types, même fenêtre', async () => {
    const { appels } = await appeler();
    const e = appelDe(appels, 'evenements_agenda');
    expect(colonnes(e)).toBe('id, type, titre, date, heure_debut, heure_fin, nom, prenom, adresse');
    expect(op(e, 'eq')).toEqual([['praticien_id', PRATICIEN]]);
    expect(op(e, 'neq')).toEqual([]);
    expect(op(e, 'gte')).toEqual([['date', '2024-12-18']]);
    expect(op(e, 'lte')).toEqual([['date', '2027-12-18']]);
  });

  it('le praticien filtré est celui renvoyé par la base pour ce jeton', async () => {
    const { appels } = await appeler(scenario({ praticiens: { data: { id: 'prat-fictif-B', prenom: null }, error: null } }));
    for (const a of tablesMetierLues(appels)) expect(op(a, 'eq')).toEqual([['praticien_id', 'prat-fictif-B']]);
  });

  // 2026-12-20 : les bornes partent de la date civile Europe/Paris. À 00h30 à
  // Paris le 18 (23h30 UTC le 17), elles portent le 18 quel que soit le
  // fuseau du processus ; avant, en UTC (production), elles portaient le 17.
  it.each(['UTC', 'Europe/Paris', 'America/Los_Angeles', 'Pacific/Kiritimati'])(
    'fenêtre calculée sur la date de Paris, sans décalage (TZ=%s)',
    async fuseau => {
      process.env.TZ = fuseau;
      try {
        const { appels } = await appeler();
        for (const a of tablesMetierLues(appels)) {
          expect(op(a, 'gte')).toEqual([['date', '2024-12-18']]);
          expect(op(a, 'lte')).toEqual([['date', '2027-12-18']]);
        }
      } finally {
        process.env.TZ = 'UTC';
      }
    },
  );

  it('fenêtre en été (heure d\'été de Paris), juste après minuit à Paris', async () => {
    // 22h30 UTC le 30 juin = 00h30 à Paris le 1er juillet.
    vi.setSystemTime(new Date('2026-06-30T22:30:00Z'));
    const { appels } = await appeler();
    const s = appelDe(appels, 'seances');
    expect(op(s, 'gte')).toEqual([['date', '2024-07-01']]);
    expect(op(s, 'lte')).toEqual([['date', '2027-07-01']]);
  });
});

// ── Erreurs Supabase ────────────────────────────────────────────────────────
describe('/api/planning/ics : erreurs Supabase', () => {
  // 2026-12-20 : une erreur de lecture des séances ne produit plus un flux
  // 200 vide (l'agenda abonné aurait retiré toutes les séances) mais un 503
  // générique avec Retry-After : l'agenda garde sa copie précédente. Seul le
  // code de l'erreur est journalisé, jamais son message.
  it('erreur sur les séances : 503 générique avec Retry-After, aucun flux, seul le code journalisé', async () => {
    // data non nul : c'est bien l'erreur qui fait refuser la réponse.
    const { res, texte } = await appeler(scenario({ seances: { data: [LIGNE_SEANCE_HIVER], error: { code: '57014', message: 'détail interne seances' } } }));
    expect(res.statut).toBe(503);
    expect(res.corps).toEqual({ error: 'Service indisponible' });
    expect(res.entetes).toEqual({ 'Retry-After': '300' });
    expect(texte).toBe('');
    expect(console.error).toHaveBeenCalledWith('[planning ics] séances non chargées, code :', '57014');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('détail interne');
  });

  it('erreur sur les séances sans code : 503, code « inconnu » journalisé', async () => {
    const { res } = await appeler(scenario({ seances: { data: null, error: { message: 'détail interne seances' } } }));
    expect(res.statut).toBe(503);
    expect(console.error).toHaveBeenCalledWith('[planning ics] séances non chargées, code :', 'inconnu');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('détail interne');
  });

  it('séances data null sans erreur : 200, flux sans séance, autres occupations conservées', async () => {
    const { res, texte } = await appeler(scenario({ seances: { data: null, error: null } }));
    expect(res.statut).toBe(200);
    expect(evenements(texte).map(e => e.uid).sort()).toEqual(['cours-c1', 'evenement-e1']);
  });

  it('erreur sur les cours : journalisée, séances et événements conservés', async () => {
    const { res, texte } = await appeler(scenario({ cours_collectifs: { data: null, error: { message: 'détail interne cours' } } }));
    expect(res.statut).toBe(200);
    expect(evenements(texte).map(e => e.uid).sort()).toEqual(['evenement-e1', 'seance-ete', 'seance-hiver']);
    expect(texte).not.toContain('détail interne');
    expect(console.error).toHaveBeenCalledWith('[planning ics] cours collectifs non chargés :', expect.stringContaining('détail interne cours'));
  });

  it('exception sur les événements : journalisée, séances et cours conservés', async () => {
    const { res, texte } = await appeler(scenario({ evenements_agenda: () => { throw new Error('détail interne evenements'); } }));
    expect(res.statut).toBe(200);
    expect(evenements(texte).map(e => e.uid).sort()).toEqual(['cours-c1', 'seance-ete', 'seance-hiver']);
    expect(console.error).toHaveBeenCalledWith('[planning ics] événements non chargés :', expect.stringContaining('détail interne evenements'));
  });

  it('exception levée pendant la validation du jeton : 500 générique (withSentry), sans le détail', async () => {
    const { res } = await appeler(scenario({ praticiens: () => { throw new Error('détail interne praticiens'); } }));
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
  });
});

describe('plus de 1000 séances dans la fenêtre (2027-01-01)', () => {
  it('les séances à venir restent dans le flux', async () => {
    const lignes = Array.from({ length: 1500 }, (_, i) => ({ ...LIGNE_SEANCE_HIVER, id: `s-${i}` }));
    const { client } = fauxClient(scenario({
      seances: a => { const [de, fin] = op(a, 'range')[0] as [number, number]; return { data: lignes.slice(de, fin + 1), error: null }; },
    }));
    const lecture = await chargerSeancesPourIcs(client as never, PRATICIEN);
    expect(lecture.ok && lecture.seances.length).toBe(1500);
  });
});
