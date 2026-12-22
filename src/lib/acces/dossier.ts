// Un dossier, par son identifiant. Pas de praticien dans la demande : c'est le droit d'accès au dossier (RLS) qui
// décide. À l'inverse, les listes disent à qui elles appartiennent (mesDonnees.ts).
import { supabase } from '../supabase';

/** Le bénéficiaire avec ses bilans et ses programmes ; `null` s'il n'existe pas ou n'est pas accessible. */
export const lireDossier = (participantId: string) => supabase
  .from('participants')
  .select('*, bilans(*), programmes(*)')
  .eq('id', participantId)
  .maybeSingle();
