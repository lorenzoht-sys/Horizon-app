import { useCallback, useEffect, useMemo, useState } from 'react';
import { listerMesContrats } from '../lib/acces/mesDonnees';
import { fairePayerParStructure } from '../lib/acces/contrats';
import { contratsDeStructure } from '../lib/contratsDeStructure';
import { aujourdhui } from '../lib/dates';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { messagePayeurLisible } from '../lib/payeurContrat';

/** Contrats que la structure paie ou pourrait payer. `lignes` vaut null tant qu'ils ne sont pas lus. */
export function useContratsDeStructure(structureId: string, rattaches: readonly string[]) {
  const [contrats, setContrats] = useState<Record<string, unknown>[] | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    let annule = false;
    void listerMesContrats().then(({ data, error }) => {
      if (annule) return;
      if (error) { console.error('[useContratsDeStructure]', error.message); setErreur(true); return; }
      setContrats(data as Record<string, unknown>[]);
    });
    return () => { annule = true; };
  }, []);

  const lignes = useMemo(() => contrats && contratsDeStructure({ structureId, rattaches, contrats, aujourdhui: aujourdhui() }), [contrats, structureId, rattaches]);

  /** La structure devient payeuse de ce contrat. Rend le message d'erreur, ou null. */
  const fairePayer = useCallback(async (contratId: string): Promise<string | null> => {
    const e = erreurEcriture(await fairePayerParStructure(contratId, structureId));
    if (e) return messagePayeurLisible(e.message);
    setContrats(prev => prev?.map(c => (c.id === contratId ? { ...c, payeur_type: 'structure', payeur_structure_id: structureId } : c)) ?? prev);
    return null;
  }, [structureId]);

  return { lignes, erreur, fairePayer };
}
