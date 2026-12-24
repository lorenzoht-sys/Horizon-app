import { useEffect, useMemo, useState } from 'react';
import type { Participant } from '../types';
import { memoProgramme, type MemoProgramme } from '../lib/memoProgramme';
import { chargerRetoursSeance, chargerSeancesStats, type RetourSeance, type SeancePatientStat } from '../lib/suiviBeneficiaire';

/** Mémo du bénéficiaire pour la création de programme ; null pour un modèle (aucun bénéficiaire). */
export function useMemoProgramme(participant: Participant | undefined): MemoProgramme | null {
  const id = participant?.id;
  const [suivi, setSuivi] = useState<{ seances: SeancePatientStat[]; retours: RetourSeance[] | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let annule = false;
    void Promise.all([chargerSeancesStats(id), chargerRetoursSeance(id)])
      .then(([seances, retours]) => { if (!annule) setSuivi({ seances, retours }); });
    return () => { annule = true; };
  }, [id]);
  return useMemo(() => participant ? memoProgramme(participant, suivi?.seances ?? null, suivi?.retours ?? null) : null, [participant, suivi]);
}
