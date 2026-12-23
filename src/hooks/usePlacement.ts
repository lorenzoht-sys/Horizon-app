import { useState } from 'react';
import type { Seance } from '../types';
import { trouveChevauchements } from '../utils/horaires';
import { useJoursParticuliers } from './useJoursParticuliers';

interface SeancePrevue { date: string; heureDebut: string; heureFin: string }

/**
 * Placer une série de séances : la seule règle, partout (23/12/2026). Jours fériés, absences et créneaux pris se
 * montrent AVANT le clic, et l'enseignant décide. Avant, chaque fenêtre avait la sienne : l'une avertissait, l'autre
 * demandait après coup, « Reprendre » refusait.
 *
 * `agenda` : les séances qui resteront (celles que l'action retire n'occupent plus leur créneau).
 */
export function usePlacement<T extends SeancePrevue>(prevues: readonly T[], agenda: Seance[]) {
  const jours = useJoursParticuliers();
  const [placerConflits, setPlacerConflits] = useState(false);
  const voulues = prevues.filter(s => jours.garde(s.date));
  const conflits = trouveChevauchements(agenda, voulues);
  const enConflit = new Set(conflits.map(c => c.creneau.date));
  return {
    /** Séances à créer, une fois les choix pris en compte. */
    retenues: placerConflits ? voulues : voulues.filter(s => !enConflit.has(s.date)),
    dates: prevues.map(s => s.date), jours, conflits, placerConflits, setPlacerConflits,
  };
}
