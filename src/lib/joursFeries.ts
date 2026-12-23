// Jours fériés nationaux (article L3133-1 du code du travail). Logique pure, testée à côté.
//
// Règle donnée par Pierre (08/12/2026) : les séances sont créées et le jour férié est SIGNALÉ ; à l'enseignant de
// décider, Horizon n'impose rien. Les jours propres à un territoire (Alsace-Moselle, abolition de l'esclavage outre-mer)
// attendent un réglage par praticien.

import { ajouterJoursCalendaires } from '../utils/horaires';

/** Dimanche de Pâques, calendrier grégorien (algorithme de Meeus). */
function paques(annee: number): string {
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${annee}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

const FIXES: Record<string, string> = {
  '01-01': 'Jour de l’An', '05-01': 'Fête du Travail', '05-08': 'Victoire 1945', '07-14': 'Fête nationale',
  '08-15': 'Assomption', '11-01': 'Toussaint', '11-11': 'Armistice', '12-25': 'Noël',
};

const mobiles = new Map<number, Map<string, string>>();
function mobilesDe(annee: number): Map<string, string> {
  let jours = mobiles.get(annee);
  if (!jours) {
    const p = paques(annee);
    // Une même date peut porter deux fêtes (Ascension le 1er mai 2008) : la fête fixe l'emporte, voir jourFerie.
    jours = new Map([[ajouterJoursCalendaires(p, 1), 'Lundi de Pâques'], [ajouterJoursCalendaires(p, 39), 'Ascension'], [ajouterJoursCalendaires(p, 50), 'Lundi de Pentecôte']]);
    mobiles.set(annee, jours);
  }
  return jours;
}

/** Nom du jour férié d'une date AAAA-MM-JJ, ou null. */
export function jourFerie(date: string): string | null {
  return FIXES[date.slice(5, 10)] ?? mobilesDe(Number(date.slice(0, 4))).get(date.slice(0, 10)) ?? null;
}
