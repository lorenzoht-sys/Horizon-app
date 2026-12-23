import type { usePlacement } from '../../hooks/usePlacement';
import AvertissementConflits from './AvertissementConflits';
import AvertissementJours from './AvertissementJours';

/** Absences, jours fériés et créneaux pris d'une série à placer, chacun avec son choix. */
export default function AvertissementsPlacement({ placement }: { placement: ReturnType<typeof usePlacement> }) {
  return (
    <>
      <AvertissementJours dates={placement.dates} jours={placement.jours} />
      <AvertissementConflits conflits={placement.conflits} placer={placement.placerConflits} onPlacer={placement.setPlacerConflits} />
    </>
  );
}
