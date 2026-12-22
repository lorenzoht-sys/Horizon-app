import type { Bilan } from '../types';

// Un bilan qui n'est pas le premier est un « bilan de suivi » (22/12/2026). L'écran disait « trimestriel »
// et « T2 », alors que la fréquence se règle de 1 à 12 mois. La valeur enregistrée en base
// (`type: 'trimestriel'`, colonne `trimestre`) ne change pas : seul l'affichage est concerné.

type Rang = Pick<Bilan, 'type' | 'trimestre'>;

/** « Bilan initial » ou « Bilan de suivi n° 2 ». */
export function libelleBilan({ type, trimestre }: Rang): string {
  if (type === 'initial') return 'Bilan initial';
  return trimestre ? `Bilan de suivi n° ${trimestre}` : 'Bilan de suivi';
}
