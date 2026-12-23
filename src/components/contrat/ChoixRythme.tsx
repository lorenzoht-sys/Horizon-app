import type { PeriodiciteContrat } from '../../types';
import { JOURS_SEANCE, trierJours, type Horaire, type JourSeance } from '../../lib/seancesNouveauContrat';

const DUREES = [30, 45, 60, 90, 120];

const RETOURS: { valeur: PeriodiciteContrat; label: string }[] = [
  { valeur: 'semaine', label: 'Chaque semaine' },
  { valeur: 'deux_semaines', label: '1 semaine sur 2' },
  { valeur: 'trois_semaines', label: '1 semaine sur 3' },
];

/**
 * Jours, heures et retour des séances d'un contrat (création, puis « Changer les jours »).
 * Le nombre de séances par semaine EST le nombre de jours choisis (23/12/2026) : on demandait les deux, et le
 * formulaire refusait tant qu'ils ne disaient pas la même chose. Une semaine sur 2 ou 3 : un seul jour, comme avant.
 */
export default function ChoixRythme({ periodicite, jours, horaireDe, onPeriodicite, onJours, onHoraire }: {
  periodicite: PeriodiciteContrat;
  jours: JourSeance[];
  horaireDe: (jour: JourSeance) => Horaire;
  onPeriodicite: (p: PeriodiciteContrat) => void;
  onJours: (jours: JourSeance[]) => void;
  onHoraire: (jour: JourSeance, h: Partial<Horaire>) => void;
}) {
  const unSeulJour = periodicite !== 'semaine';
  const bouton = (actif: boolean) => `px-3.5 py-2 rounded-xl text-sm font-semibold border-2 transition-colors ${actif ? 'bg-[#147A64] border-[#147A64] text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-gray-400'}`;

  return (
    <div className="space-y-6">
      <div>
        <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Jours de séance *</div>
        <div className="flex flex-wrap gap-2">
          {JOURS_SEANCE.map(j => {
            const actif = jours.includes(j.key);
            return (
              <button key={j.key} type="button" aria-pressed={actif} className={bouton(actif)}
                onClick={() => onJours(actif ? jours.filter(x => x !== j.key) : unSeulJour ? [j.key] : trierJours([...jours, j.key]))}>
                {j.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Les séances reviennent">
          {RETOURS.map(r => (
            <button key={r.valeur} type="button" aria-pressed={periodicite === r.valeur} className={bouton(periodicite === r.valeur)}
              onClick={() => { onPeriodicite(r.valeur); if (r.valeur !== 'semaine' && jours.length > 1) onJours(jours.slice(0, 1)); }}>
              {r.label}
            </button>
          ))}
        </div>
        {jours.length > 0 && !unSeulJour && (
          <p className="text-xs text-gray-500 mt-2">{jours.length} séance{jours.length > 1 ? 's' : ''} par semaine</p>
        )}
      </div>

      <div>
        <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Horaires</div>
        {jours.length === 0 ? (
          <p className="text-sm text-gray-500">Choisissez les jours ci-dessus pour régler l'heure de chacun.</p>
        ) : (
          <div className="space-y-2">
            {jours.map(jour => {
              const h = horaireDe(jour);
              const nom = JOURS_SEANCE.find(j => j.key === jour)?.nom ?? jour;
              return (
                <div key={jour} className="grid grid-cols-[4.75rem_minmax(0,1fr)_6.25rem] items-center gap-2">
                  <span className="text-sm font-semibold text-dark">{nom}</span>
                  <input type="time" required aria-label={`Heure du ${nom.toLowerCase()}`} value={h.heureDebut}
                    onChange={e => onHoraire(jour, { heureDebut: e.target.value })}
                    className="w-full min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary" />
                  <select aria-label={`Durée du ${nom.toLowerCase()}`} value={h.dureeMinutes}
                    onChange={e => onHoraire(jour, { dureeMinutes: Number(e.target.value) })}
                    className="w-full min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary">
                    {[...new Set([...DUREES, h.dureeMinutes])].sort((a, b) => a - b).map(d => <option key={d} value={d}>{d} min</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
