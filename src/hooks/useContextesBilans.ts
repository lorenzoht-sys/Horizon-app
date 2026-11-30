import { useEffect, useMemo, useState } from 'react';
import type { Seance } from '../types';
import { supabase } from '../lib/supabase';
import { contextesBilans, type ContexteBilan } from '../lib/tableauDeBord';
import { useCategoriesSeance } from './useCategoriesSeance';

// Contexte du rappel de bilan de chaque bénéficiaire (audit du 30/11/2026) : fréquence réglée sur la
// fiche, bilan déjà planifié dans l'agenda, archivage. Une seule source pour l'accueil, le téléphone,
// les statistiques et la fiche, qui appliquaient jusque-là 85 jours à tout le monde.

/** Fréquence des bilans réglée sur chaque fiche (« Bilans automatiques » activés), par bénéficiaire. */
function useFrequencesBilans(): ReadonlyMap<string, number> {
  const [frequences, setFrequences] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let annule = false;
    supabase
      .from('bilans_auto')
      .select('participant_id, frequence_mois, actif')
      .eq('actif', true)
      .then(({ data, error }) => {
        if (annule) return;
        if (error) { console.error('Erreur chargement des fréquences de bilan:', error); return; }
        setFrequences(new Map((data ?? []).map(r => [r.participant_id as string, Number(r.frequence_mois)])));
      });
    return () => { annule = true; };
  }, []);
  return frequences;
}

export function useContextesBilans(
  participants: readonly { id: string; archive?: boolean }[],
  seances: readonly Seance[],
  aujourdhui: string,
): ReadonlyMap<string, ContexteBilan> {
  const frequences = useFrequencesBilans();
  const { categories } = useCategoriesSeance();
  const categorieBilanId = categories.find(c => c.estBilan)?.id ?? null;
  return useMemo(
    () => contextesBilans(participants, seances, frequences, aujourdhui, categorieBilanId),
    [participants, seances, frequences, aujourdhui, categorieBilanId],
  );
}
