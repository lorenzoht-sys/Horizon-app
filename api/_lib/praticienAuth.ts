// api/_lib/praticienAuth.ts
//
// Qui appelle, et à quels dossiers a-t-il droit ? (2026-12-22)
//
// Les routes api/ utilisent la clé service_role : les règles d'accès de la base (RLS) ne les protègent pas.
// Chaque route recopiait donc la vérification du jeton, et la suppression des séances appliquait sa propre
// règle (praticien écrit sur le contrat) au lieu de celle du dossier. Deux fonctions, un seul endroit :
//   - praticienDuJeton / exigerPraticien : l'identité, toujours tirée du jeton vérifié, jamais de la requête ;
//   - aAccesAuxDossiers : le droit, décidé en base par acces_participant_pour. Le jour où un dossier se
//     partage dans une équipe, la règle change dans cette fonction SQL et nulle part ailleurs.
//
// Vit dans _lib/ : un fichier de plus dans api/ serait une fonction Vercel de plus (plafond de 12).

import type { SupabaseClient } from '@supabase/supabase-js';
import { extractBearerToken } from './patientAuth.js';

type Refus = { ok: false; status: number; error: string };
type PraticienAuthentifie = { ok: true; userId: string; email: string | null };

export async function praticienDuJeton(supabase: SupabaseClient, jeton: string): Promise<PraticienAuthentifie | Refus> {
  const { data, error } = await supabase.auth.getUser(jeton);
  if (error || !data?.user) return { ok: false, status: 401, error: 'Session invalide ou expirée' };
  return { ok: true, userId: data.user.id, email: data.user.email ?? null };
}

/** Praticien connecté d'après l'en-tête Authorization. Le refus est une valeur, jamais une exception. */
export async function exigerPraticien(
  req: { headers: Record<string, string | string[] | undefined> },
  supabase: SupabaseClient,
): Promise<PraticienAuthentifie | Refus> {
  const jeton = extractBearerToken(req);
  if (!jeton) return { ok: false, status: 401, error: 'Authentification requise' };
  return praticienDuJeton(supabase, jeton);
}

/**
 * Vrai si ce praticien a accès à TOUS ces dossiers ; `null` si la base n'a pas pu répondre (à traiter comme un
 * refus). Une liste vide ne donne accès à rien.
 */
export async function aAccesAuxDossiers(
  supabase: SupabaseClient,
  praticienId: string,
  participantIds: readonly string[],
): Promise<boolean | null> {
  const dossiers = [...new Set(participantIds)];
  if (dossiers.length === 0) return false;
  const reponses = await Promise.all(dossiers.map(id =>
    supabase.rpc('acces_participant_pour', { p_participant_id: id, p_user_id: praticienId })));
  if (reponses.some(r => r.error)) return null;
  return reponses.every(r => r.data === true);
}
