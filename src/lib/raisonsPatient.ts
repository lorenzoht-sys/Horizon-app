// Pourquoi un exercice a été passé, ou une séance pas faite (23/12/2026). Un geste, jamais obligatoire.
// Mêmes valeurs que les contraintes de la migration 20261230100000 et que api/_lib/saisiePatient.ts.

export type RaisonExercice = 'douleur' | 'trop_difficile' | 'pas_le_temps';
export type RaisonSeance = 'douleur' | 'fatigue' | 'pas_le_temps' | 'autre';

/** Ce que lit le bénéficiaire. */
export const RAISONS_EXERCICE: readonly { valeur: RaisonExercice; label: string }[] = [
  { valeur: 'douleur', label: 'J’ai mal' },
  { valeur: 'trop_difficile', label: 'Trop difficile' },
  { valeur: 'pas_le_temps', label: 'Pas le temps' },
];
export const RAISONS_SEANCE: readonly { valeur: RaisonSeance; label: string }[] = [
  { valeur: 'douleur', label: 'J’ai mal' },
  { valeur: 'fatigue', label: 'Trop fatigué(e)' },
  { valeur: 'pas_le_temps', label: 'Pas le temps' },
  { valeur: 'autre', label: 'Autre raison' },
];

/** Ce que lit le praticien. */
export const LIBELLE_RAISON: Record<RaisonExercice | RaisonSeance, string> = {
  douleur: 'douleur', trop_difficile: 'trop difficile', fatigue: 'fatigue', pas_le_temps: 'pas le temps', autre: 'autre raison',
};

export const CONSIGNE_DOULEUR = 'Si la douleur est forte ou persiste, contactez votre médecin.';

/** Une séance notée « non faite » n'est pas une séance : elle ne compte dans aucun total. */
export const seanceFaite = (s: { statut?: string | null }): boolean => s.statut !== 'non_realisee';
