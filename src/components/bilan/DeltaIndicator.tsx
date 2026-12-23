import type { DeltaResult } from '../../types';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

interface Props {
  delta: DeltaResult;
  unit?: string;
  compact?: boolean;
  /** Côté mesuré, quand deux valeurs se suivent. */
  libelle?: string;
}

const nombre = (n: number) => (Math.round(n * 10) / 10).toLocaleString('fr-FR');

export default function DeltaIndicator({ delta, unit = '', compact = false, libelle }: Props) {
  // Test pas encore refait : la dernière valeur, pour la dire au bénéficiaire avant de commencer. On lisait « initial »,
  // y compris au bilan de suivi (23/12/2026).
  if (delta.delta === null) {
    if (delta.previous === null) return null;
    return <span className="text-xs text-gray-600">{libelle ? `${libelle}, avant` : 'Avant'} : {nombre(delta.previous)} {unit}</span>;
  }

  if (delta.direction === 'equal') {
    return (
      <span className="inline-flex items-center gap-1 text-gray-500 text-xs font-medium">
        <Minus size={12} />
        {!compact && `${libelle ? `${libelle} ` : ''}=`}
      </span>
    );
  }

  const isPositive = delta.isPositive;
  const colorClass = isPositive ? 'text-success' : 'text-danger';
  // Une baisse garde son signe : un TUG passé de 9 à 8 s affichait « 1 s ».
  const displayDelta = `${delta.delta > 0 ? '+' : '−'}${nombre(Math.abs(delta.delta))}`;

  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${colorClass}`}>
      {isPositive ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
      {!compact && `${libelle ? `${libelle} ` : ''}${displayDelta} ${unit}`}
    </span>
  );
}
