// Choix du fournisseur d'authentification des praticiens (2026-12-14,
// migration HDS vers Clever Cloud, point 1 de « Ce qui reste à faire » dans
// clevercloud/README.md).
//
// ── Pourquoi un interrupteur de BUILD, éteint par défaut ────────────────────
// La production reste sur Supabase Auth tant que la bascule n'est pas décidée.
// L'interrupteur est lu au build (variable VITE_) : un déploiement Vercel sans
// la variable garde exactement le chemin Supabase. Seule la valeur exacte
// `keycloak` l'allume ; une faute de frappe, une valeur vide ou absente
// retombent sur `supabase`, jamais sur un état intermédiaire.
//
// Fonctions pures, testées dans configAuth.test.ts.

type NomFournisseurAuth = 'supabase' | 'keycloak';

export function choisirFournisseur(valeur: unknown): NomFournisseurAuth {
  return valeur === 'keycloak' ? 'keycloak' : 'supabase';
}

export const FOURNISSEUR_AUTH: NomFournisseurAuth = choisirFournisseur(
  import.meta.env.VITE_AUTH_FOURNISSEUR,
);

export interface ConfigKeycloak {
  /** Adresse du serveur Keycloak, sans `/realms/…` (ex. https://auth.exemple.fr). */
  url: string;
  realm: string;
  clientId: string;
}

/**
 * Lit les trois variables Keycloak. Lève une erreur explicite s'il en manque
 * une : même parti pris que src/lib/supabase.ts, mieux vaut s'arrêter au
 * chargement que d'envoyer le praticien vers une adresse incomplète.
 */
export function lireConfigKeycloak(env: Record<string, unknown>): ConfigKeycloak {
  const lire = (cle: string) => (typeof env[cle] === 'string' ? (env[cle] as string).trim() : '');
  const url = lire('VITE_KEYCLOAK_URL').replace(/\/+$/, '');
  const realm = lire('VITE_KEYCLOAK_REALM');
  const clientId = lire('VITE_KEYCLOAK_CLIENT_ID');
  if (!url || !realm || !clientId) {
    throw new Error(
      'VITE_AUTH_FOURNISSEUR=keycloak exige VITE_KEYCLOAK_URL, VITE_KEYCLOAK_REALM et VITE_KEYCLOAK_CLIENT_ID (voir clevercloud/README.md).',
    );
  }
  return { url, realm, clientId };
}

/** Émetteur OIDC du realm : c'est aussi la valeur attendue de AUTH_ISSUER côté serveur. */
export function urlEmetteur(conf: ConfigKeycloak): string {
  return `${conf.url}/realms/${encodeURIComponent(conf.realm)}`;
}

/**
 * Page « mot de passe oublié » de Keycloak. Exige l'option « Forgot password »
 * du realm ; Keycloak envoie lui-même l'e-mail de réinitialisation.
 */
export function urlMotDePasseOublie(conf: ConfigKeycloak): string {
  return `${urlEmetteur(conf)}/login-actions/reset-credentials?client_id=${encodeURIComponent(conf.clientId)}`;
}

/** Console du compte Keycloak : c'est là que le praticien change son mot de passe. */
export function urlCompte(conf: ConfigKeycloak): string {
  return `${urlEmetteur(conf)}/account`;
}

/**
 * Adresse de retour après connexion et après déconnexion : /login.
 *
 * ── Pourquoi /login et pas une route dédiée ─────────────────────────────
 * Le retour est traité avant le premier rendu (App.tsx attend la session
 * pendant l'écran « Chargement… »). Une fois la session ouverte, la route
 * /login renvoie d'elle-même vers l'accueil : aucune route à ajouter. C'est
 * cette adresse qu'il faut déclarer dans « Valid redirect URIs » et « Valid
 * post logout redirect URIs » du client Keycloak.
 */
export function urlRetour(origine: string): string {
  return `${origine.replace(/\/+$/, '')}/login`;
}

/**
 * Vrai si l'adresse courante est un retour de Keycloak après connexion
 * (code d'autorisation ou erreur, toujours accompagnés de `state`).
 */
export function estRetourConnexion(chemin: string, requete: string): boolean {
  if (chemin.replace(/\/+$/, '') !== '/login') return false;
  const p = new URLSearchParams(requete.replace(/^\?/, ''));
  return p.has('state') && (p.has('code') || p.has('error'));
}

/**
 * Vrai si l'adresse courante est un retour de Keycloak après DÉCONNEXION :
 * Keycloak renvoie sur /login avec le seul `state` (ni `code`, ni `error`).
 */
export function estRetourDeconnexion(chemin: string, requete: string): boolean {
  if (chemin.replace(/\/+$/, '') !== '/login') return false;
  const p = new URLSearchParams(requete.replace(/^\?/, ''));
  return p.has('state') && !p.has('code') && !p.has('error');
}
