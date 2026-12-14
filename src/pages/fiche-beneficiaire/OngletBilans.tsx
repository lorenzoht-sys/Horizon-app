import type { Bilan, Participant } from '../../types';
import RadarChart from '../../components/charts/RadarChart';
import BilanEvolutionCharts from '../../components/charts/BilanEvolutionCharts';
import BilanTimeline from '../../components/bilan/BilanTimeline';

export function OngletBilans({ participant, sortedBilans, latestBilan, onSupprimerBilan }: {
  participant: Participant;
  /** Bilans du plus ancien au plus récent. */
  sortedBilans: Bilan[];
  latestBilan: Bilan | null;
  onSupprimerBilan: (bilanId: string) => void;
}) {
  return (
    <div>
      <BilanTimeline
        bilans={participant.bilans}
        participantId={participant.id}
        onDelete={onSupprimerBilan}
      />
      {sortedBilans.length >= 1 && (
        <div className="mt-5 pt-5 border-t border-gray-100">
          <BilanEvolutionCharts bilans={sortedBilans} />
        </div>
      )}
      {latestBilan && (
        <div className="mt-5 pt-5 border-t border-gray-100">
          <div className="text-[12px] font-semibold text-gray-500 mb-3">Radar fonctionnel</div>
          <div className="max-w-sm">
            <RadarChart
              initial={sortedBilans.length > 1 ? sortedBilans[0] : null}
              current={latestBilan}
              testsActifs={participant.testsActifs}
            />
          </div>
        </div>
      )}
    </div>
  );
}
