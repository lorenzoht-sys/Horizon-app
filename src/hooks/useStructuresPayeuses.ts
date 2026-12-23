import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { listerStructuresPayeuses, majFacturationStructure } from '../lib/acces/structures';
import { erreurEcriture } from '../lib/ecritureCiblee';
import {
  facturationStructureVersMiseAJour, lireStructurePayeuse, type FacturationStructure, type StructurePayeuse,
} from '../lib/facturationStructure';
import { utilisateurCourant } from '../lib/session';

/** Fiches de facturation des structures du praticien. `null` tant qu'elles ne sont pas lues (ou en cas d'échec). */
export function useStructuresPayeuses(actif = true) {
  const [structures, setStructures] = useState<StructurePayeuse[] | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    if (!actif) return;
    let annule = false;
    void (async () => {
      const user = await utilisateurCourant();
      if (!user) return;
      const { data, error } = await listerStructuresPayeuses(user.id);
      if (annule) return;
      if (error) { console.error('[useStructuresPayeuses]', error.message); setErreur(true); return; }
      setErreur(false);
      setStructures((data as unknown as Record<string, unknown>[]).map(lireStructurePayeuse));
    })();
    return () => { annule = true; };
  }, [actif]);

  /** Vrai si la fiche est enregistrée ; sinon l'erreur est déjà affichée. */
  const enregistrer = useCallback(async (id: string, f: FacturationStructure): Promise<boolean> => {
    const r = await majFacturationStructure(id, facturationStructureVersMiseAJour(f));
    const e = erreurEcriture(r);
    if (e) {
      console.error('[useStructuresPayeuses]', e.message);
      toast.error('Les informations de facturation n’ont pas pu être enregistrées. Réessayez.');
      return false;
    }
    const maj = lireStructurePayeuse((r.data as unknown as Record<string, unknown>[])[0]);
    setStructures(prev => prev?.map(s => (s.id === id ? maj : s)) ?? prev);
    return true;
  }, []);

  return { structures, erreur, enregistrer };
}
