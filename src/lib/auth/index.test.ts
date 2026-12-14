// Point d'entrée de l'authentification : chaque fonction doit, interrupteur
// éteint, refaire EXACTEMENT l'appel Supabase d'avant (mêmes arguments), et,
// interrupteur allumé, ne plus jamais toucher `supabase.auth` (supabase-js lève
// une erreur dès qu'on y accède avec l'option `accessToken`).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => {
  const unsubscribe = vi.fn();
  const auth = {
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe } } })),
    signOut: vi.fn(),
    signInWithPassword: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
  };
  // Comme supabase-js avec l'option accessToken : tout accès à `auth` lève.
  const authInterdit = new Proxy({}, {
    get(_c, prop) { throw new Error(`supabase.auth.${String(prop)} interdit avec accessToken`); },
  });
  const createClient = vi.fn((...args: unknown[]) => ({ auth: args.length > 2 ? authInterdit : auth }));
  const kc = {
    jetonKeycloak: vi.fn(),
    sessionKeycloak: vi.fn(),
    ecouterKeycloak: vi.fn(),
    deconnecterKeycloak: vi.fn(),
    utilisateurKeycloak: vi.fn(),
  };
  return { auth, unsubscribe, createClient, kc };
});

vi.mock('@supabase/supabase-js', () => ({ createClient: h.createClient }));
vi.mock('./keycloak', () => h.kc);

async function charger(fournisseur?: string) {
  vi.resetModules();
  if (fournisseur !== undefined) vi.stubEnv('VITE_AUTH_FOURNISSEUR', fournisseur);
  const [auth, supabase, session] = await Promise.all([import('./index'), import('../supabase'), import('../session')]);
  return { ...auth, ...supabase, ...session };
}

const sessionSupabase = { access_token: 'jeton-supabase', user: { id: 'u-1', email: 'a@exemple.test' } };
const sessionKc = { access_token: 'jeton-keycloak', user: { id: 'u-2', email: 'b@exemple.test' } };

beforeEach(() => {
  h.createClient.mockClear();
  h.unsubscribe.mockReset();
  for (const f of Object.values(h.auth)) f.mockClear();
  for (const f of Object.values(h.kc)) f.mockReset();
});

afterEach(() => vi.unstubAllEnvs());

describe('interrupteur éteint (défaut) : appels Supabase inchangés', () => {
  it('client créé avec la seule URL et la clé anonyme, sans option', async () => {
    await charger();
    expect(h.createClient).toHaveBeenCalledTimes(1);
    expect(h.createClient.mock.calls[0]).toEqual(['http://127.0.0.1:54321', 'cle-anonyme-de-test']);
  });

  it('une valeur inconnue garde Supabase', async () => {
    await charger('Keycloak');
    expect(h.createClient.mock.calls[0]).toHaveLength(2);
  });

  it('lireSession = getSession().data.session', async () => {
    h.auth.getSession.mockResolvedValue({ data: { session: sessionSupabase }, error: null });
    const { lireSession } = await charger();
    expect(await lireSession()).toBe(sessionSupabase);
    expect(h.kc.sessionKeycloak).not.toHaveBeenCalled();
  });

  it('ecouterSession branche onAuthStateChange et se désabonne', async () => {
    const { ecouterSession } = await charger();
    const rappel = vi.fn();
    const seDesabonner = ecouterSession(rappel);
    expect(h.auth.onAuthStateChange).toHaveBeenCalledWith(rappel);
    seDesabonner();
    expect(h.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('déconnexion : portée par défaut, puis portée locale', async () => {
    const { deconnecter } = await charger();
    await deconnecter();
    await deconnecter({ scope: 'local' });
    expect(h.auth.signOut.mock.calls).toEqual([[undefined], [{ scope: 'local' }]]);
    expect(h.kc.deconnecterKeycloak).not.toHaveBeenCalled();
  });

  it('connexion, oubli et définition du mot de passe : mêmes arguments qu’avant', async () => {
    const { connecterParMotDePasse, envoyerLienReinitialisation, definirMotDePasse } = await charger();
    await connecterParMotDePasse('a@exemple.test', 'secret');
    await envoyerLienReinitialisation('a@exemple.test', 'https://app.exemple.test/reset-password');
    await definirMotDePasse('nouveau');
    expect(h.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@exemple.test', password: 'secret' });
    expect(h.auth.resetPasswordForEmail).toHaveBeenCalledWith('a@exemple.test', { redirectTo: 'https://app.exemple.test/reset-password' });
    expect(h.auth.updateUser).toHaveBeenCalledWith({ password: 'nouveau' });
  });

  it('getAuthHeader lit le jeton de la session Supabase', async () => {
    h.auth.getSession.mockResolvedValue({ data: { session: sessionSupabase }, error: null });
    const { getAuthHeader } = await charger();
    expect(await getAuthHeader()).toEqual({ Authorization: 'Bearer jeton-supabase' });
    expect(h.kc.jetonKeycloak).not.toHaveBeenCalled();
  });
});

describe('interrupteur allumé : Keycloak', () => {
  it('le jeton Keycloak est transmis à supabase-js par l’option accessToken', async () => {
    h.kc.jetonKeycloak.mockResolvedValue('jeton-keycloak');
    await charger('keycloak');
    const [url, cle, options] = h.createClient.mock.calls[0] as [string, string, { accessToken: () => Promise<string | null> }];
    expect([url, cle]).toEqual(['http://127.0.0.1:54321', 'cle-anonyme-de-test']);
    expect(await options.accessToken()).toBe('jeton-keycloak');
  });

  it('getAuthHeader (routes api/) porte le jeton Keycloak', async () => {
    h.kc.jetonKeycloak.mockResolvedValue('jeton-keycloak');
    const { getAuthHeader } = await charger('keycloak');
    expect(await getAuthHeader()).toEqual({ Authorization: 'Bearer jeton-keycloak' });
  });

  it('sans jeton, aucun en-tête', async () => {
    h.kc.jetonKeycloak.mockResolvedValue(null);
    const { getAuthHeader } = await charger('keycloak');
    expect(await getAuthHeader()).toEqual({});
  });

  it('session, identité et déconnexion passent par Keycloak sans toucher supabase.auth', async () => {
    h.kc.sessionKeycloak.mockResolvedValue(sessionKc);
    h.kc.utilisateurKeycloak.mockResolvedValue(sessionKc.user);
    const { lireSession, utilisateurCourant, deconnecter } = await charger('keycloak');
    expect(await lireSession()).toBe(sessionKc);
    expect(await utilisateurCourant()).toEqual(sessionKc.user);
    await deconnecter({ scope: 'local' });
    expect(h.kc.deconnecterKeycloak).toHaveBeenCalledTimes(1);
    for (const f of Object.values(h.auth)) expect(f).not.toHaveBeenCalled();
  });

  it('événements : SIGNED_IN avec la session, SIGNED_OUT sans', async () => {
    h.kc.sessionKeycloak.mockResolvedValue(sessionKc);
    const desabonnement = vi.fn();
    h.kc.ecouterKeycloak.mockReturnValue(desabonnement);
    const { ecouterSession } = await charger('keycloak');
    const rappel = vi.fn();
    const seDesabonner = ecouterSession(rappel);
    const emettre = h.kc.ecouterKeycloak.mock.calls[0][0] as (e: string) => void;

    emettre('SIGNED_IN');
    await vi.waitFor(() => expect(rappel).toHaveBeenCalledWith('SIGNED_IN', sessionKc));
    emettre('SIGNED_OUT');
    expect(rappel).toHaveBeenLastCalledWith('SIGNED_OUT', null);
    seDesabonner();
    expect(desabonnement).toHaveBeenCalledTimes(1);
  });
});
