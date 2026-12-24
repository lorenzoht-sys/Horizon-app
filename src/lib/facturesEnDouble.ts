// Deux contrats, donc deux factures le même mois pour la même personne (23/12/2026).
//
// Pierre recréait un contrat au lieu de prolonger : Horizon fait une facture par contrat et par mois. « Nouveau
// contrat » pose maintenant la question avant, mais les contrats déjà doublés restent. « Mon mois » les signale et
// propose de regrouper : les séances du mois passent sur un seul contrat, seulement si le montant ne change pas.

import { etatLigne, type LigneReleve } from './releveMois';
import type { LigneSuivi } from './suiviSeances';
import { trouverTarifApplicable } from './tarifsContrats';
import type { TarifContrat } from '../types';

export interface FacturesEnDouble { participantId: string; lignes: LigneReleve[] }

/** Personnes qui auront plusieurs factures Horizon si l'on valide le mois tel quel. */
export function facturesEnDouble(lignes: readonly LigneReleve[]): FacturesEnDouble[] {
  const parPersonne = new Map<string, LigneReleve[]>();
  for (const l of lignes) {
    if (etatLigne(l) !== 'a_valider' || l.facture?.statut !== 'brouillon') continue;
    parPersonne.set(l.participantId, [...(parPersonne.get(l.participantId) ?? []), l]);
  }
  return [...parPersonne].filter(([, l]) => l.length > 1).map(([participantId, l]) => ({ participantId, lignes: l }));
}

interface ContratRegroupable {
  id: string;
  dateDebut: string;
  /** Payeur, crédit d'impôt, bilans facturés : ce qui changerait la facture (empreinteFacturation). */
  empreinte: string;
}

/** Réglages de facturation d'une ligne brute de `contrats` ; deux contrats ne se regroupent que s'ils sont égaux. */
export const empreinteFacturation = (c: Record<string, unknown>) =>
  JSON.stringify([c.payeur_type, c.payeur_nom, c.payeur_adresse, c.payeur_email, c.payeur_structure_id, c.eligible_credit_impot, c.facturer_bilans].map(v => v || null));

export type PlanRegroupement =
  | { erreur: string }
  | { versContrat: string; depuis: { contratId: string; seanceIds: string[] }[]; nbSeances: number };

/**
 * Une seule facture pour tout le mois. Le contrat le plus ancien d'abord, sinon un autre s'il convient. Refusé dès que le
 * résultat ne serait pas exactement la somme des factures d'origine : on ne change pas un prix en douce.
 */
export function planRegroupement({ lignes, seances, contrats, tarifs }: {
  lignes: readonly LigneReleve[];
  /** Séances réalisées du mois (suivi_facturation_seances). */
  seances: readonly LigneSuivi[];
  contrats: readonly ContratRegroupable[];
  tarifs: ReadonlyMap<string, TarifContrat[]>;
}): PlanRegroupement {
  if (lignes.some(l => l.forfait)) return { erreur: 'Un des contrats est au forfait : ses factures ne se regroupent pas.' };
  if (lignes.some(l => l.facture?.modifiee)) return { erreur: 'Une des factures a été modifiée à la main : validez-les séparément.' };
  if (lignes.some(l => l.seancesAConfirmer > 0)) return { erreur: 'Des séances restent à confirmer : répondez-y d’abord, puis regroupez.' };
  if (new Set(lignes.map(l => contrats.find(c => c.id === l.contratId)?.empreinte)).size > 1) {
    return { erreur: 'Les contrats n’ont pas le même payeur ou les mêmes réglages de facturation : gardez deux factures.' };
  }
  const debut = (id: string) => contrats.find(c => c.id === id)?.dateDebut ?? '9999';
  const ids = lignes.map(l => l.contratId).sort((a, b) => debut(a).localeCompare(debut(b)));
  const facturables = seances.filter(s => s.etat === 'en_preparation' && s.contratId !== null && ids.includes(s.contratId));
  // Une séance par jour et par contrat : règle de la base (seances_no_double_contrat_idx).
  if (new Set(facturables.map(s => s.date)).size < facturables.length) return { erreur: 'Deux séances ont lieu le même jour : vérifiez dans l’agenda qu’il n’y a pas de doublon.' };

  const prix = (contratId: string, date: string) => {
    const t = trouverTarifApplicable(tarifs.get(contratId) ?? [], date);
    return t ? `${t.tarifSeance}+${t.fraisDeplacement}` : null;
  };
  const versContrat = ids.find(cible => facturables.every(s => {
    const p = prix(cible, s.date);
    return p !== null && p === prix(s.contratId!, s.date);
  }));
  if (!versContrat) return { erreur: 'Les deux contrats n’ont pas le même tarif : corrigez le tarif, ou gardez deux factures.' };
  const depuis = ids.filter(id => id !== versContrat).map(contratId => ({
    contratId, seanceIds: facturables.filter(s => s.contratId === contratId).map(s => s.seanceId),
  })).filter(d => d.seanceIds.length > 0);
  if (depuis.length === 0) return { erreur: 'Aucune séance à regrouper. Rechargez la page.' };
  return { versContrat, depuis, nbSeances: facturables.length };
}
