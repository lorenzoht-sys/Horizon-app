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

// ── Écran unique (2026-12-03) : blocages réglés sur place, factures Horizon validées et envoyées d'ici ──

/** Séances passées restées « planifiées » sur [debut, avant) : à confirmer avant de facturer. */
export const lireSeancesAConfirmer = (debut: string, avant: string) =>
  supabase.from('seances').select('id, date, heure_debut, participant_id, contrat_id, type')
    .eq('statut', 'planifiee').gte('date', debut).lt('date', avant).not('contrat_id', 'is', null)
    .order('date').order('heure_debut');

/** Même garde que le contrôle de la facturation : seule une séance encore planifiée change de statut. */
export const confirmerSeance = (id: string, statut: 'realisee' | 'annulee') =>
  supabase.from('seances').update({ statut }).eq('id', id).eq('statut', 'planifiee').select('id');

export const validerFactureHorizon = (factureId: string) => supabase.rpc('valider_facture', { p_facture_id: factureId });

/** Envoi par lien (facturation-envoi) ; `envoiId` est la clé d'idempotence, tirée à chaque clic. */
export const envoyerFactureHorizon = (factureId: string, envoiId: string) =>
  supabase.functions.invoke('facturation-envoi', { body: { facture_id: factureId, envoi_id: envoiId } });

/** Brouillons modifiés à la main parmi `ids` (20261205100000) : drapeaux affichés sur les lignes du mois. */
export const lireBrouillonsModifies = (ids: string[]) =>
  supabase.from('factures').select('id, modifiee_le, seances_changees_le').in('id', ids).eq('statut', 'brouillon').not('modifiee_le', 'is', null);
