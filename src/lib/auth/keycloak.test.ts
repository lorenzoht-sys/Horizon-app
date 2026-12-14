// Fournisseur Keycloak : paramètres OIDC, jeton transmis à supabase-js,
// retour de connexion, déconnexion. oidc-client-ts est simulé : aucun appel
// réseau, aucun vrai Keycloak.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mgr = {
  getUser: vi.fn(),
  signinRedirect: vi.fn(),
  signinRedirectCallback: vi.fn(),
  signinSilent: vi.fn(),
  signoutRedirect: vi.fn(),
  signoutRedirectCallback: vi.fn(),
  removeUser: vi.fn(),
  events: {
    addUserUnloaded: vi.fn(),
    addSilentRenewError: vi.fn(),
  },
};
let parametresRecus: Record<string, unknown> | null = null;

vi.mock('oidc-client-ts', () => ({
  UserManager: vi.fn(function (this: unknown, parametres: Record<string, unknown>) {
    parametresRecus = parametres;
    return mgr;
  }),
  WebStorageStateStore: vi.fn(function (this: unknown, options: unknown) { return { options }; }),
}));

const conf = { url: 'https://auth.exemple.test', realm: 'horizon', clientId: 'horizon-front' };
const utilisateur = (surcharge: Record<string, unknown> = {}) => ({
  access_token: 'jeton-acces',
  refresh_token: 'jeton-rafraichissement',
  expired: false,
  profile: { sub: '11111111-2222-4333-8444-555555555555', email: 'praticien@exemple.test' },
  ...surcharge,
});

const replaceState = vi.fn();
function poserFenetre(chemin = '/', requete = '') {
  vi.stubGlobal('window', {
    location: { origin: 'https://app.exemple.test', pathname: chemin, search: requete },
    history: { state: null, replaceState },
    localStorage: {},
  });
}

async function charger() {
  vi.resetModules();
  return import('./keycloak');
}

beforeEach(() => {
  vi.stubEnv('VITE_KEYCLOAK_URL', conf.url);
  vi.stubEnv('VITE_KEYCLOAK_REALM', conf.realm);
  vi.stubEnv('VITE_KEYCLOAK_CLIENT_ID', conf.clientId);
  poserFenetre();
  parametresRecus = null;
  for (const f of [mgr.getUser, mgr.signinRedirect, mgr.signinRedirectCallback, mgr.signinSilent,
    mgr.signoutRedirect, mgr.signoutRedirectCallback, mgr.removeUser, mgr.events.addUserUnloaded, mgr.events.addSilentRenewError, replaceState]) {
    f.mockReset();
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('parametresOidc', () => {
  it('code + PKCE, retour et sortie sur /login, renouvellement automatique', async () => {
    const { parametresOidc } = await charger();
    expect(parametresOidc(conf, 'https://app.exemple.test')).toEqual({
      authority: 'https://auth.exemple.test/realms/horizon',
      client_id: 'horizon-front',
      redirect_uri: 'https://app.exemple.test/login',
      post_logout_redirect_uri: 'https://app.exemple.test/login',
      response_type: 'code',
      scope: 'openid email',
      automaticSilentRenew: true,
    });
  });

  it('le client réel reçoit ces paramètres et garde la session en localStorage', async () => {
    mgr.getUser.mockResolvedValue(null);
    const { jetonKeycloak } = await charger();
    await jetonKeycloak();
    expect(parametresRecus).toMatchObject({ client_id: 'horizon-front', redirect_uri: 'https://app.exemple.test/login' });
    expect(parametresRecus?.userStore).toEqual({ options: { store: window.localStorage } });
  });
});

describe('versSession', () => {
  it('reprend le jeton d’accès, le sub et l’e-mail', async () => {
    const { versSession } = await charger();
    expect(versSession(utilisateur() as never)).toEqual({
      access_token: 'jeton-acces',
      user: { id: '11111111-2222-4333-8444-555555555555', email: 'praticien@exemple.test' },
    });
  });

  it('null si absent ou expiré', async () => {
    const { versSession } = await charger();
    expect(versSession(null)).toBeNull();
    expect(versSession(utilisateur({ expired: true }) as never)).toBeNull();
  });
});

describe('jetonKeycloak (option accessToken de supabase-js)', () => {
  it('renvoie le jeton d’accès courant', async () => {
    mgr.getUser.mockResolvedValue(utilisateur());
    const { jetonKeycloak } = await charger();
    expect(await jetonKeycloak()).toBe('jeton-acces');
    expect(mgr.signinSilent).not.toHaveBeenCalled();
  });

  it('null sans session : supabase-js retombe sur la clé anonyme', async () => {
    mgr.getUser.mockResolvedValue(null);
    const { jetonKeycloak } = await charger();
    expect(await jetonKeycloak()).toBeNull();
  });

  it('jeton expiré : un seul renouvellement pour des appels simultanés', async () => {
    mgr.getUser.mockResolvedValue(utilisateur({ expired: true }));
    mgr.signinSilent.mockResolvedValue(utilisateur({ access_token: 'jeton-neuf' }));
    const { jetonKeycloak } = await charger();
    const jetons = await Promise.all([jetonKeycloak(), jetonKeycloak(), jetonKeycloak()]);
    expect(jetons).toEqual(['jeton-neuf', 'jeton-neuf', 'jeton-neuf']);
    expect(mgr.signinSilent).toHaveBeenCalledTimes(1);
  });

  it('renouvellement refusé : null, sans lever', async () => {
    mgr.getUser.mockResolvedValue(utilisateur({ expired: true }));
    mgr.signinSilent.mockRejectedValue(new Error('invalid_grant'));
    const { jetonKeycloak } = await charger();
    expect(await jetonKeycloak()).toBeNull();
  });
});

describe('sessionKeycloak', () => {
  it('au retour de Keycloak : échange le code, efface la requête, émet SIGNED_IN', async () => {
    poserFenetre('/login', '?code=abc&state=xyz');
    mgr.getUser.mockResolvedValue(utilisateur());
    const { sessionKeycloak, ecouterKeycloak } = await charger();
    const evenements: string[] = [];
    ecouterKeycloak((e) => evenements.push(e));

    const session = await sessionKeycloak();
    await Promise.resolve();

    expect(mgr.signinRedirectCallback).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/login');
    expect(session?.user.id).toBe('11111111-2222-4333-8444-555555555555');
    expect(evenements).toEqual(['SIGNED_IN']);
  });

  it('retour refusé : pas de session, requête effacée quand même', async () => {
    poserFenetre('/login', '?error=access_denied&state=xyz');
    mgr.signinRedirectCallback.mockRejectedValue(new Error('access_denied'));
    mgr.getUser.mockResolvedValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sessionKeycloak } = await charger();
    expect(await sessionKeycloak()).toBeNull();
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  it('retour de déconnexion (/login?state=…) : état consommé, state retiré de l’adresse', async () => {
    poserFenetre('/login', '?state=xyz');
    mgr.getUser.mockResolvedValue(null);
    const { sessionKeycloak } = await charger();
    expect(await sessionKeycloak()).toBeNull();
    expect(mgr.signoutRedirectCallback).toHaveBeenCalledTimes(1);
    expect(mgr.signinRedirectCallback).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/login');
  });

  it('retour de déconnexion à l’état inconnu : state retiré quand même, sans lever', async () => {
    poserFenetre('/login', '?state=xyz');
    mgr.signoutRedirectCallback.mockRejectedValue(new Error('No matching state'));
    mgr.getUser.mockResolvedValue(null);
    const { sessionKeycloak } = await charger();
    expect(await sessionKeycloak()).toBeNull();
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  it('chargement ordinaire : pas d’échange de code', async () => {
    mgr.getUser.mockResolvedValue(utilisateur());
    const { sessionKeycloak } = await charger();
    expect((await sessionKeycloak())?.access_token).toBe('jeton-acces');
    expect(mgr.signinRedirectCallback).not.toHaveBeenCalled();
    expect(mgr.signoutRedirectCallback).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe('connexion et déconnexion', () => {
  it('connecterKeycloak redirige vers Keycloak', async () => {
    const { connecterKeycloak } = await charger();
    await connecterKeycloak();
    expect(mgr.signinRedirect).toHaveBeenCalledTimes(1);
  });

  it('deconnecterKeycloak ferme la session Keycloak', async () => {
    const { deconnecterKeycloak } = await charger();
    await deconnecterKeycloak();
    expect(mgr.signoutRedirect).toHaveBeenCalledTimes(1);
    expect(mgr.removeUser).not.toHaveBeenCalled();
  });

  it('Keycloak injoignable : les jetons sont au moins oubliés sur l’appareil', async () => {
    mgr.signoutRedirect.mockRejectedValue(new Error('réseau'));
    const { deconnecterKeycloak } = await charger();
    await deconnecterKeycloak();
    expect(mgr.removeUser).toHaveBeenCalledTimes(1);
  });

  it('session oubliée par le client OIDC : SIGNED_OUT ; désabonnement effectif', async () => {
    const { ecouterKeycloak } = await charger();
    const evenements: string[] = [];
    const seDesabonner = ecouterKeycloak((e) => evenements.push(e));
    await vi.waitFor(() => expect(mgr.events.addUserUnloaded).toHaveBeenCalled());
    const surDechargement = mgr.events.addUserUnloaded.mock.calls[0][0] as () => void;

    surDechargement();
    seDesabonner();
    surDechargement();
    expect(evenements).toEqual(['SIGNED_OUT']);
  });

  it('renouvellement en échec : l’utilisateur est oublié', async () => {
    const { ecouterKeycloak } = await charger();
    ecouterKeycloak(() => {});
    await vi.waitFor(() => expect(mgr.events.addSilentRenewError).toHaveBeenCalled());
    (mgr.events.addSilentRenewError.mock.calls[0][0] as () => void)();
    expect(mgr.removeUser).toHaveBeenCalledTimes(1);
  });
});

describe('pagesCompteKeycloak', () => {
  it('adresses tirées des variables du build', async () => {
    const { pagesCompteKeycloak } = await charger();
    expect(pagesCompteKeycloak()).toEqual({
      motDePasseOublie: 'https://auth.exemple.test/realms/horizon/login-actions/reset-credentials?client_id=horizon-front',
      compte: 'https://auth.exemple.test/realms/horizon/account',
    });
  });
});
