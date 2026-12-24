// Mise en forme d'un programme pour son PDF (ProgrammePDF.tsx) : chaque exercice est
// résolu avec le catalogue (vidéo, adaptation au profil) et porte les jours de sa séance,
// car c'est la SÉANCE qui est planifiée (`ProgrammePlanningV2`).

import type {
  Exercice, ProgrammeExerciceV2, ProgrammeV2,
  CategorieExercice, ProfilHandicap, JourProgramme,
} from '../types';

export interface ExercicePourPDF {
  id: string;
  ordre: number;
  nom: string;
  categorie?: CategorieExercice;
  description?: string;
  consigneSecurite?: string;
  series?: number;
  repetitions?: number;
  dureeSecondes?: number;
  charge?: string;
  recuperationSecondes?: number;
  /** Texte affichable (« Niveau 2 : … »). */
  niveauLabel?: string;
  adaptationTexte?: string;
  videoYoutubeId?: string;
  /** 1=lundi … 7=dimanche. Vide si la séance n'a pas de jour. */
  joursActifs: number[];
}

export interface SeancePourPDF {
  id: string;
  nom: string;
  exercices: ExercicePourPDF[];
}

export interface ProgrammePourPDF {
  titre: string;
  objectif?: string;
  messageMotivation?: string;
  /** Date affichée en pied de page. */
  dateReference: string;
  seances: SeancePourPDF[];
}

const JOUR_NUM: Record<JourProgramme, number> = {
  lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6, dimanche: 7,
};

function resoudreExerciceV2(
  ep: ProgrammeExerciceV2,
  joursActifs: number[],
  catalogue: Exercice[],
  profilHandicap?: ProfilHandicap | null,
): ExercicePourPDF {
  // `exerciceId` est optionnel en V2 : un exercice de séance peut être saisi
  // libre, sans lien vers le catalogue. Quand le lien existe, on l'utilise
  // pour la vidéo et le texte de niveau détaillé — jamais pour nom/
  // description/consigne, déjà portés directement par l'exercice de séance.
  const ex = ep.exerciceId ? catalogue.find(e => e.id === ep.exerciceId) : undefined;
  const niveauTexte = ep.niveau ? ex?.niveau_config?.[ep.niveau]?.description : undefined;

  return {
    id: ep.id,
    ordre: ep.ordre,
    nom: ep.nom,
    categorie: (ex?.categorie ?? (ep.categorie as CategorieExercice | undefined)),
    description: ep.description ?? ex?.description,
    consigneSecurite: ep.conseilSecurite ?? ex?.consigneSecurite,
    series: ep.series,
    repetitions: ep.repetitions,
    dureeSecondes: ep.dureeSecondes,
    charge: ep.charge,
    recuperationSecondes: ep.recuperationSecondes,
    niveauLabel: ep.niveau ? (niveauTexte ? `Niveau ${ep.niveau} : ${niveauTexte}` : `Niveau ${ep.niveau}`) : undefined,
    adaptationTexte: profilHandicap ? ex?.adaptations?.[profilHandicap] : undefined,
    videoYoutubeId: ex?.videoYoutubeId,
    joursActifs,
  };
}

/**
 * Programme V2 → programme normalisé. `seanceIds` restreint l'export à ces
 * séances (undefined = toutes) — c'est le seul point d'entrée pour
 * n'exporter qu'une séance au lieu du programme entier.
 */
export function normaliserProgrammeV2(
  programme: ProgrammeV2,
  catalogue: Exercice[],
  profilHandicap?: ProfilHandicap | null,
  seanceIds?: string[],
): ProgrammePourPDF {
  const seancesRetenues = seanceIds
    ? programme.seances.filter(s => seanceIds.includes(s.id))
    : programme.seances;

  const seances: SeancePourPDF[] = [...seancesRetenues]
    .sort((a, b) => a.ordre - b.ordre)
    .map(s => {
      const joursActifs = programme.planning
        .filter(p => p.seanceId === s.id)
        .map(p => JOUR_NUM[p.jour])
        .filter((j, i, tous) => tous.indexOf(j) === i)   // prévue deux fois le même jour : le jour une seule fois
        .sort((a, b) => a - b);
      const exercices = [...s.exercices]
        .sort((a, b) => a.ordre - b.ordre)
        .map(ep => resoudreExerciceV2(ep, joursActifs, catalogue, profilHandicap));
      return { id: s.id, nom: s.nom, exercices };
    });

  return {
    titre: programme.nom,
    objectif: programme.objectif,
    messageMotivation: programme.messageMotivation,
    dateReference: programme.createdAt,
    seances,
  };
}
