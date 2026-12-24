// Séance du bénéficiaire interrompue (24/12/2026) : un appel, l'écran qui se vide, l'application fermée par le
// téléphone, et tout ce qui était coché était perdu. Gardée sur l'appareil, pour la journée seulement.
import { clePassage } from './seancesDuJour';

const CLE = 'horizon_seance_en_cours';

export interface SeanceEnCours<E = unknown> {
  /** Identifiant qu'aura la séance en base : un nouvel essai d'envoi remplace le précédent au lieu d'être refusé. */
  id: string;
  participantId: string;
  jour: string;
  seanceId: string;
  passage: number;
  /** Exercice affiché, réponses, écran de fin. */
  idx: number;
  exercices: E[];
  fin: boolean;
  commentaire: string;
  /** Temps déjà passé : l'interruption ne compte pas dans la durée. */
  ecouleMs: number;
}

export function garderSeanceEnCours(s: SeanceEnCours): void {
  try { localStorage.setItem(CLE, JSON.stringify(s)); } catch { /* stockage plein ou désactivé : la séance continue */ }
}

export function oublierSeanceEnCours(): void {
  try { localStorage.removeItem(CLE); } catch { /* idem */ }
}

/** Celle d'aujourd'hui, pour cette personne. D'un autre jour ou de quelqu'un d'autre : effacée. */
export function lireSeanceEnCours<E>(participantId: string, jour: string): SeanceEnCours<E> | null {
  try {
    const s = JSON.parse(localStorage.getItem(CLE) ?? 'null') as SeanceEnCours<E> | null;
    if (!s) return null;
    if (s.participantId === participantId && s.jour === jour && Array.isArray(s.exercices)) return s;
  } catch { /* illisible : effacée */ }
  oublierSeanceEnCours();
  return null;
}

export const cleSeanceEnCours = (s: SeanceEnCours | null): string | null => s && clePassage(s.seanceId, s.passage);
