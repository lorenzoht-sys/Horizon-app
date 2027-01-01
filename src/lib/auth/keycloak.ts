// Fournisseur Keycloak (OIDC, Authorization Code + PKCE) pour les praticiens
// (2026-12-14, migration HDS). Actif seulement avec VITE_AUTH_FOURNISSEUR=keycloak.
//
// ── Pourquoi oidc-client-ts est chargé à la demande ────────────────────────
// Interrupteur éteint (cas de la production actuelle), aucune fonction de ce
// module n'est appelée : l'import dynamique garde la bibliothèque hors du
// paquet principal, qui reste celui du chemin Supabase.
//
// ── Ce que reçoit PostgREST ─────────────────────────────────────────────────
// Le jeton d'ACCÈS Keycloak (pas le jeton d'identité), transmis à supabase-js
// par son option `accessToken` (src/lib/supabase.ts) : il part en
// `Authorization: Bearer` vers /rest/v1, /functions/v1 et /storage/v1, et est
// vérifié par PostgREST (PGRST_JWT_SECRET en JWKS) et par
// clevercloud/serveur/jetonPraticien.mjs. La configuration attendue du client
// Keycloak (audience, `sub`, `role`) est dans clevercloud/README.md.
//
// Différence assumée avec Supabase Auth : la déconnexion ferme la session
// Keycloak DE CE NAVIGATEUR ; il n'y a pas d'équivalent front à la portée
// « globale » (toutes les sessions du compte), qui passe par l'administration
// Keycloak.
import type { UserManager, UserManagerSettings, User } from 'oidc-client-ts';
import {
  type ConfigKeycloak,
  estRetourConnexion,
  estRetourDeconnexion,
  lireConfigKeycloak,
  urlCompte,
  urlEmetteur,
  urlMotDePasseOublie,
  urlRetour,
} from './configAuth';

export type EvenementKeycloak = 'SIGNED_IN' | 'SIGNED_OUT';

/** Forme minimale commune aux deux fournisseurs (une `Session` Supabase la respecte). */
export interface SessionPraticien {
  access_token: string;
  /** `factors` : applications de codes, Supabase seulement (src/lib/auth/secondFacteur.ts). */
  user: { id: string; email?: string; factors?: { status: string }[] };
}

/** Paramètres du client OIDC. Pure, testée dans keycloak.test.ts. */
export function parametresOidc(conf: ConfigKeycloak, origine: string): UserManagerSettings {
  return {
    authority: urlEmetteur(conf),
    client_id: conf.clientId,
    redirect_uri: urlRetour(origine),
    post_logout_redirect_uri: urlRetour(origine),
    response_type: 'code',
    scope: 'openid email',
    // Renouvellement par le jeton de rafraîchissement, sans iframe. Keycloak
    // émet des jetons d'accès courts (5 min par défaut) : sans renouvellement,
    // le praticien serait renvoyé à la connexion toutes les cinq minutes.
    automaticSilentRenew: true,
  };
}

/** Session commune tirée d'un utilisateur OIDC, ou null s'il est absent ou expiré. */
export function versSession(utilisateur: Pick<User, 'access_token' | 'expired' | 'profile'> | null): SessionPraticien | null {
  if (!utilisateur || utilisateur.expired !== false || !utilisateur.access_token) return null;
  const email = typeof utilisateur.profile.email === 'string' ? utilisateur.profile.email : undefined;
  return { access_token: utilisateur.access_token, user: { id: utilisateur.profile.sub, email } };
}

let gestionnaire: Promise<UserManager> | null = null;
const abonnes = new Set<(evenement: EvenementKeycloak) => void>();
const prevenir = (evenement: EvenementKeycloak) => abonnes.forEach((rappel) => rappel(evenement));

function obtenirGestionnaire(): Promise<UserManager> {
  gestionnaire ??= import('oidc-client-ts').then(({ UserManager, WebStorageStateStore }) => {
    const conf = lireConfigKeycloak(import.meta.env);
    const mgr = new UserManager({
      ...parametresOidc(conf, window.location.origin),
      // localStorage, comme la session Supabase d'aujourd'hui : un nouvel
      // onglet reste connecté, et la fermeture pour inactivité
      // (useDeconnexionInactivite) continue de s'appliquer.
      userStore: new WebStorageStateStore({ store: window.localStorage }),
    });
    mgr.events.addUserUnloaded(() => prevenir('SIGNED_OUT'));
    // Rafraîchissement refusé (session Keycloak close ou expirée) : on oublie
    // l'utilisateur, ce qui émet SIGNED_OUT et ramène à /login.
    mgr.events.addSilentRenewError(() => { void mgr.removeUser(); });
    return mgr;
  });
  return gestionnaire;
}

// Un seul renouvellement à la fois : supabase-js peut demander le jeton
// plusieurs fois en parallèle (une requête par hook au chargement d'une page).
let renouvellement: Promise<User | null> | null = null;
function renouveler(mgr: UserManager): Promise<User | null> {
  renouvellement ??= mgr.signinSilent()
    .catch(() => null)
    .finally(() => { renouvellement = null; });
  return renouvellement;
}

async function utilisateurValide(): Promise<User | null> {
  const mgr = await obtenirGestionnaire();
  const utilisateur = await mgr.getUser();
  if (!utilisateur) return null;
  if (!utilisateur.expired) return utilisateur;
  return utilisateur.refresh_token ? renouveler(mgr) : null;
}

/** Jeton d'accès courant, pour l'option `accessToken` de supabase-js. */
export async function jetonKeycloak(): Promise<string | null> {
  return versSession(await utilisateurValide())?.access_token ?? null;
}

/**
 * Session courante. Au retour de Keycloak (/login?code=…&state=…), échange
 * d'abord le code contre les jetons, puis efface code et state de l'adresse :
 * ils ne servent qu'une fois et n'ont rien à faire dans l'historique.
 */
export async function sessionKeycloak(): Promise<SessionPraticien | null> {
  const mgr = await obtenirGestionnaire();
  if (estRetourConnexion(window.location.pathname, window.location.search)) {
    try {
      await mgr.signinRedirectCallback();
      // Même événement que Supabase après une connexion par mot de passe :
      // App.tsx y recharge les brouillons et efface le cache des réglages.
      queueMicrotask(() => prevenir('SIGNED_IN'));
    } catch (err) {
      console.error('[auth] Retour Keycloak refusé :', err instanceof Error ? err.message : 'erreur inconnue');
    } finally {
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  } else if (estRetourDeconnexion(window.location.pathname, window.location.search)) {
    // Retour de déconnexion (/login?state=…) : on consomme l'état gardé par le
    // client OIDC, puis on retire `state` de l'adresse, comme pour la connexion.
    try {
      await mgr.signoutRedirectCallback();
    } catch {
      // État inconnu ou déjà consommé (onglet rechargé) : rien à faire de plus.
    } finally {
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }
  return versSession(await utilisateurValide());
}

export function ecouterKeycloak(rappel: (evenement: EvenementKeycloak) => void): () => void {
  abonnes.add(rappel);
  // Les événements du client OIDC ne sont branchés qu'à sa création.
  void obtenirGestionnaire();
  return () => { abonnes.delete(rappel); };
}

/** Envoie le praticien sur la page de connexion Keycloak. */
export async function connecterKeycloak(): Promise<void> {
  await (await obtenirGestionnaire()).signinRedirect();
}

export async function deconnecterKeycloak(): Promise<void> {
  const mgr = await obtenirGestionnaire();
  try {
    await mgr.signoutRedirect();
  } catch {
    // Keycloak injoignable : au moins oublier les jetons sur cet appareil.
    await mgr.removeUser();
  }
}

/** Praticien connecté, au format lu par `utilisateurCourant()` (id et e-mail). */
export async function utilisateurKeycloak(): Promise<SessionPraticien['user'] | null> {
  return versSession(await utilisateurValide())?.user ?? null;
}

/**
 * Pages du compte Keycloak vers lesquelles renvoient les écrans « mot de passe
 * oublié » et « définir mon mot de passe » : avec Keycloak, l'application ne
 * manipule plus aucun mot de passe.
 */
export function pagesCompteKeycloak(): { motDePasseOublie: string; compte: string } {
  const conf = lireConfigKeycloak(import.meta.env);
  return { motDePasseOublie: urlMotDePasseOublie(conf), compte: urlCompte(conf) };
}
