// Écran « Mon mois » (facturation, lot 3) : relevé du mois, détail des séances d'un contrat, facturations
// hors Horizon (table ca_externe, migration 20261203120000) et règlements. Tout passe sous la RLS du praticien
// connecté ; la base refuse elle-même une double facturation (triggers du lot 2).
import { supabase } from '../supabase';
import { lireLigneReleve, type LigneReleve } from '../releveMois';

const lireReleve = (mois: string) => supabase.rpc('releve_facturation_mois', { p_mois: mois });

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

/** Même garde que le contrôle de la facturation : seule une séance encore planifiée change de statut. */
export const confirmerSeance = (id: string, statut: 'realisee' | 'annulee') =>
  supabase.from('seances').update({ statut }).eq('id', id).eq('statut', 'planifiee').select('id');

/** Chaque séance réalisée du mois et son état de facturation (filtré sur le praticien connecté). */
export const lireSuiviSeances = (mois: string) => supabase.rpc('suivi_facturation_seances', { p_mois: mois });

/** Rattache une séance à un contrat, seulement si elle n'en a toujours pas : le brouillon du mois se recalcule seul. */
export const rattacherSeance = (id: string, contratId: string) =>
  supabase.from('seances').update({ contrat_id: contratId }).eq('id', id).is('contrat_id', null).select('id');

/** Passe les séances réalisées `ids` d'un contrat à un autre, pour une seule facture ; les brouillons se recalculent seuls. */
export const changerContratDesSeances = (ids: string[], depuis: string, vers: string) =>
  supabase.from('seances').update({ contrat_id: vers }).in('id', ids).eq('contrat_id', depuis).eq('statut', 'realisee').select('id');

export const validerFactureHorizon = (factureId: string) => supabase.rpc('valider_facture', { p_facture_id: factureId });

/** Envoi par lien (facturation-envoi) ; `envoiId` est la clé d'idempotence, tirée à chaque clic. */
export const envoyerFactureHorizon = (factureId: string, envoiId: string) =>
  supabase.functions.invoke('facturation-envoi', { body: { facture_id: factureId, envoi_id: envoiId } });

/** Destinataire figé des factures émises `ids` : celui qui l'a reçue, même si le payeur du contrat a changé depuis. */
export const lireDestinatairesEmis = (ids: string[]) =>
  supabase.from('factures').select('id, snapshot_destinataire').in('id', ids).neq('statut', 'brouillon');

/** Rétablir un brouillon supprimé (20261205110000). */
export const restaurerBrouillon = (factureId: string) => supabase.rpc('restaurer_brouillon_facture', { p_facture_id: factureId });

/**
 * Drapeaux « modifié à la main » et « supprimé » des brouillons `ids` (20261205100000). `select('*')` et filtre côté client,
 * volontairement : sur une base pas encore migrée, nommer modifiee_le ferait une erreur 400 sur tous les écrans
 * qui comptent les brouillons (e2e du 2026-12-05 sur staging). Brouillons seulement : lignes légères.
 */
export async function lireBrouillonsModifies(ids: string[]) {
  const { data, error } = await supabase.from('factures').select('*').in('id', ids).eq('statut', 'brouillon');
  const lignes = ((data ?? []) as Record<string, unknown>[])
    .filter(r => typeof r.modifiee_le === 'string' || typeof r.ecartee_le === 'string')
    .map(r => ({
      id: String(r.id),
      modifiee_le: (r.modifiee_le as string | null) ?? null,
      seances_changees_le: (r.seances_changees_le as string | null) ?? null,
      // Brouillon supprimé (20261205110000).
      ecartee_le: (r.ecartee_le as string | null) ?? null,
    }));
  return { data: lignes, error };
}

/**
 * Relevé d'un mois, prêt à compter : lignes de la base, plus les drapeaux des brouillons modifiés ou supprimés
 * à la main (2026-12-05 : leur total fait foi ; lecture à part, le relevé SQL reste celui du lot 2). Partagé
 * le 2026-12-22 entre « Mon mois », « Mon année » et « Mes stats », pour qu'ils partent des mêmes lignes.
 */
export async function chargerReleve(mois: string): Promise<{ lignes: LigneReleve[]; error: { message: string } | null }> {
  const r = await lireReleve(mois);
  if (r.error) return { lignes: [], error: r.error };
  const lignes = ((r.data ?? []) as Record<string, unknown>[]).map(lireLigneReleve);
  const brouillons = lignes.flatMap(l => (l.facture?.statut === 'brouillon' ? [l.facture.id] : []));
  if (brouillons.length === 0) return { lignes, error: null };
  const m = await lireBrouillonsModifies(brouillons);
  if (m.error) console.warn('[chargerReleve] brouillons modifiés :', m.error.message);
  const parId = new Map((m.data ?? []).map(x => [x.id, x]));
  return {
    error: null,
    lignes: lignes.map(l => {
      const x = l.facture ? parId.get(l.facture.id) : undefined;
      return x && l.facture
        ? { ...l, facture: { ...l.facture, modifiee: x.modifiee_le !== null, aRevoir: x.seances_changees_le !== null, ecartee: x.ecartee_le !== null } }
        : l;
    }),
  };
}
