import type { useJoursParticuliers } from '../../hooks/useJoursParticuliers';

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
export default function AvertissementJours({ dates, jours }: {
  dates: readonly string[];
  jours: ReturnType<typeof useJoursParticuliers>;
}) {
  const absents = dates.filter(d => jours.absences.has(d));
  const feries = dates.filter(d => !jours.absences.has(d) && !jours.chome(d) && jours.nomFerie(d));
  const chomes = dates.filter(d => !jours.absences.has(d) && jours.chome(d));
  return (
    <>
      <Encadre dates={absents} quand="pendant votre absence" nomDe={d => jours.absences.get(d)}
        travailler={jours.travaillerAbsences} onTravailler={jours.setTravaillerAbsences} />
      <Encadre dates={chomes} quand="un jour férié où vous ne travaillez pas" nomDe={jours.nomFerie}
        travailler={jours.travaillerChomes} onTravailler={jours.setTravaillerChomes} />
      <Encadre dates={feries} quand="un jour férié" nomDe={jours.nomFerie}
        travailler={jours.travaillerFeries} onTravailler={jours.setTravaillerFeries} />
    </>
  );
}
