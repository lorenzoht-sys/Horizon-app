// Panne de lecture dans l'espace patient : 503, jamais un dossier vide (audit du 2027-01-01).
import { randomBytes } from 'node:crypto';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

let enPanne: string | null = null;
const LIGNES: Record<string, unknown[]> = {
  programmes: [{ id: 'prog-1' }], programme_seances: [{ id: 'sea-1' }],
};
function client() {
  return {
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit', 'insert', 'gte']) b[m] = () => b;
      const un = async () => ({ data: table === 'participants' ? { id: 'p1', praticien_id: null } : null, error: null });
      b.single = un; b.maybeSingle = un;
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(
        table === enPanne ? { data: null, error: { code: 'XX000', message: 'valeur sensible' } } : { data: LIGNES[table] ?? [], error: null },
      ).then(ok);
      return b;
    },
  };
}
vi.mock('../_lib/patientAuth.js', async (original) => ({ ...await original<object>(), getServiceClient: () => client() }));

const { signPatientToken } = await import('../_lib/patientAuth.js');
const handler = (await import('./me.js')).default as (req: object, res: object) => Promise<unknown>;

async function appeler() {
  const res = { statut: 0, corps: undefined as unknown, status(s: number) { res.statut = s; return res; }, json(c: unknown) { res.corps = c; return res; } };
  await handler({ method: 'GET', headers: { authorization: `Bearer ${await signPatientToken('p1')}` }, query: {} }, res);
  return res;
}

beforeAll(() => { process.env.PATIENT_SESSION_SECRET = randomBytes(32).toString('hex'); });
beforeEach(() => { enPanne = null; vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe('GET /api/patient/me : lecture ratée', () => {
  it('sans panne : 200', async () => {
    expect((await appeler()).statut).toBe(200);
  });

  it.each(['bilans', 'seances', 'programmes', 'documents_patient', 'activites_autonomes', 'programme_seances', 'programme_planning', 'programme_exercices'])(
    '%s illisible : 503, sans détail', async (table) => {
      enPanne = table;
      const res = await appeler();
      expect(res.statut).toBe(503);
      const journal = JSON.stringify([res.corps, vi.mocked(console.error).mock.calls]);
      expect(journal).toContain('XX000');
      expect(journal).not.toContain('valeur sensible');
    });
});
