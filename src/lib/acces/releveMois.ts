// Écran « Mon mois » (facturation, lot 3) : relevé du mois, détail des séances d'un contrat, facturations
// hors Horizon (table ca_externe, migration 20261203120000) et règlements. Tout passe sous la RLS du praticien
// connecté ; la base refuse elle-même une double facturation (triggers du lot 2).
import { supabase } from '../supabase';

export const lireReleve = (mois: string) => supabase.rpc('releve_facturation_mois', { p_mois: mois });

export const lireBeneficiaires = () => supabase.from('participants').select('id, nom, prenom');

/** Séances réalisées d'un contrat sur [debut, finExclue), avec de quoi savoir si les bilans se facturent. */
export const lireSeancesRealisees = (contratId: string, debut: string, finExclue: string) =>
  supabase.from('seances').select('date, duree_minutes, type')
    .eq('contrat_id', contratId).eq('statut', 'realisee').gte('date', debut).lt('date', finExclue);

export const lireReglageBilans = (contratId: string, praticienId: string) => Promise.all([
  supabase.from('contrats').select('facturer_bilans').eq('id', contratId).maybeSingle(),
  supabase.from('praticiens').select('facturer_bilans').eq('id', praticienId).maybeSingle(),
]);

interface NouvelleFacturationExterne {
  praticien_id: string;
  participant_id: string;
  contrat_id: string;
  mois: string;
  montant: number;
  reference: string | null;
}

/** Libellé vide : la base pose celui de la nature (« Facturé hors Horizon », « Relevé de la structure »…). */
export const enregistrerHorsHorizon = (lignes: NouvelleFacturationExterne[]) =>
  supabase.from('ca_externe').insert(lignes.map(l => ({ ...l, libelle: '' }))).select('id');

export const modifierHorsHorizon = (id: string, champs: { montant?: number; reference?: string | null }) =>
  supabase.from('ca_externe').update(champs).eq('id', id).select('id');

export const annulerHorsHorizon = (id: string) => supabase.from('ca_externe').delete().eq('id', id).select('id');

export const reglerHorsHorizon = (ids: string[], date: string, moyen: string) =>
  supabase.from('ca_externe').update({ regle_le: date, moyen_reglement: moyen }).in('id', ids).select('id');

export const annulerReglementHorsHorizon = (id: string) =>
  supabase.from('ca_externe').update({ regle_le: null, moyen_reglement: null }).eq('id', id).select('id');

export const payerFactureHorizon = (factureId: string, date: string, moyen: string) =>
  supabase.rpc('marquer_facture_payee', { p_facture_id: factureId, p_date: date, p_moyen: moyen });
