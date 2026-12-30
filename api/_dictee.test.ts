// POST/GET /api/dictee : seul un praticien connecté atteint le moteur, et rien de ce qu'il dit ne fuit dans les journaux.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const etat = vi.hoisted(() => ({ utilisateur: { id: 'prat-1' } as { id: string } | null, compte: 0, ajouts: [] as unknown[] }));
vi.mock('./_lib/patientAuth.js', async original => ({
  ...(await original<typeof import('./_lib/patientAuth.js')>()),
  getServiceClient: () => {
    const requete = { select: () => requete, eq: () => requete, gte: () => Promise.resolve({ count: etat.compte, error: null }), insert: (l: unknown) => { etat.ajouts.push(l); return Promise.resolve({ error: null }); } };
    return { auth: { getUser: () => Promise.resolve({ data: { user: etat.utilisateur }, error: null }) }, from: () => requete };
  },
}));
const { default: handler } = await import('./dictee.js');

async function appeler(method: string, body?: unknown, jeton: string | null = 'jeton') {
  const r = { statut: 0, corps: undefined as unknown };
  const res = { status(s: number) { r.statut = s; return res; }, json(c: unknown) { r.corps = c; return res; }, setHeader() { return res; } };
  await handler({ method, body, headers: jeton ? { authorization: `Bearer ${jeton}` } : {}, query: {} } as never, res as never);
  return r;
}
const moteur = vi.fn();

beforeEach(() => {
  Object.assign(etat, { utilisateur: { id: 'prat-1' }, compte: 0, ajouts: [] });
  vi.stubEnv('DICTEE_URL', 'https://moteur.exemple.fr/'); vi.stubEnv('DICTEE_SECRET', 'secret-du-moteur');
  moteur.mockReset().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ texte: 'Séance fictive.' }), { status: 200 })));
  vi.stubGlobal('fetch', moteur);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('/api/dictee', () => {
  it('sans session valide : 401, le moteur n\'est pas appelé', async () => {
    expect((await appeler('POST', { audio: 'AAAA' }, null)).statut).toBe(401);
    etat.utilisateur = null;
    expect((await appeler('POST', { audio: 'AAAA' })).statut).toBe(401);
    expect(moteur).not.toHaveBeenCalled();
  });

  it('GET dit si le moteur est branché, sans donner son adresse', async () => {
    expect((await appeler('GET')).corps).toEqual({ disponible: true });
    vi.stubEnv('DICTEE_SECRET', '');
    expect((await appeler('GET')).corps).toEqual({ disponible: false });
    expect((await appeler('POST', { audio: 'AAAA' })).statut).toBe(503);
  });

  it('transmet le son avec le secret et rend le texte', async () => {
    expect(await appeler('POST', { audio: 'AAAA' })).toEqual({ statut: 200, corps: { texte: 'Séance fictive.' } });
    const [url, init] = moteur.mock.calls[0];
    expect(url).toBe('https://moteur.exemple.fr/transcrire');
    expect(init.headers.Authorization).toBe('Bearer secret-du-moteur');
    expect(JSON.parse(init.body)).toEqual({ audio: 'AAAA' });
    expect(etat.ajouts).toEqual([{ portee: 'assistant', praticien_id: 'prat-1' }]);
  });

  it('refuse un son absent ou mal formé, et au-delà de 60 dictées par heure', async () => {
    for (const audio of [undefined, '', 12, 'pas du base64 !']) expect((await appeler('POST', { audio })).statut).toBe(400);
    etat.compte = 60;
    expect((await appeler('POST', { audio: 'AAAA' })).statut).toBe(429);
    expect(moteur).not.toHaveBeenCalled();
  });

  it('panne du moteur : message simple, rien du contenu dans les journaux', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    moteur.mockImplementation(() => Promise.resolve(new Response('douleur au genou', { status: 500 })));
    expect((await appeler('POST', { audio: 'AAAA' })).statut).toBe(502);
    moteur.mockImplementation(() => Promise.reject(new Error('réseau')));
    expect((await appeler('POST', { audio: 'AAAA' })).statut).toBe(502);
    moteur.mockImplementation(() => Promise.resolve(new Response('{}', { status: 422 })));
    expect((await appeler('POST', { audio: 'AAAA' })).statut).toBe(422);
    expect(journal.mock.calls.flat().join(' ')).not.toMatch(/douleur|AAAA|secret-du-moteur/);
  });
});
