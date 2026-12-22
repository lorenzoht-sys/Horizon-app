// POST /api/seances/supprimer-planifiees (lot Q-72, 2026-12-18).
//
// Fichier préfixé `_` : tout ce qui est sous api/ sans underscore devient une
// fonction Vercel (plafond de 12, même convention que api/patient/_me.test.ts).
//
// La route SUPPRIME des séances avec la clé service_role, donc sans RLS : le
// seul rempart, ce sont l'authentification, la vérification de propriété des
// contrats et les filtres de la suppression. Ces tests figent donc :
//   - qu'aucune lecture ni écriture n'a lieu avant l'authentification et la
//     validation du corps, ni après un refus ;
//   - que la suppression porte sur les contrats VÉRIFIÉS du praticien, sur le
//     statut 'planifiee' et sur la date minimale, et sur rien d'autre ;
//   - la trace d'audit de la réduction de fin de contrat ;
//   - que les erreurs Supabase sont rendues sans leur détail.
//
// Seul getServiceClient est simulé : extractBearerToken, getClientIp et
// logAuditEvent sont les vrais helpers, et tournent contre le faux client.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Faux client Supabase ────────────────────────────────────────────────────
// Chaque `from()` ouvre un « appel » qui enregistre les méthodes chaînées ; le
// résultat est fourni par une fonction de réponse selon la table et les opérations.
type Op = [string, unknown[]];
type Appel = { table: string; ops: Op[] };
type Resultat = { data?: unknown; error?: unknown };
type ResultatUtilisateur = { data: { user: { id: string } | null } | null; error: unknown };

function fauxClient(
  repondre: (a: Appel) => Resultat,
  getUser: (jeton: string) => ResultatUtilisateur,
  acces: (participantId: string) => Resultat,
) {
  const appels: Appel[] = [];
  const jetonsVerifies: string[] = [];
  const accesVerifies: Record<string, unknown>[] = [];
  const client = {
    // acces_participant_pour : le droit au dossier, décidé en base.
    rpc: async (nom: string, args: Record<string, unknown>) => {
      if (nom !== 'acces_participant_pour') throw new Error(`fonction inattendue : ${nom}`);
      accesVerifies.push(args);
      return acces(args.p_participant_id as string);
    },
    auth: {
      getUser: async (jeton: string) => { jetonsVerifies.push(jeton); return getUser(jeton); },
    },
    from(table: string) {
      const appel: Appel = { table, ops: [] };
      appels.push(appel);
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'neq', 'in', 'gte', 'lte', 'lt', 'gt', 'delete', 'insert', 'update', 'order', 'single', 'maybeSingle']) {
        b[m] = (...args: unknown[]) => { appel.ops.push([m, args]); return b; };
      }
      b.then = (ok: (v: Resultat) => unknown, ko: (e: unknown) => unknown) =>
        Promise.resolve().then(() => repondre(appel)).then(ok, ko);
      return b;
    },
  };
  return { client, appels, jetonsVerifies, accesVerifies };
}

const op = (a: Appel, m: string) => a.ops.filter(([nom]) => nom === m).map(([, args]) => args);
const nomsOps = (a: Appel) => a.ops.map(([nom]) => nom);
const estSuppression = (a: Appel) => op(a, 'delete').length > 0;

// ── Jeu de données fictif ───────────────────────────────────────────────────
const JETON = 'jeton-fictif-praticien';
const PRATICIEN = 'prat-fictif-A';

function scenario(surcharges: Partial<Record<string, Resultat | ((a: Appel) => Resultat)>> = {}) {
  const base: Record<string, (a: Appel) => Resultat> = {
    // Le faux renvoie les identifiants demandés, dans l'ordre inverse : la
    // route doit utiliser la liste vérifiée par la base. Tous les contrats
    // fictifs appartiennent au participant 'part-1'.
    contrats: a => ({ data: [...((op(a, 'in')[0]?.[1] as string[]) ?? [])].reverse().map(id => ({ id, participant_id: 'part-1' })), error: null }),
    seances: () => ({
      data: [
        { id: 's2', date: '2027-01-20' },
        { id: 's1', date: '2027-01-06' },
        { id: 's3', date: '2027-02-03' },
      ],
      error: null,
    }),
    audit_logs: () => ({ error: null }),
  };
  return (a: Appel): Resultat => {
    const s = surcharges[a.table];
    if (s !== undefined) return typeof s === 'function' ? s(a) : s;
    const f = base[a.table];
    if (!f) throw new Error(`table inattendue : ${a.table}`);
    return f(a);
  };
}

const utilisateurValide = (): ResultatUtilisateur => ({ data: { user: { id: PRATICIEN } }, error: null });

// ── Mocks ───────────────────────────────────────────────────────────────────
let clientCourant: ReturnType<typeof fauxClient>['client'] | null = null;
const getServiceClient = vi.fn(() => {
  if (!clientCourant) throw new Error('SUPABASE_SERVICE_ROLE_KEY manquante (détail interne)');
  return clientCourant;
});
vi.mock('../_lib/patientAuth.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../_lib/patientAuth.js')>()),
  getServiceClient: () => getServiceClient(),
}));

type Route = (req: object, res: object) => Promise<unknown>;
const handler = (await import('./supprimer-planifiees.js')).default as Route;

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

type Corps = Record<string, unknown> | undefined;
type Requete = { method: string; url: string; headers: Record<string, string | undefined>; body: Corps };
function requete(body: Corps = { contratIds: ['ctr-1', 'ctr-2'], dateMin: '2027-01-01' }, options: { method?: string; headers?: Record<string, string | undefined> } = {}): Requete {
  return {
    method: options.method ?? 'POST',
    url: '/api/seances/supprimer-planifiees',
    headers: { authorization: `Bearer ${JETON}`, 'x-forwarded-for': '203.0.113.9, 10.0.0.1', ...options.headers },
    body,
  };
}

async function appeler(
  req: Requete = requete(),
  repondre = scenario(),
  getUser: (jeton: string) => ResultatUtilisateur = utilisateurValide,
  acces: (participantId: string) => Resultat = () => ({ data: true, error: null }),
) {
  const faux = fauxClient(repondre, getUser, acces);
  clientCourant = faux.client;
  const res = reponse();
  await handler(req, res);
  return { res, appels: faux.appels, jetonsVerifies: faux.jetonsVerifies, accesVerifies: faux.accesVerifies };
}

beforeEach(() => {
  clientCourant = null;
  getServiceClient.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

// ── Refus avant toute donnée ────────────────────────────────────────────────
describe('/api/seances/supprimer-planifiees : refus avant toute lecture ou écriture', () => {
  it.each(['GET', 'PUT', 'DELETE', 'PATCH'])('méthode %s : 405, aucun client ouvert', async methode => {
    const { res, appels, jetonsVerifies } = await appeler(requete(undefined, { method: methode }));
    expect(res.statut).toBe(405);
    expect(res.corps).toEqual({ error: 'Method not allowed' });
    expect(getServiceClient).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
    expect(jetonsVerifies).toEqual([]);
  });

  it.each<[string, string | undefined]>([
    ['en-tête absent', undefined],
    ['en-tête vide', ''],
    ['schéma autre que Bearer', `Basic ${JETON}`],
    ['Bearer sans jeton', 'Bearer '],
  ])('Authorization %s : 401, aucun client ouvert', async (_cas, valeur) => {
    const { res, appels } = await appeler(requete(undefined, { headers: { authorization: valeur } }));
    expect(res.statut).toBe(401);
    expect(res.corps).toEqual({ error: 'Authentification requise' });
    expect(getServiceClient).not.toHaveBeenCalled();
    expect(appels).toEqual([]);
  });

  it('client service indisponible : 500 générique, sans le détail de l\'erreur', async () => {
    const res = reponse();
    clientCourant = null;
    await handler(requete(), res);
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
    expect(JSON.stringify(res.corps)).not.toContain('SUPABASE');
  });

  it('le jeton transmis à auth.getUser est celui de l\'en-tête, sans le préfixe Bearer', async () => {
    const { jetonsVerifies } = await appeler();
    expect(jetonsVerifies).toEqual([JETON]);
  });

  it.each<[string, ResultatUtilisateur]>([
    ['erreur d\'authentification', { data: { user: { id: PRATICIEN } }, error: { message: 'détail interne jwt' } }],
    ['aucun utilisateur', { data: { user: null }, error: null }],
    ['data null', { data: null, error: null }],
  ])('session invalide (%s) : 401, aucune table touchée', async (_cas, resultat) => {
    const { res, appels } = await appeler(requete(), scenario(), () => resultat);
    expect(res.statut).toBe(401);
    expect(res.corps).toEqual({ error: 'Session invalide ou expirée' });
    expect(appels).toEqual([]);
  });

  it.each<[string, Corps]>([
    ['corps absent', undefined],
    ['contratIds absent', { dateMin: '2027-01-01' }],
    ['contratIds vide', { contratIds: [], dateMin: '2027-01-01' }],
    ['contratIds non tableau', { contratIds: 'ctr-1', dateMin: '2027-01-01' }],
    ['dateMin absente', { contratIds: ['ctr-1'] }],
    ['dateMin non chaîne', { contratIds: ['ctr-1'], dateMin: 20270101 }],
    // 2026-12-20 : dateMin validée au format AAAA-MM-JJ.
    ['dateMin vide', { contratIds: ['ctr-1'], dateMin: '' }],
    ['dateMin qui n\'est pas une date', { contratIds: ['ctr-1'], dateMin: 'pas-une-date' }],
    ['dateMin sans zéros', { contratIds: ['ctr-1'], dateMin: '2027-1-1' }],
    ['dateMin avec heure', { contratIds: ['ctr-1'], dateMin: '2027-01-01T00:00:00Z' }],
  ])('corps invalide (%s) : 400, aucune table touchée', async (_cas, body) => {
    // Spread : `requete(undefined)` reprendrait le corps par défaut.
    const { res, appels } = await appeler({ ...requete(), body });
    expect(res.statut).toBe(400);
    expect(res.corps).toEqual({ error: 'contratIds[] et dateMin requis' });
    expect(appels).toEqual([]);
  });

  it('exception levée par auth.getUser : 500 générique (withSentry), sans le détail', async () => {
    const { res, appels } = await appeler(requete(), scenario(), () => { throw new Error('détail interne auth'); });
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur serveur' });
    expect(appels).toEqual([]);
  });
});

// ── Vérification de propriété des contrats ──────────────────────────────────
describe('/api/seances/supprimer-planifiees : propriété des contrats', () => {
  it('première requête : contrats demandés ; le droit au dossier est vérifié pour le praticien de la SESSION', async () => {
    const { appels, accesVerifies } = await appeler();
    expect(appels[0].table).toBe('contrats');
    expect(op(appels[0], 'select')).toEqual([['id, participant_id']]);
    expect(op(appels[0], 'in')).toEqual([['id', ['ctr-1', 'ctr-2']]]);
    expect(op(appels[0], 'eq')).toEqual([]);
    expect(estSuppression(appels[0])).toBe(false);
    // Deux contrats du même bénéficiaire : un seul dossier à vérifier.
    expect(accesVerifies).toEqual([{ p_participant_id: 'part-1', p_user_id: PRATICIEN }]);
  });

  it('un praticien_id glissé dans le corps est ignoré : seul celui de la session compte', async () => {
    const { accesVerifies } = await appeler(requete({ contratIds: ['ctr-1'], dateMin: '2027-01-01', praticienId: 'prat-fictif-B', praticien_id: 'prat-fictif-B' }));
    expect(accesVerifies).toEqual([{ p_participant_id: 'part-1', p_user_id: PRATICIEN }]);
  });

  it('un des dossiers n\'est pas accessible : 403, aucune séance touchée', async () => {
    const { res, appels, accesVerifies } = await appeler(
      requete(),
      scenario({ contrats: { data: [{ id: 'ctr-1', participant_id: 'part-1' }, { id: 'ctr-2', participant_id: 'part-autrui' }], error: null } }),
      utilisateurValide,
      id => ({ data: id === 'part-1', error: null }),
    );
    expect(res.statut).toBe(403);
    expect(res.corps).toEqual({ error: 'Accès refusé : certains contrats ne vous appartiennent pas' });
    expect(accesVerifies.map(a => a.p_participant_id)).toEqual(['part-1', 'part-autrui']);
    expect(appels.map(a => a.table)).toEqual(['contrats']);
  });

  it('droit au dossier invérifiable : 500 sans détail, aucune séance touchée', async () => {
    const { res, appels } = await appeler(requete(), scenario(), utilisateurValide, () => ({ data: null, error: { message: 'détail interne rpc' } }));
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur vérification contrats' });
    expect(appels.map(a => a.table)).toEqual(['contrats']);
  });

  it('un contrat sur deux est introuvable : 403, aucune séance touchée', async () => {
    const { res, appels } = await appeler(requete(), scenario({ contrats: { data: [{ id: 'ctr-1' }], error: null } }));
    expect(res.statut).toBe(403);
    expect(res.corps).toEqual({ error: 'Accès refusé : certains contrats ne vous appartiennent pas' });
    expect(appels.map(a => a.table)).toEqual(['contrats']);
  });

  it('aucun contrat retrouvé (data null) : 403, aucune séance touchée', async () => {
    const { res, appels } = await appeler(requete(), scenario({ contrats: { data: null, error: null } }));
    expect(res.statut).toBe(403);
    expect(appels.map(a => a.table)).toEqual(['contrats']);
  });

  // 2026-12-20 : contratIds est dédoublonné avant la vérification. Avant, un
  // identifiant répété faisait échouer la comparaison des longueurs (403).
  it('identifiant répété dans contratIds : dédoublonné, vérifié et supprimé une seule fois', async () => {
    const { res, appels } = await appeler(
      requete({ contratIds: ['ctr-1', 'ctr-1'], dateMin: '2027-01-01' }),
      scenario({ contrats: { data: [{ id: 'ctr-1', participant_id: 'part-1' }], error: null } }),
    );
    expect(res.statut).toBe(200);
    expect(appels.map(a => a.table)).toEqual(['contrats', 'seances']);
    expect(op(appels[0], 'in')).toEqual([['id', ['ctr-1']]]);
    expect(op(appels.find(estSuppression)!, 'in')).toEqual([['contrat_id', ['ctr-1']]]);
  });

  it('identifiant répété plus un contrat d\'un autre praticien : toujours 403', async () => {
    const { res, appels } = await appeler(
      requete({ contratIds: ['ctr-1', 'ctr-1', 'ctr-autre'], dateMin: '2027-01-01' }),
      scenario({ contrats: { data: [{ id: 'ctr-1', participant_id: 'part-1' }], error: null } }),
    );
    expect(res.statut).toBe(403);
    expect(appels.map(a => a.table)).toEqual(['contrats']);
  });

  it('erreur Supabase à la vérification : 500 sans détail, aucune séance touchée', async () => {
    const { res, appels } = await appeler(requete(), scenario({ contrats: { data: null, error: { message: 'détail interne contrats' } } }));
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur vérification contrats' });
    expect(appels.map(a => a.table)).toEqual(['contrats']);
  });
});

// ── Suppression ─────────────────────────────────────────────────────────────
describe('/api/seances/supprimer-planifiees : filtres de la suppression', () => {
  it('suppression bornée aux contrats vérifiés, au statut planifiee et à la date minimale, rien d\'autre', async () => {
    const { res, appels } = await appeler();
    expect(res.statut).toBe(200);
    const suppressions = appels.filter(estSuppression);
    expect(suppressions).toHaveLength(1);
    const s = suppressions[0];
    expect(s.table).toBe('seances');
    expect(nomsOps(s)).toEqual(['delete', 'in', 'eq', 'gte', 'select']);
    // Liste issue de la base (ordre inverse dans le faux), pas du corps de la requête.
    expect(op(s, 'in')).toEqual([['contrat_id', ['ctr-2', 'ctr-1']]]);
    expect(op(s, 'eq')).toEqual([['statut', 'planifiee']]);
    expect(op(s, 'gte')).toEqual([['date', '2027-01-01']]);
    expect(op(s, 'select')).toEqual([['id, date']]);
  });

  it('la vérification de propriété précède la suppression', async () => {
    const { appels } = await appeler();
    expect(appels.map(a => a.table)).toEqual(['contrats', 'seances']);
  });

  it('réponse : ok et nombre de séances supprimées, sans les identifiants ni les dates', async () => {
    const { res } = await appeler();
    expect(res.corps).toEqual({ ok: true, supprimees: 3 });
  });

  it('aucune séance supprimée (data null) : 0', async () => {
    const { res } = await appeler(requete(), scenario({ seances: { data: null, error: null } }));
    expect(res.statut).toBe(200);
    expect(res.corps).toEqual({ ok: true, supprimees: 0 });
  });

  it('erreur Supabase à la suppression : 500 sans détail, aucune trace d\'audit', async () => {
    const { res, appels } = await appeler(
      requete({ contratIds: ['ctr-1'], dateMin: '2027-01-01', raison: 'fin_de_contrat', participantId: 'part-1' }),
      scenario({ seances: { data: null, error: { message: 'détail interne seances' } } }),
    );
    expect(res.statut).toBe(500);
    expect(res.corps).toEqual({ error: 'Erreur suppression séances' });
    expect(appels.some(a => a.table === 'audit_logs')).toBe(false);
  });

});

// ── Trace d'audit (réduction de la fin de contrat) ──────────────────────────
describe('/api/seances/supprimer-planifiees : trace d\'audit', () => {
  const corpsFinContrat = { contratIds: ['ctr-1', 'ctr-2'], dateMin: '2027-01-01', raison: 'fin_de_contrat', participantId: 'part-1' };
  const insertionsAudit = (appels: Appel[]) => appels.filter(a => a.table === 'audit_logs').flatMap(a => op(a, 'insert'));

  it('fin_de_contrat avec suppressions : une ligne (participant, IP, nombre, plage triée), après la suppression', async () => {
    const { res, appels } = await appeler(requete(corpsFinContrat));
    expect(res.statut).toBe(200);
    expect(appels.map(a => a.table)).toEqual(['contrats', 'seances', 'audit_logs']);
    expect(insertionsAudit(appels)).toEqual([[{
      event_type: 'praticien_seances_supprimees_fin_contrat',
      participant_id: 'part-1',
      ip: '203.0.113.9',
      success: true,
      metadata: { praticienId: PRATICIEN, contratIds: ['ctr-2', 'ctr-1'], nombre: 3, dateDebut: '2027-01-06', dateFin: '2027-02-03' },
    }]]);
  });

  it('participantId non chaîne : participant_id null', async () => {
    const { appels } = await appeler(requete({ ...corpsFinContrat, participantId: 42 }));
    const [[ligne]] = insertionsAudit(appels) as [[Record<string, unknown>]];
    expect(ligne.participant_id).toBeNull();
  });

  it('fin_de_contrat sans aucune séance supprimée : pas de trace', async () => {
    const { appels } = await appeler(requete(corpsFinContrat), scenario({ seances: { data: [], error: null } }));
    expect(appels.some(a => a.table === 'audit_logs')).toBe(false);
  });

  it.each<[string, Corps]>([
    ['raison absente', { contratIds: ['ctr-1'], dateMin: '2027-01-01', participantId: 'part-1' }],
    ['autre raison', { contratIds: ['ctr-1'], dateMin: '2027-01-01', raison: 'suppression_contrat', participantId: 'part-1' }],
  ])('%s : pas de trace', async (_cas, body) => {
    const { res, appels } = await appeler(requete(body));
    expect(res.statut).toBe(200);
    expect(appels.some(a => a.table === 'audit_logs')).toBe(false);
  });

  // 2026-12-20 : participantId n'est écrit dans la trace que s'il est le
  // participant de tous les contrats vérifiés ; sinon participant_id null.
  // La suppression elle-même ne dépend pas de participantId.
  it('participantId sans lien avec les contrats : participant_id null, suppression inchangée', async () => {
    const { res, appels } = await appeler(requete({ ...corpsFinContrat, participantId: 'part-sans-lien' }));
    expect(res.statut).toBe(200);
    expect(res.corps).toEqual({ ok: true, supprimees: 3 });
    const [[ligne]] = insertionsAudit(appels) as [[Record<string, unknown>]];
    expect(ligne.participant_id).toBeNull();
  });

  it('contrats de participants différents : participant_id null', async () => {
    const { appels } = await appeler(
      requete(corpsFinContrat),
      scenario({ contrats: { data: [{ id: 'ctr-1', participant_id: 'part-1' }, { id: 'ctr-2', participant_id: 'part-2' }], error: null } }),
    );
    const [[ligne]] = insertionsAudit(appels) as [[Record<string, unknown>]];
    expect(ligne.participant_id).toBeNull();
  });

  it('échec d\'écriture de la trace : la réponse reste 200', async () => {
    const { res } = await appeler(requete(corpsFinContrat), scenario({ audit_logs: { error: { message: 'détail interne audit' } } }));
    expect(res.statut).toBe(200);
    expect(res.corps).toEqual({ ok: true, supprimees: 3 });
  });
});
