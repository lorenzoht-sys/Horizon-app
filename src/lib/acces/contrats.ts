// Table `contrats` : payeur d'un contrat (bénéficiaire, proche ou structure), statuts de ses séances.
import { supabase } from '../supabase';
import { SELECT_PAYEUR } from '../payeurContrat';

export const lirePayeurContrat = (contratId: string) =>
  supabase.from('contrats').select(SELECT_PAYEUR).eq('id', contratId).maybeSingle();

export const majPayeurContrat = (contratId: string, miseAJour: object) =>
  supabase.from('contrats').update(miseAJour).eq('id', contratId).select(SELECT_PAYEUR);

// Progression du contrat (src/lib/progressionContrat.ts) : contrat et statut seuls, jamais de note ni de motif.
export const lireStatutsSeancesContrat = (contratId: string) =>
  supabase.from('seances').select('contrat_id, statut').eq('contrat_id', contratId);
