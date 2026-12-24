import type { JourProgramme } from '../types';
import { JOURS_PROGRAMME } from '../types';

/** Séances prévues par jour, par leur référence : une, plusieurs dans l'ordre (24/12/2026), ou aucune. */
export type PlanningSemaine = Partial<Record<JourProgramme, string | readonly string[] | null>>;

export const SEANCES_PAR_JOUR_MAX = 3;

export function refsDuJour(planning: PlanningSemaine, jour: JourProgramme): readonly string[] {
  const v = planning[jour];
  return !v ? [] : typeof v === 'string' ? [v] : v;
}

/** Lignes de la base (déjà dans l'ordre) → planning. Avant, seule la dernière séance d'un jour restait. */
export function planningDepuisLignes(lignes: readonly { jour: JourProgramme; seanceId: string }[]): PlanningSemaine {
  const planning: Partial<Record<JourProgramme, string[]>> = {};
  for (const l of lignes) (planning[l.jour] ??= []).push(l.seanceId);
  return planning;
}

/** Applique une transformation à chaque jour (retirer un bloc, traduire des références). */
export function transformerPlanning(planning: PlanningSemaine, f: (refs: readonly string[], jour: JourProgramme) => readonly string[]): PlanningSemaine {
  return Object.fromEntries(JOURS_PROGRAMME.map(j => [j, f(refsDuJour(planning, j), j)]).filter(([, refs]) => refs.length > 0));
}
