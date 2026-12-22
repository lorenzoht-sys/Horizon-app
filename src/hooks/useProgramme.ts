import { useState, useEffect, useCallback } from 'react';
import type { Programme } from '../types';
import { supabase } from '../lib/supabase';
import { dbToProgramme } from '../lib/mappers';
import { erreurEcriture } from '../lib/ecritureCiblee';

// Lecture de la ligne `programmes`, tous formats confondus. L'ancien format (exercices et suivi dans la ligne
// elle-même, `type` vide) n'est plus écrit par personne : ses fonctions de création, de modification et de suivi
// ont été retirées le 26/12/2026. Créer ou modifier un programme : useProgrammeV2.
export function useProgramme(participantId: string) {
  const [programmes, setProgrammes] = useState<Programme[]>([]);

  // `reload` : sans lui, un praticien qui applique un modèle depuis la fiche ne voyait le nouveau programme
  // actif qu'après un rechargement complet de la page.
  const load = useCallback(async () => {
    if (!participantId) return;
    const { data, error } = await supabase
      .from('programmes')
      .select('*')
      .eq('participant_id', participantId)
      .order('date_creation', { ascending: false });
    if (error) { console.error('Erreur chargement programmes:', error); return; }
    setProgrammes((data ?? []).map(dbToProgramme));
  }, [participantId]);

  useEffect(() => { void load(); }, [load]);

  const deleteProgramme = useCallback(async (id: string) => {
    const error = erreurEcriture(await supabase.from('programmes').delete().eq('id', id).select('id'));
    if (error) {
      console.error('Erreur suppression programme:', error);
      throw new Error(error.message);
    }
    setProgrammes(prev => prev.filter(p => p.id !== id));
  }, []);

  return { programmes, programmeActif: programmes.find(p => p.actif) ?? null, reload: load, deleteProgramme };
}
