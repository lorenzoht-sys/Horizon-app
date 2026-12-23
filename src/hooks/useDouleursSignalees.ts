import { useEffect, useMemo, useState } from 'react';
import type { Participant, Seance } from '../types';
import { douleurAVoir, JOURS_DOULEUR, type DouleurSignalee } from '../lib/douleurSignalee';
import { chargerDouleursParBeneficiaire } from '../lib/suiviBeneficiaire';
import { ajouterJours } from '../lib/statistiques';

/** Douleurs encore à voir, par bénéficiaire. Même règle sur l'accueil de l'ordinateur et du téléphone. */
export function useDouleursSignalees(
  participants: readonly Participant[],
  seances: readonly Seance[],
  aujourdhui: string,
): ReadonlyMap<string, DouleurSignalee> {
  const [douleurs, setDouleurs] = useState<Record<string, DouleurSignalee[]>>({});
  // La liste change d'identité à chaque rendu : on ne relit que si les personnes changent.
  const ids = participants.map(p => p.id).sort().join(',');
  useEffect(() => {
    if (!ids) return;
    let annule = false;
    void chargerDouleursParBeneficiaire(ids.split(','), ajouterJours(aujourdhui, -JOURS_DOULEUR)).then(d => { if (!annule) setDouleurs(d); });
    return () => { annule = true; };
  }, [ids, aujourdhui]);
  return useMemo(() => new Map(Object.entries(douleurs).flatMap(([id, liste]) => {
    const d = ids.includes(id) ? douleurAVoir(liste, seances.filter(s => s.participantId === id)) : null;
    return d ? [[id, d] as const] : [];
  })), [douleurs, ids, seances]);
}
