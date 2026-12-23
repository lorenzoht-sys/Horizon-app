import { useMemo, useState } from 'react';
import { joursAbsence } from '../lib/absences';
import { ferieChome, jourFerie } from '../lib/joursFeries';
import { useEvenementsAgenda } from './useEvenementsAgenda';
import { useReglagesFeries } from './useReglagesFeries';

/**
 * Jours fériés et absences du praticien, au moment de placer des séances. Un férié est signalé mais travaillé par
 * défaut (règle de Pierre, 08/12/2026), sauf ceux qu'il a décochés dans ses Paramètres ; un jour d'absence, qu'il a
 * déclaré lui-même, est écarté. Chaque choix se change à l'écran, pour cette série seulement.
 */
export function useJoursParticuliers() {
  const { evenements } = useEvenementsAgenda();
  const feries = useReglagesFeries();
  const absences = useMemo(() => joursAbsence(evenements), [evenements]);
  const [travaillerFeries, setTravaillerFeries] = useState(true);
  const [travaillerChomes, setTravaillerChomes] = useState(false);
  const [travaillerAbsences, setTravaillerAbsences] = useState(false);
  const nomFerie = (date: string) => jourFerie(date, feries.territoire);
  const chome = (date: string) => ferieChome(date, feries);

  return {
    absences, nomFerie, chome,
    travaillerFeries, setTravaillerFeries, travaillerChomes, setTravaillerChomes, travaillerAbsences, setTravaillerAbsences,
    /** Vrai si une séance peut être placée ce jour-là, selon les choix faits à l'écran. */
    garde: (date: string) => absences.has(date) ? travaillerAbsences
      : chome(date) ? travaillerChomes : travaillerFeries || !nomFerie(date),
  };
}
