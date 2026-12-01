// Table `contrats` : payeur d'un contrat (bénéficiaire ou proche).
import { supabase } from '../supabase';
import { SELECT_PAYEUR } from '../payeurContrat';

export const lirePayeurContrat = (contratId: string) =>
  supabase.from('contrats').select(SELECT_PAYEUR).eq('id', contratId).maybeSingle();

export const majPayeurContrat = (contratId: string, miseAJour: object) =>
  supabase.from('contrats').update(miseAJour).eq('id', contratId).select(SELECT_PAYEUR);

// Règlement qui s'applique vraiment (hérité ou non) : la règle vit en base (20261201130000), sous la RLS.
export const lireReglementEffectif = (contratId: string) =>
  Promise.all([
    supabase.rpc('reglement_contrat_effectif', { p_contrat_id: contratId }),
    supabase.rpc('moyen_paiement_effectif', { p_contrat_id: contratId }),
  ]);
