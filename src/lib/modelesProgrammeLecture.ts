import type { JourProgramme, ProgrammeModele, TypeProgramme } from '../types';

// Lecture d'un modèle de programme : une ligne de `programmes_modeles`, séances, exercices et planning
// compris dans la colonne `contenu` (migration 20261222100000). Avant, quatre tables et trois requêtes.

interface ExerciceStocke {
  id: string; nom: string; categorie: string | null; description: string | null; conseil_securite: string | null;
  series: number | null; repetitions: number | null; duree_secondes: number | null;
  // Absents des modèles enregistrés avant le 24/12/2026.
  charge?: string | null; recuperation_secondes?: number | null; bibliotheque_id?: string | null; niveau?: '1' | '2' | '3' | null;
}
interface ContenuStocke {
  seances: { id: string; nom: string; description: string | null; exercices: ExerciceStocke[] }[];
  planning: { jour: JourProgramme; seance_id: string }[];
}

/** L'ordre des séances et des exercices est celui des tableaux. */
export function rowToProgrammeModele(row: Record<string, unknown>): ProgrammeModele {
  const id = row.id as string;
  const contenu = (row.contenu as ContenuStocke | null) ?? { seances: [], planning: [] };
  return {
    id,
    nom: (row.nom as string) ?? '',
    objectif: (row.objectif as string | null) ?? undefined,
    messageMotivation: (row.message_motivation as string | null) ?? undefined,
    type: ((row.type as TypeProgramme | null) ?? 'domicile') as TypeProgramme,
    createdAt: (row.created_at as string | null) ?? '',
    objectifSeancesAutonomes: (row.objectif_seances_autonomes as number | null) ?? undefined,
    seances: contenu.seances.map((s, i) => ({
      id: s.id,
      modeleId: id,
      nom: s.nom ?? '',
      description: s.description ?? undefined,
      ordre: i + 1,
      exercices: s.exercices.map((e, j) => ({
        id: e.id,
        seanceId: s.id,
        nom: e.nom ?? '',
        categorie: e.categorie ?? undefined,
        description: e.description ?? undefined,
        conseilSecurite: e.conseil_securite ?? undefined,
        series: e.series ?? undefined,
        repetitions: e.repetitions ?? undefined,
        dureeSecondes: e.duree_secondes ?? undefined,
        charge: e.charge ?? undefined,
        recuperationSecondes: e.recuperation_secondes ?? undefined,
        exerciceId: e.bibliotheque_id ?? undefined,
        niveau: e.niveau ?? undefined,
        ordre: j + 1,
      })),
    })),
    planning: contenu.planning.map((p, i) => ({ id: `${p.jour}:${p.seance_id}:${i}`, modeleId: id, seanceId: p.seance_id, jour: p.jour })),
  };
}
