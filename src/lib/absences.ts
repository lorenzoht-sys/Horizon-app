// Absences du praticien (congés, formation, maladie), à la journée. Logique pure, testée à côté.
//
// Règle de Pierre (08/12/2026) : prévenir quand une séance tombe pendant une absence, sans rien imposer.
// Une absence s'enregistre comme un événement « Indisponibilité » par jour, de 00:00 à 23:59 (23/12/2026) : rien à
// ajouter en base, et le lien vers Google Agenda la suit sans changement. Les jours qui se suivent avec le même motif
// se lisent et se suppriment comme une seule période.

import type { EvenementAgenda, Seance } from '../types';
import { ajouterJoursCalendaires } from '../utils/horaires';

const DEBUT = '00:00', FIN = '23:59';
/** Au-delà, c'est sans doute une erreur de saisie. */
export const JOURS_ABSENCE_MAX = 92;

export const estAbsence = (e: Pick<EvenementAgenda, 'type' | 'heureDebut' | 'heureFin'>) =>
  e.type === 'indisponibilite' && e.heureDebut.slice(0, 5) === DEBUT && e.heureFin.slice(0, 5) === FIN;

/** Jours d'absence et leur motif. */
export function joursAbsence(evenements: readonly EvenementAgenda[]): Map<string, string> {
  return new Map(evenements.filter(estAbsence).map(e => [e.date, e.titre]));
}

/** Dates de `du` à `au` inclus ; vide si l'ordre est faux ou la période trop longue. */
export function joursEntre(du: string, au: string): string[] {
  if (!du || !au || au < du) return [];
  const jours: string[] = [];
  for (let d = du; d <= au; d = ajouterJoursCalendaires(d, 1)) {
    if (jours.length === JOURS_ABSENCE_MAX) return [];
    jours.push(d);
  }
  return jours;
}

/** Événements à créer ; les jours déjà déclarés absents sont sautés (un second essai ne double rien). */
export function evenementsAbsence(jours: readonly string[], motif: string, existants: readonly EvenementAgenda[]): Omit<EvenementAgenda, 'id'>[] {
  const deja = joursAbsence(existants);
  return jours.filter(d => !deja.has(d)).map(date => ({
    type: 'indisponibilite', titre: motif, date, heureDebut: DEBUT, heureFin: FIN, couleur: '#6B7280',
  }));
}

/** Jours d'absence qui se suivent avec le même motif, regroupés. */
export function periodesAbsence(evenements: readonly EvenementAgenda[]): EvenementAgenda[][] {
  const periodes: EvenementAgenda[][] = [];
  for (const e of evenements.filter(estAbsence).sort((a, b) => a.date.localeCompare(b.date))) {
    const derniere = periodes.at(-1);
    const precedent = derniere?.at(-1);
    if (derniere && precedent && precedent.titre === e.titre && e.date <= ajouterJoursCalendaires(precedent.date, 1)) derniere.push(e);
    else periodes.push([e]);
  }
  return periodes;
}

/** Séances encore planifiées pendant ces jours, dans l'ordre. */
export function seancesPendant(jours: readonly string[], seances: readonly Seance[]): Seance[] {
  const absents = new Set(jours);
  return seances.filter(s => s.statut === 'planifiee' && absents.has(s.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut));
}
