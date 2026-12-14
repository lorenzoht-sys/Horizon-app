// Interprétation des tests physiques de l'étape 2 du bilan (badges cliniques
// affichés au praticien). Extrait tel quel de
// src/components/bilan/steps/Step2_Physical.tsx (lot Q-21, 2026-12) pour être
// testé, sans aucun changement de seuil, de libellé ni de sens de comparaison.
//
// ATTENTION, divergence connue : ces seuils ne sont pas les mêmes que ceux de
// DossierPDF.tsx ni de src/data/norms.ts. Choisir la source de vérité est une
// décision métier (lot Q-90) : ne pas « harmoniser » ici sans elle.

export type BadgeCouleur = 'vert' | 'orange' | 'rouge';
export interface BadgeInfo { couleur: BadgeCouleur; label: string }

/** Paliers [seuil, libellé, couleur], parcourus dans l'ordre : le premier qui correspond l'emporte. */
export type PaliersBadge = [number, string, BadgeCouleur][];

/** Premier palier tel que `val >= seuil` (plus haut = mieux). null si aucun palier ou valeur absente. */
export function b(val: number | null, pairs: PaliersBadge): BadgeInfo | null {
  if (val === null) return null;
  for (const [threshold, label, couleur] of pairs) {
    if (val >= threshold) return { couleur, label };
  }
  return null;
}

/** Premier palier tel que `val <= seuil` (plus bas = mieux). null si aucun palier ou valeur absente. */
export function bInv(val: number | null, pairs: PaliersBadge): BadgeInfo | null {
  if (val === null) return null;
  for (const [threshold, label, couleur] of pairs) {
    if (val <= threshold) return { couleur, label };
  }
  return null;
}

// ── Paliers par test (à lire avec b, sauf mention bInv) ──────────────────────

/** Équilibre unipodal, meilleur côté, en secondes. */
export const PALIERS_EQUILIBRE: PaliersBadge =
  [[20, 'Bon équilibre', 'vert'], [10, 'Équilibre réduit', 'orange'], [0, 'Risque de chute', 'rouge']];

/** Chair Stand 30 s, nombre de levers. */
export const PALIERS_CHAIR_STAND: PaliersBadge =
  [[15, 'Force normale', 'vert'], [11, 'Force réduite', 'orange'], [0, 'Force insuffisante', 'rouge']];

/** Hand Grip, meilleur côté, en kg. */
export const PALIERS_HAND_GRIP: PaliersBadge =
  [[25, 'Force normale', 'vert'], [20, 'Force réduite', 'orange'], [0, 'Sarcopénie probable', 'rouge']];

/** TUG 3 m, en secondes (bInv). */
export const PALIERS_TUG: PaliersBadge =
  [[10, 'Mobilité normale', 'vert'], [14, 'Risque modéré', 'orange'], [999, 'Risque élevé', 'rouge']];

/** Souplesse (distance doigts-sol), en cm. */
export const PALIERS_SOUPLESSE: PaliersBadge =
  [[0, 'Bonne souplesse', 'vert'], [-10, 'Souplesse réduite', 'orange'], [-100, 'Très réduite', 'rouge']];

/** Score Apley. */
export const PALIERS_APLEY: PaliersBadge =
  [[3.5, 'Amplitude normale', 'vert'], [2.5, 'Légèrement limité', 'orange'], [0, 'Très limité', 'rouge']];

/** Tinetti (POMA), score total /28. */
export const PALIERS_TINETTI: PaliersBadge =
  [[24, 'Risque faible', 'vert'], [19, 'Risque modéré', 'orange'], [0, 'Risque élevé', 'rouge']];

/** Douleur EVA 0-10 (bInv). */
export const PALIERS_EVA: PaliersBadge =
  [[3, 'Douleur faible', 'vert'], [6, 'Douleur modérée', 'orange'], [10, 'Douleur forte', 'rouge']];

/** Berg Balance Scale, score /56. */
export const PALIERS_BERG: PaliersBadge =
  [[49, 'Risque faible', 'vert'], [45, 'Risque modéré', 'orange'], [0, 'Risque élevé', 'rouge']];

/** Marche 10 m, vitesse habituelle en m/s. */
export const PALIERS_MARCHE_10M: PaliersBadge =
  [[1.0, 'Vitesse normale', 'vert'], [0.8, 'Vitesse limite', 'orange'], [0, 'Risque de chute', 'rouge']];

/** ADL + IADL (Katz), nombre d'items cochés. */
export const PALIERS_ADL: PaliersBadge =
  [[12, 'Autonomie préservée', 'vert'], [8, 'Dépendance partielle', 'orange'], [0, 'Dépendance importante', 'rouge']];
