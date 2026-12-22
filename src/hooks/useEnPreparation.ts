import { useEffect, useState } from 'react';
import { chargerReleve } from '../lib/acces/releveMois';
import { enPreparation } from '../lib/releveMois';

/**
 * Séances faites et pas encore facturées, par mois « AAAA-MM » (HT). `mois` : les mois voulus, séparés par une
 * virgule (AAAA-MM-01) ; chaîne vide pour ne rien lire. Un mois illisible est absent du résultat.
 */
export function useEnPreparation(mois: string): Record<string, number> {
  const [parMois, setParMois] = useState<Record<string, number>>({});
  useEffect(() => {
    let annule = false;
    void Promise.all(mois.split(',').filter(Boolean).map(async m => {
      const { lignes, error } = await chargerReleve(m);
      if (error) { console.error('[useEnPreparation] lecture :', error); return []; }
      return [[m.slice(0, 7), enPreparation(lignes)] as const];
    })).then(r => { if (!annule) setParMois(Object.fromEntries(r.flat())); });
    return () => { annule = true; };
  }, [mois]);
  return parMois;
}
