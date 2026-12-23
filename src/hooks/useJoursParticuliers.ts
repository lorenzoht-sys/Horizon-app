import { useMemo, useState } from 'react';
import { joursAbsence } from '../lib/absences';
import { jourFerie } from '../lib/joursFeries';
import { useEvenementsAgenda } from './useEvenementsAgenda';

/**
 * Jours fériés et absences du praticien, au moment de placer des séances. Un férié est signalé mais travaillé par
 * défaut (règle de Pierre, 08/12/2026) ; un jour d'absence, que le praticien a déclaré lui-même, est écarté par défaut.
 */
export function useJoursParticuliers() {
  const { evenements } = useEvenementsAgenda();
  const absences = useMemo(() => joursAbsence(evenements), [evenements]);
  const [travaillerFeries, setTravaillerFeries] = useState(true);
  const [travaillerAbsences, setTravaillerAbsences] = useState(false);

  return {
    absences, travaillerFeries, setTravaillerFeries, travaillerAbsences, setTravaillerAbsences,
    /** Vrai si une séance peut être placée ce jour-là, selon les choix faits à l'écran. */
    garde: (date: string) => absences.has(date) ? travaillerAbsences : travaillerFeries || !jourFerie(date),
  };
}
