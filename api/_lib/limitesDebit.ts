// Table unique des limites de débit (lot Q-8C2, 2026-12-11 ; migrations
// 20261211120000_limites_debit_creation.sql puis 20261211120100_limites_debit_retrait_anciennes.sql).
//
// Remplace patient_login_attempts, claude_rate_limit et patient_activite_rate_limit : une ligne par
// tentative, discriminée par `portee`. Chaque limiteur garde ses propres seuil, fenêtre et clé de
// comptage, dans son fichier :
//   connexion_patient  api/_lib/patientAuth.ts        (ip)
//   assistant          api/_lib/rateLimit.ts          (praticien_id)
//   activite_patient   api/_lib/activiteRateLimit.ts  (participant_id, type)
// La base impose les colonnes de chaque portée (contrainte limites_debit_colonnes_par_portee).
// Le nom de table reste écrit en clair dans chaque `.from('limites_debit')` : scripts/cartographie.mjs
// repère les tables à ce motif.

import type { SupabaseClient } from '@supabase/supabase-js';

export const PORTEES_LIMITES_DEBIT = ['connexion_patient', 'assistant', 'activite_patient'] as const;
export type PorteeLimiteDebit = (typeof PORTEES_LIMITES_DEBIT)[number];

// Les anciennes tables n'étaient jamais purgées. Un jour couvre très largement la plus longue fenêtre de
// comptage (60 min, assistant) : une ligne purgée ne compte plus pour aucune limite.
export const RETENTION_LIMITES_DEBIT_HEURES = 24;

/**
 * Supprime les tentatives de plus d'un jour, toutes portées confondues. Appelée à chaque exécution du
 * cron horaire (api/cron/rappels.ts). Un seul DELETE portant son propre filtre (portée ET date), sans
 * lecture préalable (CLAUDE.md : jamais de select suivi d'un delete). Lève en cas d'erreur, pour que la
 * tâche apparaisse en échec dans la réponse du cron.
 */
export async function purgerLimitesDebit(
  supabase: SupabaseClient,
  maintenant: Date,
): Promise<{ supprimees: number; avant: string }> {
  const avant = new Date(maintenant.getTime() - RETENTION_LIMITES_DEBIT_HEURES * 3_600_000).toISOString();
  const { count, error } = await supabase
    .from('limites_debit')
    .delete({ count: 'exact' })
    .in('portee', [...PORTEES_LIMITES_DEBIT])
    .lt('created_at', avant);
  if (error) throw new Error(`purge des limites de débit impossible : ${error.code} ${error.message}`);
  return { supprimees: count ?? 0, avant };
}
