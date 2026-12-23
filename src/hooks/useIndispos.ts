import { useState, useEffect, useCallback } from 'react';
import type { Indisponibilite } from '../types';
import { supabase } from '../lib/supabase';
import { lireIndisponibilite } from '../lib/acces/indisponibilites';

export function useIndispos() {
  const [indispos, setIndispos] = useState<Indisponibilite[]>([]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('indisponibilites')
      .select('*')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Erreur chargement indisponibilités:', error); return; }
        setIndispos((data ?? []).map(lireIndisponibilite));
      });
    return () => { cancelled = true; };
  }, []);

  const indisposDuJour = useCallback(
    (jour: Indisponibilite['jour']): Indisponibilite[] =>
      indispos
        .filter(i => i.jour === jour)
        .sort((a, b) => a.heureDebut.localeCompare(b.heureDebut)),
    [indispos],
  );

  return { indispos, indisposDuJour };
}
