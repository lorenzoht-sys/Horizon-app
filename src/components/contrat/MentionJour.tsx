import { useJoursParticuliers } from '../../hooks/useJoursParticuliers';
import { jourFerie } from '../../lib/joursFeries';

/** Pour une seule séance : rappelle que ce jour est férié ou que le praticien s'est déclaré absent. */
export default function MentionJour({ date }: { date: string }) {
  const { absences } = useJoursParticuliers();
  const absence = absences.get(date), ferie = jourFerie(date);
  if (!absence && !ferie) return null;
  return (
    <p className="text-xs text-dark bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">
      {absence ? `Vous êtes absent ce jour-là : ${absence}.` : `Jour férié : ${ferie}.`}
    </p>
  );
}
