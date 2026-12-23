// Suivi de la facturation des séances (plan facturation PR 6) : lecture et présentation du résultat de
// suivi_facturation_seances(mois) (migration 20261024100000). Logique pure, testée à côté.
//
// Cinq états : facturée, créditée (séance d'une facture émise, créditée par un avoir partiel : elle reste
// rattachée à sa facture et n'est pas refacturée, PR 9), en préparation (brouillon du mois), à facturer
// (anomalie à corriger, avec son motif) et non facturable (voulu : SAP, forfait, bilans non facturés). Les
// règles vivent en base ; ce fichier ne fait que les nommer et les regrouper.

import type { Contrat } from '../types';
import { contratSuggere } from './contratSeance';

type EtatSeance = 'facturee' | 'creditee' | 'en_preparation' | 'a_facturer' | 'non_facturable';

type MotifSeance =
  | 'beneficiaire_sap' | 'forfait' | 'bilan_initial' | 'bilan_non_facture' | 'reglement_sans_facture'
  | 'sans_contrat' | 'contrat_a_venir' | 'hors_periode_contrat' | 'sans_tarif' | 'mois_deja_facture' | 'en_attente';

export interface LigneSuivi {
  seanceId: string;
  date: string;
  heure: string;
  type: string;
  participantId: string | null;
  contratId: string | null;
  etat: EtatSeance;
  motif: MotifSeance | null;
  factureId: string | null;
  numero: string | null;
  /** Séance datée avant le début de son contrat : facturée quand même si le contrat couvre le mois, signalée. */
  avantDebutContrat: boolean;
  /** Avoir émis qui crédite la séance (état « créditée »). */
  avoirId: string | null;
  numeroAvoir: string | null;
}

const ETATS: EtatSeance[] = ['a_facturer', 'en_preparation', 'facturee', 'creditee', 'non_facturable'];

/** Phrase affichée pour chaque motif, avec l'action quand il y en a une. */
export const LIBELLES_MOTIF: Record<MotifSeance, string> = {
  // Plus renvoyé depuis 20261201100000 (les SAP sont facturés) ; gardé pour les lectures anciennes.
  beneficiaire_sap: 'Bénéficiaire SAP : pas de facture automatique',
  forfait: 'Contrat au forfait : facturé au mois',
  reglement_sans_facture: 'Pas de facture Horizon (relevé de la structure, CESU déclaratif ou facturé avec un autre logiciel)',
  bilan_initial: 'Bilan initial sans contrat : non facturé',
  bilan_non_facture: 'Bilan non facturé : cochez « Facturer les bilans » dans le profil de facturation',
  sans_contrat: 'Sans contrat : elle ne sera pas facturée',
  contrat_a_venir: 'Contrat « à venir » : pas encore facturable',
  hors_periode_contrat: 'Le contrat ne couvre pas ce mois',
  sans_tarif: 'Impossible de préparer la facture : aucun tarif renseigné dans le contrat à cette date',
  mois_deja_facture: 'Réalisée après la validation de la facture du mois : ajoutez-la à la main sur la prochaine',
  en_attente: 'En attente : reprise au prochain calcul',
};

const texte = (v: unknown): string | null => (v == null || v === '' ? null : String(v));

export function lireLigneSuivi(row: Record<string, unknown>): LigneSuivi {
  const etat = ETATS.includes(row.etat as EtatSeance) ? (row.etat as EtatSeance) : 'a_facturer';
  const motif = texte(row.motif);
  return {
    seanceId: String(row.seance_id),
    date: String(row.date),
    heure: String(row.heure_debut ?? '').slice(0, 5),
    type: String(row.type ?? 'seance'),
    participantId: texte(row.participant_id),
    contratId: texte(row.contrat_id),
    etat,
    motif: motif && motif in LIBELLES_MOTIF ? (motif as MotifSeance) : null,
    factureId: texte(row.facture_id),
    numero: texte(row.numero),
    avantDebutContrat: row.avant_debut_contrat === true,
    avoirId: texte(row.avoir_id),
    numeroAvoir: texte(row.numero_avoir),
  };
}

/** Séance réalisée que rien ne facturera si l'on n'agit pas. */
export interface SeanceHorsFacture {
  seanceId: string;
  date: string;
  heure: string;
  participantId: string;
  motif: MotifSeance;
  /** Contrat auquel la rattacher en un clic, s'il y en a un qui convient. */
  contrat: Contrat | null;
  /** Ce contrat a déjà une séance réalisée ce jour-là : la base n'en accepte qu'une par jour, sans doute un doublon. */
  dejaCeJour: boolean;
}

/**
 * Réalisées, mais dans aucune facture. « Mon mois » part des contrats : une séance sans contrat n'y apparaissait pas et
 * n'était visible que dans « Contrôle du mois », un écran à part (23/12/2026). `sans_tarif` a déjà sa ligne par contrat ;
 * `en_attente` se règle au calcul suivant, ou vient d'une facture que le praticien a supprimée exprès.
 */
export function seancesHorsFacture(lignes: readonly LigneSuivi[], contrats: Contrat[]): SeanceHorsFacture[] {
  return lignes
    .filter(l => l.etat === 'a_facturer' && l.participantId && l.motif && l.motif !== 'sans_tarif' && l.motif !== 'en_attente')
    .map(l => {
      const contrat = l.motif === 'sans_contrat' ? contratSuggere(contrats, l.participantId!, l.date) ?? null : null;
      return {
        seanceId: l.seanceId, date: l.date, heure: l.heure, participantId: l.participantId!, motif: l.motif!, contrat,
        dejaCeJour: contrat !== null && lignes.some(x => x.contratId === contrat.id && x.date === l.date),
      };
    })
    .sort((a, b) => `${a.date}${a.heure}`.localeCompare(`${b.date}${b.heure}`));
}
