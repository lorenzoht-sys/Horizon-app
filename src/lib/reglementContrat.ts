// Règlement d'un contrat : y a-t-il une facture Horizon ? (migration 20261201130000).
//
// Trois réponses, valables pour tous les enseignants APA (décision de Lorenzo du 2026-12-01, à partir des
// cas de Pierre) :
//   facture          une facture au payeur du contrat (bénéficiaire, proche ou structure) : la valeur par défaut ;
//   releve_structure une structure paie sur relevé ou pointage : pas de facture ;
//   cesu_declaratif  le bénéficiaire emploie l'enseignant en CESU : c'est un salaire, pas de facture ;
//   facture_externe  le contrat est facturé avec un autre logiciel, en général celui qui fait la demande
//                    d'avance immédiate à l'Urssaf (2026-12-03, migration 20261203110000) : pas de facture
//                    Horizon, pour ne jamais facturer deux fois.
// Une seule colonne, réglée contrat par contrat (contrats.reglement). Pas de valeur héritée d'une structure
// ni du profil, ni de moyen de paiement : retirés le 2026-12-01 pour n'ajouter au schéma que l'essentiel
// avant la migration HDS (chaque colonne est à reprendre dans le transfert de la base).

export type Reglement = 'facture' | 'releve_structure' | 'cesu_declaratif' | 'facture_externe';

export const REGLEMENTS: readonly { valeur: Reglement; titre: string; detail: string }[] = [
  { valeur: 'facture', titre: 'Facture', detail: 'Une facture chaque mois au payeur du contrat.' },
  { valeur: 'releve_structure', titre: 'Payé par une structure sur relevé', detail: 'La structure paie d\'après son relevé ou son pointage : pas de facture. Si vous lui envoyez une facture, choisissez « Facture ».' },
  { valeur: 'cesu_declaratif', titre: 'CESU déclaratif', detail: 'Le bénéficiaire vous emploie et vous déclare en CESU : pas de facture.' },
  { valeur: 'facture_externe', titre: 'Facturé avec un autre logiciel', detail: 'Par exemple pour l\'avance immédiate de l\'Urssaf : pas de facture Horizon, pour ne pas facturer deux fois.' },
];

const REGLEMENTS_VALIDES = new Set<string>(REGLEMENTS.map(r => r.valeur));

/** Valeur lue en base sans confiance : tout ce qui n'est pas reconnu vaut « facture » (le défaut de la base). */
export function lireReglement(v: unknown): Reglement {
  return typeof v === 'string' && REGLEMENTS_VALIDES.has(v) ? (v as Reglement) : 'facture';
}

/** Un règlement sans facture : aucun brouillon, aucun payeur à renseigner. */
export function sansFacture(r: Reglement): boolean {
  return r !== 'facture';
}
