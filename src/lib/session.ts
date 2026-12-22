import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { FOURNISSEUR_AUTH } from './auth/configAuth';
import { utilisateurKeycloak } from './auth/keycloak';

/**
 * Praticien connecté, ou null (pas de session).
 *
 * ── Pourquoi ce point d'entrée unique (2026-11-10) ──────────────────────
 * 31 endroits du front appelaient `auth.getUser` directement,
 * dans 20 fichiers. Pour la migration HDS, la connexion des praticiens doit
 * quitter Supabase Auth (Keycloak ou autre) : avec cet unique point d'entrée,
 * ce changement se fait ici, pas dans 20 fichiers.
 *
 * Lecture LOCALE de la session depuis le 2026-12-22 (`getSession`, et non plus
 * `getUser`) : chaque hook ajoutait un aller-retour au serveur avant sa vraie
 * requête, 9 rien que pour ouvrir l'accueil. L'identité lue ici ne protège
 * rien : elle ne fait que choisir quoi demander. Ce sont les règles RLS, sur le
 * jeton signé, qui décident de ce que la base accepte de lire ou d'écrire.
 * `getSession` renouvelle le jeton expiré, comme avant.
 *
 * Tout nouveau code qui a besoin de l'identité du praticien passe par ici,
 * jamais par `auth.getUser`.
 *
 * Fournisseur Keycloak (2026-12-14, VITE_AUTH_FOURNISSEUR=keycloak) : l'id
 * est le `sub` du jeton, qui doit être l'UUID du praticien en base. Seuls
 * `id` et `email` sont fournis, les deux champs que lit le front.
 */
export async function utilisateurCourant(): Promise<Pick<User, 'id' | 'email'> | null> {
  if (FOURNISSEUR_AUTH === 'keycloak') return utilisateurKeycloak();
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ?? null;
}
