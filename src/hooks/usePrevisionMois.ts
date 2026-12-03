import { useEffect, useState } from 'react';
import { lirePrevisionMois } from '../lib/acces/obligations';
import { lirePrevision, type Prevision } from '../lib/obligations';

/** Séances encore planifiées du mois, valorisées au tarif (prevision_mois). null tant que rien n'est lu. */
export function usePrevisionMois(mois: string, actif: boolean) {
  const [prevision, setPrevision] = useState<Prevision | null>(null);
  useEffect(() => {
    if (!actif) { setPrevision(null); return; }
    let annule = false;
    void lirePrevisionMois(mois).then(({ data, error }) => {
      if (annule) return;
      if (error) { console.error('[usePrevisionMois] lecture :', error); setPrevision(null); return; }
      setPrevision(lirePrevision(((data ?? []) as Record<string, unknown>[])[0]));
    });
    return () => { annule = true; };
  }, [mois, actif]);
  return prevision;
}
