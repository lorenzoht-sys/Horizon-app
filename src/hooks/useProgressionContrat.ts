import { useEffect, useState } from 'react';
import type { Contrat } from '../types';
import { lireStatutsSeancesContrat } from '../lib/acces/contrats';
import { progressionContrat, versStatutsSeances, type ProgressionContrat } from '../lib/progressionContrat';

/**
 * Progression d'un contrat lue directement en base (statuts de ses séances), pour les écrans qui n'ont
 * pas l'agenda sous la main (compte rendu structure). `undefined` tant que rien n'est lu, ou si la
 * lecture échoue : l'appelant n'affiche alors pas de chiffre plutôt qu'un chiffre faux.
 */
export function useProgressionContrat(contrat: Contrat | null): ProgressionContrat | undefined {
  // Résultat rangé avec l'id du contrat lu : un changement de contrat masque l'ancien chiffre sans
  // remise à zéro synchrone dans l'effet (règle react-hooks/set-state-in-effect).
  const [lu, setLu] = useState<{ contratId: string; progression: ProgressionContrat | undefined } | null>(null);
  useEffect(() => {
    if (!contrat) return;
    let annule = false;
    lireStatutsSeancesContrat(contrat.id).then(({ data, error }) => {
      if (annule) return;
      if (error) console.error('Erreur lecture progression contrat:', error.message);
      setLu({ contratId: contrat.id, progression: data && !error ? progressionContrat(contrat, versStatutsSeances(data)) : undefined });
    });
    return () => { annule = true; };
  }, [contrat]);
  return contrat && lu?.contratId === contrat.id ? lu.progression : undefined;
}
