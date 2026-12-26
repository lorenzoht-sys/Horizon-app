import { differenceInDays } from 'date-fns';
import type { Bilan } from '../types';
import { memesConditions, sensEvolution, texteEcart, type MesureBilan, type SensEvolution } from './mesuresBilan';

// Comparaison des bilans entre eux : page « Évolution » et rapport PDF, pour l'enseignant comme pour le bénéficiaire.

/** « Bilan initial », « 3 mois »… d'après l'écart avec le premier bilan. */
export function libellePeriode(dateInitiale: string, date: string): string {
  const jours = differenceInDays(new Date(date), new Date(dateInitiale));
  if (jours <= 14) return 'Bilan initial';
  if (jours <= 105) return '3 mois';
  if (jours <= 195) return '6 mois';
  if (jours <= 285) return '9 mois';
  if (jours <= 380) return '1 an';
  return 'Suivi';
}

/**
 * Écart d'un bilan avec le dernier bilan précédent qui a la même mesure. Un test sauté une fois faisait perdre toute
 * comparaison. `null` : première mesure, ou tests d'endurance de durées différentes.
 */
export function ecartPrecedent(m: MesureBilan, bilans: readonly Bilan[], i: number): { sens: SensEvolution; texte: string } | null {
  const v = m.valeur(bilans[i]);
  const avant = bilans.slice(0, i).reverse().find(b => m.valeur(b) !== null);
  if (v === null || !avant || !memesConditions(m, avant, bilans[i])) return null;
  const precedent = m.valeur(avant)!;
  return { sens: sensEvolution(m, precedent, v), texte: texteEcart(m, v - precedent) };
}

/** Le premier bilan et les plus récents : au-delà, les colonnes du rapport ne se lisent plus. */
export function bilansDuRapport<T>(bilans: readonly T[], max = 6): T[] {
  return bilans.length <= max ? [...bilans] : [bilans[0], ...bilans.slice(bilans.length - (max - 1))];
}
