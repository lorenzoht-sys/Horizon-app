// Rate limit générique pour les actions AUTHENTIFIÉES de /api/patient/activite.
// Table patient_activite_rate_limit jusqu'au 2026-12-11, puis limites_debit,
// portée 'activite_patient' (api/_lib/limitesDebit.ts, lot Q-8C2).
//
// Distinct de checkRateLimit/recordLoginAttempt (api/_lib/patientAuth.ts),
// qui protègent la CONNEXION par IP, avant tout jeton. Celui-ci protège les
// actions d'un jeton déjà valide : la clé est participant_id, pas l'IP — un
// jeton compromis reste limité même utilisé depuis des IP différentes, et un
// foyer partageant une IP n'est jamais bridé à tort. Même forme que
// checkRateLimit/recordLoginAttempt (compter puis comparer), généralisée par
// `type` pour couvrir plusieurs actions avec une seule table.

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

// Échec ouvert (n'importe quelle panne côté table laisse passer la requête,
// comme checkRateLimit/patientAuth.ts) — mais JAMAIS silencieux : une panne
// PostgREST (ex. cache de schéma pas rafraîchi après la migration, constaté
// le 2026-09-28 — voir supabase/migrations/20260928_patient_activite_rate_limit.sql)
// désactiverait sinon le rate limit sans que rien ne le signale.
export async function checkActiviteRateLimit(
  supabase: SupabaseClient,
  participantId: string,
  type: string,
  seuil: SeuilRateLimit = SEUIL_PAR_DEFAUT,
): Promise<boolean> {
  const since = new Date(Date.now() - seuil.fenetreMinutes * 60_000).toISOString();
  const { count, error } = await supabase
    .from('limites_debit')
    .select('id', { count: 'exact', head: true })
    .eq('portee', 'activite_patient')
    .eq('participant_id', participantId)
    .eq('type', type)
    .gte('created_at', since);
  if (error) console.error('[activiteRateLimit] lecture impossible, échec ouvert :', error.code, error.message);
  return (count ?? 0) < seuil.max;
}

export async function recordActiviteAttempt(
  supabase: SupabaseClient,
  participantId: string,
  type: string,
): Promise<void> {
  const { error } = await supabase.from('limites_debit').insert({ portee: 'activite_patient', participant_id: participantId, type });
  if (error) console.error('[activiteRateLimit] écriture impossible :', error.code, error.message);
}

/**
 * Compte une action de ce bénéficiaire pour ce type et dit si elle passe, en une seule opération en
 * base (consommer_limite_debit, audit du 2026-12-09, F204) : des requêtes simultanées ne passent plus
 * toutes. Échec OUVERT conservé (voir l'en-tête), toujours journalisé. Fonction absente (migration
 * 20261220110000 pas encore appliquée) : repli sur l'ancien comptage, à retirer ensuite.
 */
export async function consommerActivite(
  supabase: SupabaseClient,
  participantId: string,
  type: string,
  seuil: SeuilRateLimit = SEUIL_PAR_DEFAUT,
): Promise<boolean> {
  const issue = await consommerLimiteDebit(supabase, { portee: 'activite_patient', participantId, type }, seuil);
  if (issue === 'accepte') return true;
  if (issue === 'refuse') return false;
  if (issue === 'erreur') return true;
  console.error('[activiteRateLimit] consommer_limite_debit absente : ancien comptage (migration 20261220110000 à appliquer)');
  if (!(await checkActiviteRateLimit(supabase, participantId, type, seuil))) return false;
  await recordActiviteAttempt(supabase, participantId, type);
  return true;
}
