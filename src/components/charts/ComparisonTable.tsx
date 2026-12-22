import type { Bilan } from '../../types';
import { useBilanDelta } from '../../hooks/useBilanDelta';
import { TrendingUp, TrendingDown, Minus, AlertTriangle } from 'lucide-react';
import { distanceTm6, resultatTm6 } from '../../lib/tm6';
import { TEST_LABELS } from '../../data/profiles';

interface Props {
  current: Bilan;
  previous: Bilan | null;
}

function DeltaBadge({ isPositive, direction }: { isPositive: boolean; direction: string }) {
  if (direction === 'first') return <span className="text-gray-400 text-xs">—</span>;
  if (direction === 'equal') return <Minus size={14} className="text-gray-400" />;
  return isPositive
    ? <TrendingUp size={14} className="text-success" />
    : <TrendingDown size={14} className="text-danger" />;
}

export default function ComparisonTable({ current, previous }: Props) {
  const d = useBilanDelta(current, previous);

  const rows: { label: string; unit: string; current: number | null; delta: typeof d.tm6Distance; warning?: string | null }[] = [
    { label: 'Équilibre D', unit: 's', current: current.equilibre.droite, delta: d.equilibreDroite },
    { label: 'Équilibre G', unit: 's', current: current.equilibre.gauche, delta: d.equilibreGauche },
    { label: TEST_LABELS.chairStand, unit: 'rép.', current: current.chairStand30, delta: d.chairStand30 },
    { label: `${TEST_LABELS.handGrip} (droite)`, unit: 'kg', current: current.handGrip.droite, delta: d.handGripDroite },
    { label: `${TEST_LABELS.handGrip} (gauche)`, unit: 'kg', current: current.handGrip.gauche, delta: d.handGripGauche },
    { label: TEST_LABELS.tug, unit: 's', current: current.tug3m, delta: d.tug3m },
    { label: TEST_LABELS.souplesse, unit: 'cm', current: current.souplesse.valeur, delta: d.souplesse },
    // Ligne présente seulement si l'un des deux bilans a fait le test : c'est un test ponctuel,
    // une ligne « — / — » permanente laisserait croire à un résultat perdu.
    ...(current.apley?.score != null || previous?.apley?.score != null
      ? [{ label: TEST_LABELS.apley, unit: '/4', current: current.apley?.score ?? null, delta: d.apleyScore }]
      : []),
    // Mesure en cm (deux positions, gardées séparément) : mêmes règles d'apparition.
    ...(current.apley?.cmDroiteDessus != null || previous?.apley?.cmDroiteDessus != null
      ? [{ label: 'Épaules — main droite au-dessus', unit: 'cm', current: current.apley?.cmDroiteDessus ?? null, delta: d.apleyCmD }]
      : []),
    ...(current.apley?.cmGaucheDessus != null || previous?.apley?.cmGaucheDessus != null
      ? [{ label: 'Épaules — main gauche au-dessus', unit: 'cm', current: current.apley?.cmGaucheDessus ?? null, delta: d.apleyCmG }]
      : []),
    // TMC en pas : ligne dédiée, avec l'unité du mode (jamais « 0 m »)
    ...(resultatTm6(current.tm6).type === 'pas'
      ? [{ label: `TM6 — ${resultatTm6(current.tm6).modeLabel}`, unit: 'pas', current: resultatTm6(current.tm6).valeur, delta: d.tm6Pas, warning: d.tm6DureeMismatch ? 'Durées de test différentes — comparaison indicative' : null }]
      : [{ label: TEST_LABELS.tm6, unit: 'm', current: distanceTm6(current.tm6), delta: d.tm6Distance, warning: d.tm6DureeMismatch ? 'Durées de test différentes — comparaison indicative' : null }]),
    { label: 'Mémoire immédiate', unit: '/5', current: current.memoire.scoreImmediat, delta: d.memoireImmediat },
    { label: 'Mémoire différée', unit: '/5', current: current.memoire.scoreDiffere, delta: d.memoireDiffere },
  ];

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100">
            <th className="text-left py-2 px-3 text-gray-500 font-medium">Test</th>
            <th className="text-center py-2 px-3 text-gray-500 font-medium">Initial</th>
            <th className="text-center py-2 px-3 text-gray-500 font-medium">Actuel</th>
            <th className="text-center py-2 px-3 text-gray-500 font-medium">Évol.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-gray-50 hover:bg-gray-50/50">
              <td className="py-2 px-3 font-medium text-dark">
                <span className="flex items-center gap-1.5">
                  {row.label}
                  {row.warning && (
                    <span title={row.warning}>
                      <AlertTriangle size={13} className="text-orange-500" />
                    </span>
                  )}
                </span>
              </td>
              <td className="py-2 px-3 text-center text-gray-500">
                {row.delta.previous !== null ? `${row.delta.previous} ${row.unit}` : '—'}
              </td>
              <td className="py-2 px-3 text-center font-semibold text-dark">
                {row.current !== null ? `${row.current} ${row.unit}` : '—'}
              </td>
              <td className="py-2 px-3 text-center">
                <div className="flex items-center justify-center gap-1">
                  <DeltaBadge isPositive={row.delta.isPositive} direction={row.delta.direction} />
                  {row.delta.delta !== null && row.delta.direction !== 'equal' && (
                    <span className={`text-xs font-medium ${row.delta.isPositive ? 'text-success' : 'text-danger'}`}>
                      {row.delta.delta > 0 ? '+' : ''}{Math.round(row.delta.delta * 10) / 10}
                    </span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
