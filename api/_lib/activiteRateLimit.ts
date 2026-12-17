// Rate limit générique pour les actions AUTHENTIFIÉES de /api/patient/activite.
// Table patient_activite_rate_limit jusqu'au 2026-12-11, puis limites_debit,
// portée 'activite_patient' (api/_lib/limitesDebit.ts, lot Q-8C2).
//
// Distinct de consommerTentativeConnexion (api/_lib/patientAuth.ts), qui
// protège la CONNEXION par IP, avant tout jeton. Celui-ci protège les actions
// d'un jeton déjà valide : la clé est participant_id, pas l'IP — un jeton
// compromis reste limité même utilisé depuis des IP différentes, et un foyer
// partageant une IP n'est jamais bridé à tort. Une clé par `type` pour couvrir
// plusieurs actions avec une seule table.
//
// Échec ouvert (une panne du compteur laisse passer la requête) — mais JAMAIS
// silencieux : consommerLimiteDebit journalise chaque panne. Une panne
// PostgREST (ex. cache de schéma pas rafraîchi après une migration, constaté
// le 2026-09-28) désactiverait sinon le rate limit sans que rien ne le signale.

import type { SupabaseClient } from '@supabase/supabase-js';
import { consommerLimiteDebit } from './limitesDebit.js';

export interface SeuilRateLimit {
  max: number;
  fenetreMinutes: number;
}

// 10 requêtes / 10 min / participant / type d'action : large pour un usage
// légitime (signaler puis se rétracter plusieurs fois), serré contre un
// jeton compromis qui spammerait.
export const SEUIL_PAR_DEFAUT: SeuilRateLimit = { max: 10, fenetreMinutes: 10 };

/**
 * Compte une action de ce bénéficiaire pour ce type et dit si elle passe, en une seule opération en
 * base (consommer_limite_debit, audit du 2026-12-09, F204) : des requêtes simultanées ne passent plus
 * toutes. Échec OUVERT conservé (voir l'en-tête), toujours journalisé.
 */
export async function consommerActivite(
  supabase: SupabaseClient,
  participantId: string,
  type: string,
  seuil: SeuilRateLimit = SEUIL_PAR_DEFAUT,
): Promise<boolean> {
  const issue = await consommerLimiteDebit(supabase, { portee: 'activite_patient', participantId, type }, seuil);
  return issue !== 'refuse';
}
