import type { useJoursParticuliers } from '../../hooks/useJoursParticuliers';
import { jourFerie } from '../../lib/joursFeries';

const jour = (d: string) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' }).replace(' 1 ', ' 1er ');

function Encadre({ dates, quand, nomDe, travailler, onTravailler }: {
  dates: string[]; quand: string; nomDe: (d: string) => string | null | undefined; travailler: boolean; onTravailler: (v: boolean) => void;
}) {
  const n = dates.length;
  if (n === 0) return null;
  return (
    <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2 text-sm">
      <p className="text-dark">
        <strong>{n} séance{n > 1 ? 's' : ''}</strong> {n > 1 ? 'tombent' : 'tombe'} {quand} :{' '}
        {dates.slice(0, 5).map(d => `${jour(d)} (${nomDe(d)})`).join(', ')}{n > 5 ? '…' : '.'}
      </p>
      <label className="flex items-center gap-2 text-xs text-gray-700">
        <input type="checkbox" checked={travailler} onChange={e => onTravailler(e.target.checked)} />
        Travailler ces jours-là
      </label>
    </div>
  );
}

/** Séances d'une série qui tombent un jour férié ou pendant une absence : l'enseignant décide. */
export default function AvertissementJours({ dates, jours, onChange }: {
  dates: readonly string[];
  jours: ReturnType<typeof useJoursParticuliers>;
  /** Appelé après un choix (les conflits déjà comptés ne valent plus). */
  onChange?: () => void;
}) {
  const absents = dates.filter(d => jours.absences.has(d));
  const feries = dates.filter(d => !jours.absences.has(d) && jourFerie(d));
  return (
    <>
      <Encadre dates={absents} quand="pendant votre absence" nomDe={d => jours.absences.get(d)}
        travailler={jours.travaillerAbsences} onTravailler={v => { jours.setTravaillerAbsences(v); onChange?.(); }} />
      <Encadre dates={feries} quand="un jour férié" nomDe={jourFerie}
        travailler={jours.travaillerFeries} onTravailler={v => { jours.setTravaillerFeries(v); onChange?.(); }} />
    </>
  );
}
