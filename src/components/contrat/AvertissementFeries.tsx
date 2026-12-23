import { jourFerie } from '../../lib/joursFeries';

const jour = (d: string) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' }).replace(' 1 ', ' 1er ');

/** Séances d'une série qui tombent un jour férié : placées, sauf si l'enseignant décoche (règle de Pierre, 08/12/2026). */
export default function AvertissementFeries({ dates, placer, onPlacer }: {
  dates: readonly string[];
  placer: boolean;
  onPlacer: (placer: boolean) => void;
}) {
  const feries = dates.filter(jourFerie);
  if (feries.length === 0) return null;
  const n = feries.length;
  return (
    <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2 text-sm">
      <p className="text-dark">
        <strong>{n} séance{n > 1 ? 's' : ''}</strong> {n > 1 ? 'tombent' : 'tombe'} un jour férié :{' '}
        {feries.slice(0, 5).map(d => `${jour(d)} (${jourFerie(d)})`).join(', ')}{n > 5 ? '…' : '.'}
      </p>
      <label className="flex items-center gap-2 text-xs text-gray-700">
        <input type="checkbox" checked={placer} onChange={e => onPlacer(e.target.checked)} />
        Travailler ces jours-là
      </label>
    </div>
  );
}
