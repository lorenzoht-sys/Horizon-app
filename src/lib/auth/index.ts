// Point d'entrée unique de l'authentification des praticiens dans le front
// (2026-12-14, migration HDS). Tous les appels qui passaient par
// `supabase.auth.*` dans App.tsx, les pages de connexion et
// settingsPraticien.ts passent par ici. Exception voulue : `getUser()`, lu
// par `utilisateurCourant()` (src/lib/session.ts, garde-fou session.test.ts).
//
// Fournisseur `supabase` (défaut) : chaque fonction est l'appel d'origine,
// déplacé sans changement d'arguments ni de traitement du résultat.
// Fournisseur `keycloak` : voir keycloak.ts. Avec lui, `supabase.auth` est
// inutilisable (supabase-js lève une erreur dès qu'on y touche, option
// `accessToken`) : d'où ce passage obligé.
//
// Les pages en mode Keycloak n'appellent pas les fonctions « mot de passe »
// (connexion, oubli, définition) : elles redirigent vers Keycloak
// (src/pages/auth-keycloak/EcransKeycloak.tsx).
import type { AuthChangeEvent } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { FOURNISSEUR_AUTH } from './configAuth';
import { ecouterKeycloak, deconnecterKeycloak, sessionKeycloak, type SessionPraticien } from './keycloak';

/** Session courante (équivalent de `supabase.auth.getSession()`). */
export async function lireSession(): Promise<SessionPraticien | null> {
  if (FOURNISSEUR_AUTH === 'keycloak') return sessionKeycloak();
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

/**
 * Abonnement aux changements de session (équivalent de
 * `supabase.auth.onAuthStateChange`). Renvoie la fonction de désabonnement.
 * Keycloak n'émet que SIGNED_IN (retour de connexion) et SIGNED_OUT.
 */
export function ecouterSession(
  rappel: (evenement: AuthChangeEvent, session: SessionPraticien | null) => void,
): () => void {
  if (FOURNISSEUR_AUTH === 'keycloak') {
    return ecouterKeycloak((evenement) => {
      if (evenement === 'SIGNED_OUT') { rappel(evenement, null); return; }
      void sessionKeycloak().then((session) => rappel(evenement, session));
    });
  }
  const { data: { subscription } } = supabase.auth.onAuthStateChange(rappel);
  return () => subscription.unsubscribe();
}

/**
 * Déconnexion. `{ scope: 'local' }` (Supabase) : seul cet appareil. Avec
 * Keycloak, la déconnexion ne vise de toute façon que ce navigateur.
 */
export function deconnecter(options?: { scope: 'local' }): Promise<unknown> {
  if (FOURNISSEUR_AUTH === 'keycloak') return deconnecterKeycloak();
  return supabase.auth.signOut(options);
}

// ── Fonctions « mot de passe » : Supabase uniquement ─────────────────────────

export function connecterParMotDePasse(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password });
}

export function envoyerLienReinitialisation(email: string, redirectTo: string) {
  return supabase.auth.resetPasswordForEmail(email, { redirectTo });
}

export function definirMotDePasse(password: string) {
  return supabase.auth.updateUser({ password });
}
