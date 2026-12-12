// Ce que change l'enregistrement d'un programme V2 modifié : quelles séances
// et quels exercices sont mis à jour en place, lesquels sont nouveaux, lesquels
// sont retirés.
//
// Lot Q-84b (2026-12) : l'ancien enregistrement supprimait et recréait tout.
// Or seances_patient.seance_id est en ON DELETE CASCADE vers
// programme_seances : chaque modification effaçait les séances réalisées par
// le bénéficiaire (et leurs exercices réalisés). Les éléments conservés
// gardent désormais leur identifiant ; seuls les retirés sont supprimés, et
// jamais s'ils ont un historique (voir src/lib/acces/programmesV2.ts).
//
// Le formulaire (progV2ToWizard, ProgrammePage.tsx) porte l'identifiant en
// base dans `tempId` pour un élément existant, un uuid neuf pour un ajout.

export interface ElementExistant { id: string; nom: string }
export interface ExerciceExistant extends ElementExistant { seance_id: string }

export interface SeanceSaisie {
  tempId: string;
  exercices: Array<{ tempId?: string }>;
}

export interface PlanModification {
  /** Identifiants des séances existantes conservées (mises à jour en place). */
  seancesConservees: Set<string>;
  /** Identifiants des exercices existants conservés, dans leur séance d'origine. */
  exercicesConserves: Set<string>;
  seancesRetirees: ElementExistant[];
  exercicesRetires: ElementExistant[];
}

export function planifierModification(
  seancesExistantes: ElementExistant[],
  exercicesExistants: ExerciceExistant[],
  seances: SeanceSaisie[],
): PlanModification {
  const idsSeances = new Set(seancesExistantes.map(s => s.id));
  const seancesConservees = new Set(seances.map(s => s.tempId).filter(id => idsSeances.has(id)));

  const seanceDeLExercice = new Map(exercicesExistants.map(e => [e.id, e.seance_id]));
  const exercicesConserves = new Set<string>();
  for (const s of seances) {
    if (!seancesConservees.has(s.tempId)) continue;
    for (const ex of s.exercices) {
      // Un exercice n'est conservé que dans SA séance : le formulaire ne sait
      // pas déplacer un exercice, mais si c'était le cas il serait recréé.
      if (ex.tempId && seanceDeLExercice.get(ex.tempId) === s.tempId) exercicesConserves.add(ex.tempId);
    }
  }

  return {
    seancesConservees,
    exercicesConserves,
    seancesRetirees: seancesExistantes.filter(s => !seancesConservees.has(s.id)),
    exercicesRetires: exercicesExistants.filter(e => !exercicesConserves.has(e.id)),
  };
}
