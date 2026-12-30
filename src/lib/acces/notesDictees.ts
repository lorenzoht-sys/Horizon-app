import { supabase } from '../supabase';
import type { NoteDictee } from '../memoSeance';

/** Derniers comptes rendus d'un bénéficiaire, réduits à leur note « prochaine séance ». `null` si la lecture échoue. */
export async function lireNotesDictees(participantId: string): Promise<NoteDictee[] | null> {
  const { data, error } = await supabase
    .from('comptes_rendus_seances')
    .select('date_seance, prochaine_seance_notes, created_at')
    .eq('participant_id', participantId)
    .order('date_seance', { ascending: false })
    .limit(10);
  if (error) { console.error('Erreur lecture des notes dictées:', error); return null; }
  return (data ?? []).map(l => ({ dateSeance: l.date_seance, prochaineSeanceNotes: l.prochaine_seance_notes, createdAt: l.created_at }));
}
