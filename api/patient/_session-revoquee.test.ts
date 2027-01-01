// Code d'accès renouvelé (migration 20270102100000) : toute session ouverte avant est refusée, sur les cinq routes.
import { randomBytes } from 'node:crypto';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

type Lecture = { data: unknown; error: { code: string } | null };
let lecture: Lecture;
const tables: string[] = [];
const client = {
  from(table: string) {
    tables.push(table);
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq']) b[m] = () => b;
    b.maybeSingle = async () => lecture;
    return b;
  },
};
vi.mock('../_lib/patientAuth.js', async (original) => ({ ...await original<object>(), getServiceClient: () => client }));

const { signPatientToken, lireJetonPatient, refusSession } = await import('../_lib/patientAuth.js');
type Route = (req: object, res: object) => Promise<unknown>;
const uuid = '11111111-1111-4111-8111-111111111111';
const routes: Record<string, [Route, string, object]> = {
  me: [(await import('./me.js')).default as Route, 'GET', {}],
  seance: [(await import('./seance.js')).default as Route, 'POST', { programmeId: uuid, seanceId: uuid, dateSeance: '2027-01-01', statut: 'terminee', exercices: [] }],
  'retour-seance': [(await import('./retour-seance.js')).default as Route, 'POST', { borgRpe: 5, bienEtre: 3 }],
  activite: [(await import('./activite.js')).default as Route, 'POST', { type: 'facture-pdf' }],
  'push-subscribe': [(await import('./push-subscribe.js')).default as Route, 'DELETE', { endpoint: 'x' }],
};

const EMIS = '2027-01-02T10:00:00.400Z';
beforeAll(() => { process.env.PATIENT_SESSION_SECRET = randomBytes(32).toString('hex'); });
beforeEach(() => { tables.length = 0; vi.useFakeTimers({ toFake: ['Date'], now: new Date(EMIS) }); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const change = (le: string | null): Lecture => ({ data: { code_acces_change_le: le }, error: null });

describe('code renouvelé après l’ouverture de la session', () => {
  it.each(Object.keys(routes))('%s : 401, rien d’autre n’est lu', async (nom) => {
    lecture = change('2027-01-02T11:00:00Z');
    const [handler, method, body] = routes[nom];
    const res = { statut: 0, corps: undefined as unknown, status(s: number) { res.statut = s; return res; }, json(c: unknown) { res.corps = c; return res; } };
    await handler({ method, headers: { authorization: `Bearer ${await signPatientToken('p1')}` }, query: {}, body }, res);
    expect(res.statut).toBe(401);
    expect(tables).toEqual(['participants']);
  });
});

describe('refusSession', () => {
  const verifier = async () => refusSession(client as never, await lireJetonPatient(await signPatientToken('p1')));

  it('jamais renouvelé, ou renouvelé avant la connexion (même seconde comprise) : accepté', async () => {
    for (const le of [null, '2027-01-02T09:00:00Z', '2027-01-02T10:00:00.900Z']) {
      lecture = change(le);
      expect(await verifier()).toBeNull();
    }
  });

  it('migration pas encore appliquée : accepté, aucun code n’a pu être renouvelé', async () => {
    lecture = { data: null, error: { code: '42703' } };
    expect(await verifier()).toBeNull();
  });

  it('base en panne : 503, jamais « code changé »', async () => {
    lecture = { data: null, error: { code: 'XX000' } };
    expect((await verifier())?.statut).toBe(503);
  });
});
