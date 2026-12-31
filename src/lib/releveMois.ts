// Écran « Mon mois » (facturation, lot 3, 2026-12-03). Logique pure, testée dans releveMois.test.ts : lecture
// sans confiance du relevé (fonction SQL releve_facturation_mois, migration 20261203120000), état de chaque
// contrat, totaux, moyen de règlement par défaut, rapprochement d'un virement reçu et texte à coller dans
// l'autre logiciel de facturation. Les lectures et écritures sont dans src/lib/acces/releveMois.ts.
//
// Réponses de Pierre du 2026-12-03 : suivre prestations, facturations (Horizon ou ailleurs) et règlements,
// sans doublon. La base garantit qu'un contrat n'est facturé qu'une fois par mois ; cet écran ne fait que
// proposer les gestes, groupés.

import { trouverTarifApplicable } from './tarifsContrats';
import type { TarifContrat } from '../types';

// ── Lecture du relevé ─────────────────────────────────────────────────────────────────────────────

export type Reglement = 'facture' | 'releve_structure' | 'cesu_declaratif' | 'facture_externe';
export type MoyenReglement = 'virement' | 'avance_immediate' | 'cesu' | 'cheque' | 'especes' | 'carte' | 'prelevement' | 'autre';

export interface LigneReleve {
  contratId: string;
  participantId: string;
  reglement: Reglement;
  forfait: boolean;
  sap: boolean;
  nbSeances: number;
  minutes: number;
  /** NULL tant qu'une séance du mois n'a pas de tarif. */
  montantCalcule: number | null;
  seancesSansTarif: number;
  seancesAConfirmer: number;
  facture: {
    id: string; numero: string | null; statut: string; totalHt: number;
    /** Brouillon modifié à la main (20261205100000) : son total fait foi, il ne suit plus les séances. */
    modifiee?: boolean;
    /** Des séances ont changé depuis cette modification : à revoir avant de valider. */
    aRevoir?: boolean;
    /** Brouillon supprimé par le praticien (20261205110000) : pas de facture Horizon ce mois-ci. */
    ecartee?: boolean;
  } | null;
  externe: { id: string; montant: number; reference: string | null; regleLe: string | null; moyen: MoyenReglement | null } | null;
}

const REGLEMENTS = new Set<string>(['facture', 'releve_structure', 'cesu_declaratif', 'facture_externe']);
const MOYENS = new Set<string>(['virement', 'avance_immediate', 'cesu', 'cheque', 'especes', 'carte', 'prelevement', 'autre']);

const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const nombre = (v: unknown): number => Number(v) || 0;

/** Une ligne de releve_facturation_mois, lue sans confiance. */
export function lireLigneReleve(r: Record<string, unknown>): LigneReleve {
  return {
    contratId: String(r.contrat_id ?? ''),
    participantId: String(r.participant_id ?? ''),
    reglement: REGLEMENTS.has(String(r.reglement)) ? (r.reglement as Reglement) : 'facture',
    forfait: r.mode_facturation === 'forfait',
    sap: r.beneficiaire_sap === true,
    nbSeances: nombre(r.nb_seances),
    minutes: nombre(r.minutes),
    montantCalcule: r.montant_calcule === null || r.montant_calcule === undefined ? null : nombre(r.montant_calcule),
    seancesSansTarif: nombre(r.seances_sans_tarif),
    seancesAConfirmer: nombre(r.seances_a_confirmer),
    facture: texte(r.facture_id)
      ? { id: String(r.facture_id), numero: texte(r.facture_numero), statut: String(r.facture_statut ?? ''), totalHt: nombre(r.facture_total_ht) }
      : null,
    externe: texte(r.externe_id)
      ? {
          id: String(r.externe_id),
          montant: nombre(r.externe_montant),
          reference: texte(r.externe_reference),
          regleLe: texte(r.externe_regle_le),
          moyen: MOYENS.has(String(r.externe_moyen)) ? (r.externe_moyen as MoyenReglement) : null,
        }
      : null,
  };
}

// ── État d'un contrat pour le mois ────────────────────────────────────────────────────────────────

export type Etat = 'bloque' | 'a_confirmer' | 'a_valider' | 'a_facturer' | 'facture' | 'regle' | 'supprime';

const FACTURE_EMISE = new Set(['validee', 'envoyee', 'en_retard', 'payee']);

/**
 * Où en est ce contrat ce mois-ci. Une facturation enregistrée (Horizon ou ailleurs) prime : elle est faite.
 * Sinon : bloqué sans tarif, à confirmer s'il n'y a que des séances passées non confirmées, à valider dans
 * Horizon pour un contrat « Facture », à facturer ailleurs pour les autres.
 */
export function etatLigne(l: LigneReleve): Etat {
  if (l.externe) return l.externe.regleLe ? 'regle' : 'facture';
  if (l.facture && FACTURE_EMISE.has(l.facture.statut)) return l.facture.statut === 'payee' ? 'regle' : 'facture';
  // Brouillon supprimé (2026-12-05) : rien à facturer dans Horizon ce mois-ci, rien à proposer.
  if (l.facture?.statut === 'brouillon' && l.facture.ecartee) return 'supprime';
  if (l.montantCalcule === null) return 'bloque';
  if (l.nbSeances === 0 && !l.forfait) return 'a_confirmer';
  return l.reglement === 'facture' ? 'a_valider' : 'a_facturer';
}

/** Montant qui fait foi : celui enregistré s'il y en a un, sinon le montant calculé. */
export function montantLigne(l: LigneReleve): number {
  if (l.externe) return l.externe.montant;
  if (l.facture && FACTURE_EMISE.has(l.facture.statut)) return l.facture.totalHt;
  // Brouillon modifié à la main (2026-12-05) : c'est lui qui sera validé, pas le calcul depuis les séances.
  if (l.facture?.statut === 'brouillon' && l.facture.modifiee) return l.facture.totalHt;
  return l.montantCalcule ?? 0;
}

export const LIBELLES_ETAT: Record<Etat, string> = {
  bloque: 'Tarif manquant',
  a_confirmer: 'Séances à confirmer',
  a_valider: 'À valider dans Horizon',
  a_facturer: 'À facturer',
  facture: 'Facturé · en attente',
  regle: 'Réglé',
  supprime: 'Facture supprimée',
};

export const LIBELLES_REGLEMENT: Record<Reglement, string> = {
  facture: 'Facture Horizon',
  facture_externe: 'Autre logiciel',
  releve_structure: 'Relevé de la structure',
  cesu_declaratif: 'CESU déclaratif',
};

// ── Totaux ────────────────────────────────────────────────────────────────────────────────────────

interface Totaux {
  /** Valeur des prestations réalisées du mois (montants calculés connus ; brouillon modifié : son total). */
  realise: number;
  /** Part SAP du réalisé. */
  realiseSap: number;
  /** Part CESU déclaratif du réalisé : elle n'entre pas dans le chiffre d'affaires. */
  realiseCesu: number;
  /** Facturé (Horizon ou ailleurs), hors CESU déclaratif. */
  facture: number;
  encaisse: number;
  enAttente: number;
  /** CESU déclaratif : un salaire, suivi à part du chiffre d'affaires. */
  cesu: number;
  nbSeances: number;
}

const centimes = (euros: number) => Math.round(euros * 100);
const euros = (c: number) => c / 100;

export function totaux(lignes: LigneReleve[]): Totaux {
  const t = { realise: 0, realiseSap: 0, realiseCesu: 0, facture: 0, encaisse: 0, enAttente: 0, cesu: 0, nbSeances: 0 };
  for (const l of lignes) {
    // Un brouillon modifié à la main fait foi pour le réalisé aussi (retour de Pierre du 2026-12-05 : 54 € passés
    // à 35 €, le total du mois restait à 789 €). Sinon, la valeur calculée depuis les séances.
    const calcule = centimes(l.facture?.statut === 'brouillon' && l.facture.modifiee ? l.facture.totalHt : (l.montantCalcule ?? 0));
    const montant = centimes(montantLigne(l));
    const etat = etatLigne(l);
    t.realise += calcule;
    if (l.sap) t.realiseSap += calcule;
    if (l.reglement === 'cesu_declaratif') t.realiseCesu += calcule;
    t.nbSeances += l.nbSeances;
    if (etat !== 'facture' && etat !== 'regle') continue;
    if (l.reglement === 'cesu_declaratif') { t.cesu += montant; continue; }
    t.facture += montant;
    if (etat === 'regle') t.encaisse += montant; else t.enAttente += montant;
  }
  return {
    realise: euros(t.realise), realiseSap: euros(t.realiseSap), realiseCesu: euros(t.realiseCesu), facture: euros(t.facture), encaisse: euros(t.encaisse),
    enAttente: euros(t.enAttente), cesu: euros(t.cesu), nbSeances: t.nbSeances,
  };
}

/**
 * Chiffre d'affaires en préparation : séances faites, pas encore facturées, ni dans Horizon ni ailleurs. Seule
 * définition depuis le 2026-12-22. « Mes stats » ne regardait que les brouillons (il manquait les contrats
 * facturés dans un autre logiciel) et « Mon année » n'en comptait rien dans sa prévision.
 * Avec chiffre_affaires_mensuel (le facturé), elle ne compte rien deux fois : une ligne facturée n'est plus ici.
 */
export function enPreparation(lignes: LigneReleve[]): number {
  return euros(lignes.reduce((t, l) => {
    const aFacturer = l.reglement !== 'cesu_declaratif' && ['a_valider', 'a_facturer'].includes(etatLigne(l));
    return aFacturer ? t + centimes(montantLigne(l)) : t;
  }, 0));
}

// ── Règlement ─────────────────────────────────────────────────────────────────────────────────────

export const LIBELLES_MOYEN: Record<MoyenReglement, string> = {
  avance_immediate: 'Avance immédiate (Urssaf)',
  virement: 'Virement',
  cesu: 'CESU',
  cheque: 'Chèque',
  especes: 'Espèces',
  carte: 'Carte',
  prelevement: 'Prélèvement',
  autre: 'Autre',
};

/** Moyen le plus probable d'après le contrat : CESU, virement d'une structure, avance immédiate en SAP. */
export function moyenParDefaut(l: Pick<LigneReleve, 'reglement' | 'sap'>): MoyenReglement {
  if (l.reglement === 'cesu_declaratif') return 'cesu';
  if (l.reglement === 'releve_structure') return 'virement';
  return l.sap ? 'avance_immediate' : 'virement';
}

/** Moyen accepté par marquer_facture_payee pour une facture Horizon (sa liste est plus courte). */
export function moyenFactureHorizon(m: MoyenReglement): 'virement' | 'cheque' | 'especes' | 'carte' | 'prelevement' | 'autre' {
  if (m === 'avance_immediate') return 'virement';
  if (m === 'cesu') return 'autre';
  return m;
}

/**
 * Rapprochement d'un virement reçu : parmi les lignes en attente, une combinaison dont la somme est
 * EXACTEMENT le montant reçu (au centime). Somme de sous-ensemble par programmation dynamique sur les sommes
 * atteignables ; l'ordre des candidats départage (le premier trouvé gagne). null si aucune combinaison.
 */
export function rapprocher(montantRecu: number, candidats: { id: string; montant: number }[]): string[] | null {
  const cible = centimes(montantRecu);
  if (cible <= 0) return null;
  // somme atteinte -> [indice du dernier candidat ajouté, somme précédente]
  const atteintes = new Map<number, [number, number]>([[0, [-1, -1]]]);
  candidats.forEach((c, i) => {
    const v = centimes(c.montant);
    if (v <= 0) return;
    for (const s of [...atteintes.keys()]) {
      const n = s + v;
      if (n <= cible && !atteintes.has(n)) atteintes.set(n, [i, s]);
    }
  });
  if (!atteintes.has(cible)) return null;
  const ids: string[] = [];
  for (let s = cible; s !== 0;) {
    const [i, precedente] = atteintes.get(s)!;
    ids.push(candidats[i].id);
    s = precedente;
  }
  return ids.reverse();
}

// ── Texte à coller dans l'autre logiciel ──────────────────────────────────────────────────────────

export interface SeanceDuMois {
  date: string;
  dureeMinutes: number | null;
  type: 'seance' | 'bilan' | 'bilan_initial';
}

const formatMontant = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const montantTexte = (v: number) => `${formatMontant.format(v)} €`;

/** « 45 min », « 1 h », « 1 h 30 » : même écriture que les lignes des factures Horizon. */
export function dureeTexte(minutes: number | null): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « 5 novembre », « 1er décembre ». */
function jourTexte(date: string): string {
  const [, m, j] = date.split('-').map(Number);
  return `${j}${j === 1 ? 'er' : ''} ${MOIS[m - 1] ?? ''}`;
}

/**
 * Intitulé et lignes de la facture du mois, à coller dans l'autre logiciel : une ligne par séance (date,
 * durée, prix), les frais de déplacement regroupés, le total HT. Mêmes règles que generer_brouillon_facture
 * (tarif valable à la date de chaque séance). `total` permet à l'écran de vérifier l'égalité avec le relevé.
 */
export function texteFactureExterne(periode: string, seances: SeanceDuMois[], tarifs: TarifContrat[]): { texte: string; total: number; sansTarif: number } {
  const [annee, mois] = periode.split('-').map(Number);
  const triees = [...seances].sort((a, b) => a.date.localeCompare(b.date));
  const lignes: string[] = [];
  const frais = new Map<number, number>();
  let total = 0;
  let sansTarif = 0;
  for (const s of triees) {
    const t = trouverTarifApplicable(tarifs, s.date);
    if (!t) { sansTarif++; continue; }
    const quoi = s.type === 'seance' ? 'Séance APA' : s.type === 'bilan' ? 'Bilan APA' : 'Bilan initial APA';
    const duree = dureeTexte(s.dureeMinutes);
    lignes.push(`${quoi} du ${jourTexte(s.date)}${duree ? ` (${duree})` : ''} : 1 × ${montantTexte(t.tarifSeance)}`);
    total += centimes(t.tarifSeance);
    if (t.fraisDeplacement > 0) frais.set(t.fraisDeplacement, (frais.get(t.fraisDeplacement) ?? 0) + 1);
  }
  for (const [montant, n] of [...frais].sort((a, b) => a[0] - b[0])) {
    lignes.push(`Frais de déplacement : ${n} × ${montantTexte(montant)}`);
    total += n * centimes(montant);
  }
  const nb = triees.length - sansTarif;
  const titre = `Accompagnement en activité physique adaptée — ${MOIS[mois - 1] ?? ''} ${annee} : ${nb} séance${nb > 1 ? 's' : ''}`;
  return { texte: [titre, ...lignes, `Total HT : ${montantTexte(euros(total))}`].join('\n'), total: euros(total), sansTarif };
}

// ── Mois affiché à l'ouverture ────────────────────────────────────────────────────────────────────

/**
 * Le mois qu'on facture : jusqu'au 15, le mois écoulé (on facture en début de mois les séances du mois
 * précédent) ; ensuite, le mois en cours. `aujourdhui` en date civile de Paris (AAAA-MM-JJ).
 */
export function moisAFacturer(aujourdhui: string): string {
  const [a, m, j] = aujourdhui.split('-').map(Number);
  if (j > 15) return `${a}-${String(m).padStart(2, '0')}-01`;
  return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`;
}

// ── Écran unique « Facturation » (2026-12-03) : un geste principal par ligne, résumé du mois ─────────

export type Action = 'valider' | 'marquer_facture' | 'envoyer' | 'regler';

export const LIBELLES_ACTION: Record<Action, string> = {
  valider: 'Vérifier et valider',
  marquer_facture: 'Marquer facturé',
  envoyer: 'Envoyer par e-mail',
  regler: 'Marquer réglé',
};

/**
 * Le geste suivant du parcours pour cette ligne, ou null s'il n'y a rien à faire (réglé, bloqué, ou mois
 * pas encore terminé pour facturer). Une facture émise (Horizon ou ailleurs) attend son règlement.
 *
 * Retour de Pierre du 2026-12-05 : l'envoi par e-mail n'est plus le geste principal d'une facture Horizon
 * validée. Beaucoup de bénéficiaires reçoivent déjà leur facture par l'Urssaf (avance immédiate) : un e-mail
 * d'Horizon ferait doublon. « Envoyer par e-mail » reste possible, en option, dans le détail de la ligne.
 *
 * Une structure fait exception (31/12/2026) : elle ne reçoit rien par l'Urssaf. Sans envoi, elle ne sait pas qu'elle doit
 * payer ; sa facture validée se propose donc d'abord à l'envoi, puis au règlement.
 */
export function actionPrincipale(l: LigneReleve, etat: Etat, moisTermine: boolean, payeParStructure = false): Action | null {
  if (etat === 'a_valider') return moisTermine ? 'valider' : null;
  if (etat === 'a_facturer') return moisTermine ? 'marquer_facture' : null;
  if (etat !== 'facture') return null;
  return payeParStructure && !l.externe && l.facture?.statut === 'validee' ? 'envoyer' : 'regler';
}

/** Une facture Horizon émise, pas encore réglée : elle peut être envoyée (ou renvoyée) par e-mail, en option. */
export function envoiPossible(l: LigneReleve): boolean {
  return !l.externe && !!l.facture && ['validee', 'envoyee', 'en_retard'].includes(l.facture.statut);
}

/** Ce que « Tout facturer » ferait : brouillons Horizon à valider et lignes à marquer facturées ailleurs. */
export function aFacturerDuMois(lignes: LigneReleve[]): { aValider: LigneReleve[]; aMarquer: LigneReleve[]; total: number } {
  // Un brouillon modifié à la main dont les séances ont changé depuis attend une relecture : pas de
  // validation groupée à l'aveugle (2026-12-05), il se valide depuis son aperçu.
  const aValider = lignes.filter(l => etatLigne(l) === 'a_valider' && l.facture && !l.facture.aRevoir);
  const aMarquer = lignes.filter(l => etatLigne(l) === 'a_facturer');
  const total = [...aValider, ...aMarquer].reduce((s, l) => s + centimes(montantLigne(l)), 0);
  return { aValider, aMarquer, total: euros(total) };
}

/** Un mois se facture une fois terminé : à partir du 1er du mois suivant. */
export function moisTermine(mois: string, moisCourant: string): boolean {
  return mois < moisCourant;
}
