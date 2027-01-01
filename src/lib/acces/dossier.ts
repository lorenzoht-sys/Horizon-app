// Un dossier, par son identifiant. Pas de praticien dans la demande : c'est le droit d'accès au dossier (RLS) qui
// décide. À l'inverse, les listes disent à qui elles appartiennent (mesDonnees.ts).
import { supabase } from '../supabase';
import { avecSignalement } from '../lectureRatee';

/** Le bénéficiaire avec ses bilans et ses programmes ; `null` s'il n'existe pas ou n'est pas accessible. */
export async function lireDossier(participantId: string) {
  const resultat = await supabase
    .from('participants')
    .select('*, bilans(*), programmes(*)')
    .eq('id', participantId)
    .maybeSingle();
  // 22P02 : l'adresse ne contient pas un identifiant. Personne n'est à trouver, la lecture n'a pas échoué.
  if (resultat.error?.code === '22P02') return { data: null, error: null };
  return avecSignalement(resultat);
}

/** Nouveau code d'accès, tiré par la base (20270102100000) ; l'ancien et les sessions ouvertes cessent de marcher. */
export async function renouvelerCodeAcces(participantId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('renouveler_code_acces', { p_participant_id: participantId });
  if (error) console.error('Renouvellement du code refusé :', error.code);
  return error || typeof data !== 'string' ? null : data;
}
