/** Séances à placer qui tombent sur un créneau pris : non placées, sauf si le praticien le demande. */
export default function AvertissementConflits({ conflits, placer, onPlacer }: {
  conflits: readonly { creneau: { date: string }; existante: { heureDebut: string } }[];
  placer: boolean;
  onPlacer: (placer: boolean) => void;
}) {
  if (conflits.length === 0) return null;
  const n = conflits.length;
  return (
    <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2 text-sm">
      <p className="text-dark">
        <strong>{n} séance{n > 1 ? 's' : ''}</strong> {n > 1 ? 'tombent' : 'tombe'} en même temps qu'un autre rendez-vous
        (la première : {new Date(conflits[0].creneau.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à {conflits[0].existante.heureDebut.slice(0, 5)}).
        {placer ? ' Vous les placez quand même.' : ` ${n > 1 ? 'Elles ne seront pas placées' : 'Elle ne sera pas placée'}.`}
      </p>
      <label className="flex items-center gap-2 text-xs text-gray-700">
        <input type="checkbox" checked={placer} onChange={e => onPlacer(e.target.checked)} />
        Les placer quand même
      </label>
    </div>
  );
}
