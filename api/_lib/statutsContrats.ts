// api/_lib/statutsContrats.ts
//
// Statut des contrats déduit des dates (migration 20261201120000) : la base corrige le statut à chaque
// écriture, mais une date qui PASSE ne déclenche aucune écriture. La tâche horaire (api/cron/rappels.ts)
// appelle donc actualiser_statuts_contrats (service_role seul) : « à venir » commencé → « actif »,
// contrat à durée déterminée échu → « terminé ». Idempotente et bon marché (un UPDATE filtré), elle tourne
// à chaque exécution pour que le changement de jour à minuit (Paris) soit pris dans l'heure.
//
// Journal : un compte, jamais d'identifiant de bénéficiaire.

import type { SupabaseClient } from '@supabase/supabase-js';
import { resumeErreur } from './journal.js';

export async function actualiserStatutsContrats(supabase: SupabaseClient): Promise<{ statutsChanges: number }> {
  const { data, error } = await supabase.rpc('actualiser_statuts_contrats');
  if (error) {
    console.error(`[contrats] statuts des contrats : ${resumeErreur(error)}`);
    throw new Error(error.message);
  }
  const statutsChanges = Number(data ?? 0);
  console.log(`[contrats] ${JSON.stringify({ statutsContrats: { statutsChanges } })}`);
  return { statutsChanges };
}
