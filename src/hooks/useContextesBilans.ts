import { useEffect, useMemo, useState } from 'react';
import type { Bilan, Seance } from '../types';
import { supabase } from '../lib/supabase';
import { contextesBilans, type ContexteBilan } from '../lib/tableauDeBord';
import { dbToBilansAuto } from '../lib/mappers';
import { useCategoriesSeance } from './useCategoriesSeance';

// Contexte du rappel de bilan de chaque bénéficiaire (audit du 30/11/2026) : suivi réglé sur la fiche
// (réguliers, ponctuel, aucun), bilan déjà planifié dans l'agenda, archivage ; depuis le 01/12, bilan
// fait dans l'agenda dont les résultats restent à saisir (fiches de bilan des bénéficiaires passés). Une seule source pour
// l'accueil, le téléphone, les statistiques et la fiche, qui appliquaient 85 jours à tout le monde.

type Reglage = Pick<ContexteBilan, 'suivi' | 'frequenceMois' | 'datePonctuel'>;

/**
 * Suivi des bilans réglé sur chaque fiche (bilans_auto), par bénéficiaire. Lecture en select('*') :
 * les colonnes suivi et date_ponctuel (migration 20261130100000) peuvent ne pas exister encore, et
 * une colonne nommée absente ferait répondre 400 à toute la requête.
 */
function useReglagesBilans(version: number): ReadonlyMap<string, Reglage> {
  const [reglages, setReglages] = useState<ReadonlyMap<string, Reglage>>(new Map());
  useEffect(() => {
    let annule = false;
    supabase
      .from('bilans_auto')
      .select('*')
      .then(({ data, error }) => {
        if (annule) return;
        if (error) { console.error('Erreur chargement du suivi des bilans:', error); return; }
        setReglages(new Map((data ?? []).map(row => {
          const r = dbToBilansAuto(row);
          return [r.participantId, { suivi: r.suivi, frequenceMois: r.frequenceMois, datePonctuel: r.datePonctuel }];
        })));
      });
    return () => { annule = true; };
  }, [version]);
  return reglages;
}

export function useContextesBilans(
  participants: readonly { id: string; archive?: boolean; bilans?: readonly Pick<Bilan, 'date' | 'seanceId'>[] }[],
  seances: readonly Seance[],
  aujourdhui: string,
  /** À incrémenter après un changement de réglage sur la fiche, pour relire les réglages. */
  versionReglages = 0,
): ReadonlyMap<string, ContexteBilan> {
  const reglages = useReglagesBilans(versionReglages);
  const { categories } = useCategoriesSeance();
  const categorieBilanId = categories.find(c => c.estBilan)?.id ?? null;
  return useMemo(
    () => contextesBilans(participants, seances, reglages, aujourdhui, categorieBilanId),
    [participants, seances, reglages, aujourdhui, categorieBilanId],
  );
}
