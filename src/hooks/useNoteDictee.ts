import { useEffect, useState } from 'react';
import type { Seance } from '../types';
import { lireNotesDictees } from '../lib/acces/notesDictees';
import { noteDicteeAVoir, type NoteDictee } from '../lib/memoSeance';
import { signalerLectureRatee } from '../lib/lectureRatee';

/** Note « prochaine séance » dictée la dernière fois, pour le rendez-vous affiché à l'accueil (ordinateur et téléphone). */
export function useNoteDictee(seance: Seance | null, seances: readonly Seance[]): { date: string; texte: string } | null {
  const participantId = seance?.participantId ?? null;
  // L'identifiant est gardé avec les notes : jamais celles de la personne précédente, même le temps d'une lecture.
  const [lues, setLues] = useState<{ participantId: string; notes: NoteDictee[] } | null>(null);
  useEffect(() => {
    if (!participantId) return;
    let annule = false;
    void lireNotesDictees(participantId).then(notes => {
      if (annule) return;
      if (notes) setLues({ participantId, notes });
      else signalerLectureRatee();
    });
    return () => { annule = true; };
  }, [participantId]);
  if (!seance || lues?.participantId !== participantId) return null;
  return noteDicteeAVoir(lues.notes, seance, seances.filter(s => s.participantId === participantId));
}
