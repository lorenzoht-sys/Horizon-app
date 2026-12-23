import { useEffect, useMemo, useState } from 'react';
import { listerMesCoursDuMois } from '../lib/acces/mesDonnees';
import { ajouterMois } from '../lib/chiffreAffaires';
import { lireCoursDuMois, regrouperCours, type CoursDuMois } from '../lib/coursDuMois';

/** Cours collectifs du mois affiché, regroupés par payeur. */
export function useCoursDuMois(mois: string, aujourdhui: string) {
  const [lu, setLu] = useState<{ mois: string; cours: CoursDuMois[]; erreur: boolean } | null>(null);
  useEffect(() => {
    let annule = false;
    void listerMesCoursDuMois(mois, ajouterMois(mois, 1)).then(({ data, error }) => {
      if (annule) return;
      if (error) console.error('[useCoursDuMois] lecture :', error);
      setLu({ mois, erreur: !!error, cours: ((data ?? []) as Record<string, unknown>[]).map(lireCoursDuMois) });
    });
    return () => { annule = true; };
  }, [mois]);
  // Un autre mois est encore en lecture : rien plutôt que les cours du mois précédent.
  const courant = lu?.mois === mois ? lu : null;
  const groupes = useMemo(() => regrouperCours(courant?.cours ?? [], aujourdhui), [courant, aujourdhui]);
  return { ...groupes, erreur: courant?.erreur ?? false };
}
