// api/_lib/activitesAutonomes.ts
//
// Exercice fait hors programme : une saisie par exercice et par jour. L'unicité est un index PARTIEL (les
// tests chronométrés, dans la même table depuis 20261224100000, peuvent être refaits dans la journée), que
// l'upsert de PostgREST ne sait pas viser. On insère donc, et si le jour existe déjà on corrige la ligne.
// L'index reste l'arbitre : deux envois simultanés ne peuvent pas créer deux lignes.

import type { SupabaseClient } from '@supabase/supabase-js';

interface ValidationExercice {
  participant_id: string;
  reference: string;
  date: string;
  fait: boolean;
  note: string | null;
}

const DEJA_SAISI = '23505';

export async function enregistrerValidationExercice(
  supabase: SupabaseClient, ligne: ValidationExercice,
): Promise<{ error: { code?: string; message: string } | null }> {
  const { error } = await supabase.from('activites_autonomes_resultats').insert({ ...ligne, type: 'exercice' });
  if (error?.code !== DEJA_SAISI) return { error };
  const { fait, note } = ligne;
  const { error: correctionErr } = await supabase.from('activites_autonomes_resultats')
    .update({ fait, note })
    .eq('participant_id', ligne.participant_id).eq('type', 'exercice')
    .eq('reference', ligne.reference).eq('date', ligne.date);
  return { error: correctionErr };
}
