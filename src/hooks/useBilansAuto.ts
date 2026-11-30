import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import type { BilansAuto, SuiviBilans } from '../types';
import { supabase } from '../lib/supabase';
import { dbToBilansAuto } from '../lib/mappers';

// Réglage « bilans automatiques » d'UN bénéficiaire (table bilans_auto). Pas de ligne = désactivé.
// La pose des séances elle-même est faite par l'appelant (voir SectionBilansAuto), avec les fonctions
// pures de lib/bilansAuto.ts.
export function useBilansAuto(participantId: string | undefined) {
  const [reglage, setReglage] = useState<BilansAuto | null>(null);
  const [charge, setCharge] = useState(false);

  useEffect(() => {
    setReglage(null);
    setCharge(false);
    if (!participantId) { setCharge(true); return; }
    let cancelled = false;
    supabase
      .from('bilans_auto')
      .select('*')
      .eq('participant_id', participantId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('Erreur chargement bilans automatiques:', error);
        setReglage(data ? dbToBilansAuto(data) : null);
        setCharge(true);
      });
    return () => { cancelled = true; };
  }, [participantId]);

  async function enregistrer(actif: boolean, frequenceMois: number): Promise<boolean> {
    if (!participantId) return false;
    const { error } = await supabase.from('bilans_auto')
      .upsert({ participant_id: participantId, actif, frequence_mois: frequenceMois }, { onConflict: 'participant_id' });
    if (error) {
      console.error('Erreur enregistrement bilans automatiques:', error);
      toast.error('Impossible d’enregistrer le réglage des bilans automatiques.');
      return false;
    }
    setReglage(prev => ({ suivi: 'regulier', ...prev, participantId, actif, frequenceMois }));
    return true;
  }

  /**
   * Suivi des bilans (30/11/2026) : réguliers (fréquence), ponctuel (une date) ou aucun. La pose
   * automatique (`actif`) n'est pas touchée ici : la base la refuse hors suivi régulier, l'écran
   * demande de la couper d'abord.
   */
  async function enregistrerSuivi(suivi: SuiviBilans, frequenceMois: number, datePonctuel?: string): Promise<boolean> {
    if (!participantId) return false;
    const { error } = await supabase.from('bilans_auto').upsert({
      participant_id: participantId,
      suivi,
      frequence_mois: frequenceMois,
      date_ponctuel: suivi === 'ponctuel' ? datePonctuel ?? null : null,
    }, { onConflict: 'participant_id' });
    if (error) {
      console.error('Erreur enregistrement du suivi des bilans:', error);
      // La base refuse un suivi ponctuel ou « aucun » tant que la pose automatique est active.
      if (error.message.includes('bilans_auto_pose_si_regulier')) {
        toast.info('Coupez d’abord « Bilans automatiques » : ils posent des bilans réguliers dans l’agenda.');
      } else {
        toast.error('Impossible d’enregistrer le suivi des bilans.');
      }
      return false;
    }
    setReglage(prev => ({
      actif: false, ...prev, participantId, suivi, frequenceMois,
      datePonctuel: suivi === 'ponctuel' ? datePonctuel : undefined,
    }));
    return true;
  }

  return { reglage, charge, enregistrer, enregistrerSuivi };
}
