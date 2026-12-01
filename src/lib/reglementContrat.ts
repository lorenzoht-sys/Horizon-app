// Règlement d'un contrat : comment il est payé, et par quel moyen (migration 20261201130000).
//
// Trois réponses possibles, valables pour tous les enseignants APA (décision de Lorenzo du 2026-12-01,
// à partir des cas de Pierre) :
//   facture          une facture au payeur du contrat (bénéficiaire ou proche) ;
//   releve_structure une structure paie sur relevé ou pointage : pas de facture ;
//   cesu_declaratif  le bénéficiaire emploie l'enseignant en CESU : c'est un salaire, pas de facture.
// Chaque contrat peut laisser la valeur « par défaut » : celle de la structure du bénéficiaire, sinon
// celle du profil de facturation. La règle d'héritage vit en base, une seule fois
// (reglement_contrat_effectif) : l'écran la demande au lieu de la recalculer.
//
// Le moyen de paiement ne concerne qu'une facture : paiement direct, avance immédiate Urssaf (SAP) ou
// CESU préfinancé (titres). Il n'a aucun effet sur le calcul de la facture.

export type Reglement = 'facture' | 'releve_structure' | 'cesu_declaratif';
export type MoyenPaiement = 'direct' | 'avance_immediate' | 'cesu_prefinance';

export const REGLEMENTS: readonly { valeur: Reglement; titre: string; detail: string }[] = [
  { valeur: 'facture', titre: 'Facture', detail: 'Une facture chaque mois au payeur du contrat.' },
  { valeur: 'releve_structure', titre: 'Payé par la structure sur relevé', detail: 'La structure paie d\'après son relevé ou son pointage : pas de facture.' },
  { valeur: 'cesu_declaratif', titre: 'CESU déclaratif', detail: 'Le bénéficiaire vous emploie et vous déclare en CESU : pas de facture.' },
];

export const MOYENS_PAIEMENT: readonly { valeur: MoyenPaiement; titre: string }[] = [
  { valeur: 'direct', titre: 'Paiement direct (virement, chèque, espèces)' },
  { valeur: 'avance_immediate', titre: 'Avance immédiate de crédit d\'impôt (Urssaf, SAP)' },
  { valeur: 'cesu_prefinance', titre: 'CESU préfinancé (titres)' },
];

const REGLEMENTS_VALIDES = new Set<string>(REGLEMENTS.map(r => r.valeur));
const MOYENS_VALIDES = new Set<string>(MOYENS_PAIEMENT.map(m => m.valeur));

/** Valeur lue en base sans confiance ; null = « par défaut » (héritée). */
export function lireReglement(v: unknown): Reglement | null {
  return typeof v === 'string' && REGLEMENTS_VALIDES.has(v) ? (v as Reglement) : null;
}

export function lireMoyenPaiement(v: unknown): MoyenPaiement | null {
  return typeof v === 'string' && MOYENS_VALIDES.has(v) ? (v as MoyenPaiement) : null;
}

export function titreReglement(r: Reglement): string {
  return REGLEMENTS.find(x => x.valeur === r)?.titre ?? r;
}

export function titreMoyenPaiement(m: MoyenPaiement): string {
  return MOYENS_PAIEMENT.find(x => x.valeur === m)?.titre ?? m;
}

/** Un règlement sans facture : aucun brouillon, aucun payeur à renseigner. */
export function sansFacture(r: Reglement): boolean {
  return r !== 'facture';
}
