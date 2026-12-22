import { differenceInDays } from 'date-fns';
import type { Seance } from '../types';

/**
 * Bénéficiaires suivis sans séance réalisée depuis plus de `joursMax` jours, ou jamais vus. Un bénéficiaire
 * archivé n'est plus suivi : il n'a pas à être « relancé ». Sorti de useAgenda le 2026-12-22 : l'agenda chargeait
 * toute la liste des bénéficiaires, sur chaque page, pour ce seul calcul.
 */
export function beneficiairesARelancer<T extends { id: string; archive?: boolean }>(
  participants: readonly T[],
  seances: readonly Pick<Seance, 'participantId' | 'statut' | 'date'>[],
  joursMax = 21,
  maintenant = new Date(),
): T[] {
  const derniere = new Map<string, string>();
  for (const s of seances) {
    if (s.statut === 'realisee' && s.date > (derniere.get(s.participantId) ?? '')) derniere.set(s.participantId, s.date);
  }
  return participants.filter(p => {
    if (p.archive) return false;
    const date = derniere.get(p.id);
    return !date || differenceInDays(maintenant, new Date(date)) > joursMax;
  });
}
