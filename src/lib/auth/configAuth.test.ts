// Interrupteur du fournisseur d'authentification et adresses Keycloak.
// Le repli sur Supabase est le garde-fou de la production actuelle : toute
// valeur autre que `keycloak` exactement doit garder le chemin d'aujourd'hui.
import { describe, it, expect } from 'vitest';
import {
  FOURNISSEUR_AUTH,
  choisirFournisseur,
  estRetourConnexion,
  estRetourDeconnexion,
  lireConfigKeycloak,
  urlCompte,
  urlEmetteur,
  urlMotDePasseOublie,
  urlRetour,
} from './configAuth';

const conf = { url: 'https://auth.exemple.test', realm: 'horizon', clientId: 'horizon-front' };

describe('choisirFournisseur', () => {
  it('keycloak seulement pour la valeur exacte', () => {
    expect(choisirFournisseur('keycloak')).toBe('keycloak');
  });

  it('supabase par défaut, quelle que soit la valeur', () => {
    for (const v of [undefined, null, '', 'supabase', 'Keycloak', ' keycloak', 'keycloak ', 'oidc', 1, true]) {
      expect(choisirFournisseur(v)).toBe('supabase');
    }
  });

  it('les tests tournent sans la variable : interrupteur éteint', () => {
    expect(FOURNISSEUR_AUTH).toBe('supabase');
  });
});

describe('lireConfigKeycloak', () => {
  it('lit les trois variables et retire la barre finale de l’adresse', () => {
    expect(lireConfigKeycloak({
      VITE_KEYCLOAK_URL: ' https://auth.exemple.test/ ',
      VITE_KEYCLOAK_REALM: 'horizon',
      VITE_KEYCLOAK_CLIENT_ID: 'horizon-front',
    })).toEqual(conf);
  });

  it('refuse une configuration incomplète', () => {
    expect(() => lireConfigKeycloak({ VITE_KEYCLOAK_URL: 'https://auth.exemple.test', VITE_KEYCLOAK_REALM: 'horizon' }))
      .toThrow(/VITE_KEYCLOAK_CLIENT_ID/);
    expect(() => lireConfigKeycloak({})).toThrow();
  });
});

describe('adresses Keycloak', () => {
  it('émetteur du realm (valeur attendue de AUTH_ISSUER)', () => {
    expect(urlEmetteur(conf)).toBe('https://auth.exemple.test/realms/horizon');
  });

  it('encode le realm et le client', () => {
    const c = { ...conf, realm: 'un realm', clientId: 'a&b' };
    expect(urlEmetteur(c)).toBe('https://auth.exemple.test/realms/un%20realm');
    expect(urlMotDePasseOublie(c)).toBe('https://auth.exemple.test/realms/un%20realm/login-actions/reset-credentials?client_id=a%26b');
  });

  it('mot de passe oublié et compte', () => {
    expect(urlMotDePasseOublie(conf)).toBe('https://auth.exemple.test/realms/horizon/login-actions/reset-credentials?client_id=horizon-front');
    expect(urlCompte(conf)).toBe('https://auth.exemple.test/realms/horizon/account');
  });

  it('retour sur /login', () => {
    expect(urlRetour('https://app.exemple.test')).toBe('https://app.exemple.test/login');
    expect(urlRetour('https://app.exemple.test/')).toBe('https://app.exemple.test/login');
  });
});

describe('estRetourConnexion', () => {
  it('reconnaît le retour avec code ou erreur', () => {
    expect(estRetourConnexion('/login', '?code=abc&state=xyz&session_state=s')).toBe(true);
    expect(estRetourConnexion('/login/', '?error=access_denied&state=xyz')).toBe(true);
  });

  it('ignore les autres adresses', () => {
    expect(estRetourConnexion('/login', '')).toBe(false);
    expect(estRetourConnexion('/login', '?code=abc')).toBe(false);
    expect(estRetourConnexion('/', '?code=abc&state=xyz')).toBe(false);
    // Les liens Supabase de /reset-password ne doivent jamais être pris pour un retour Keycloak.
    expect(estRetourConnexion('/reset-password', '?error=access_denied&state=xyz')).toBe(false);
  });
});

describe('estRetourDeconnexion', () => {
  it('reconnaît /login avec le seul state', () => {
    expect(estRetourDeconnexion('/login', '?state=xyz')).toBe(true);
  });

  it('ne confond pas avec un retour de connexion ni une autre adresse', () => {
    expect(estRetourDeconnexion('/login', '?code=abc&state=xyz')).toBe(false);
    expect(estRetourDeconnexion('/login', '?error=access_denied&state=xyz')).toBe(false);
    expect(estRetourDeconnexion('/login', '')).toBe(false);
    expect(estRetourDeconnexion('/', '?state=xyz')).toBe(false);
  });
});
