import type { Contrat } from '../types';
import { CYCLE_SEMAINES } from '../utils/horaires';

/**
 * Fréquence d'un contrat, en toutes lettres. Sans jour ni heure : le contrat fixe une fréquence, l'agenda organise les
 * séances (réponse de Pierre du 23/12/2026). Le PDF imprimait « 1 fois par semaine à 08h00 » même pour une séance
 * toutes les deux semaines.
 */
export function frequenceContrat({ nbSeancesSemaine: n, periodicite }: Pick<Contrat, 'nbSeancesSemaine' | 'periodicite'>): string {
  const seances = `${n} séance${n > 1 ? 's' : ''}`;
  const cycle = CYCLE_SEMAINES[periodicite ?? 'semaine'];
  return cycle > 1 ? `${seances} toutes les ${cycle} semaines` : `${seances} par semaine`;
}

/** Contrat sans jour imposé : la fréquence seule, le praticien place les séances. */
export const joursVariables = (c: Pick<Contrat, 'joursFixe'>) => c.joursFixe.length === 0;
