// Jours fériés nationaux (article L3133-1 du code du travail). Logique pure, testée à côté.
//
// Règle donnée par Pierre (08/12/2026) : les séances sont créées et le jour férié est SIGNALÉ ; à l'enseignant de
// décider, Horizon n'impose rien. Réponse du 23/12/2026 : pas à Noël, mais le 11 novembre oui ; chacun coche donc les
// jours où il travaille, une fois, dans ses Paramètres (src/lib/reglagesFeries.ts). Partagé avec le serveur : imports en `.js`.

import { ajouterJoursCalendaires } from '../utils/horaires.js';

/** Dimanche de Pâques, calendrier grégorien (algorithme de Meeus). */
function paques(annee: number): string {
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${annee}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/** Identifiants enregistrés en base (praticiens_feries_non_travailles_connus, 20261229100000) : ne pas les renommer. */
export const FERIES_NATIONAUX = [
  { id: 'jour_an', nom: 'Jour de l’An' }, { id: 'paques', nom: 'Lundi de Pâques' }, { id: 'travail', nom: 'Fête du Travail' },
  { id: 'victoire', nom: 'Victoire 1945' }, { id: 'ascension', nom: 'Ascension' }, { id: 'pentecote', nom: 'Lundi de Pentecôte' },
  { id: 'nationale', nom: 'Fête nationale' }, { id: 'assomption', nom: 'Assomption' }, { id: 'toussaint', nom: 'Toussaint' },
  { id: 'armistice', nom: 'Armistice' }, { id: 'noel', nom: 'Noël' },
] as const;
type Ferie = { id: string; nom: string };

const FIXES: Record<string, string> = {
  '01-01': 'jour_an', '05-01': 'travail', '05-08': 'victoire', '07-14': 'nationale',
  '08-15': 'assomption', '11-01': 'toussaint', '11-11': 'armistice', '12-25': 'noel',
};

/** Jours propres à un territoire (articles L3134-13 et L3422-2 du code du travail). `date` : MM-JJ, ou jours depuis Pâques. */
const abolition = (date: string) => [{ id: 'abolition', nom: 'Abolition de l’esclavage', date }];
export const TERRITOIRES: readonly { id: string; nom: string; jours: readonly (Ferie & { date: string | number })[] }[] = [
  { id: 'alsace_moselle', nom: 'Alsace-Moselle', jours: [{ id: 'vendredi_saint', nom: 'Vendredi saint', date: -2 }, { id: 'saint_etienne', nom: 'Saint-Étienne', date: '12-26' }] },
  { id: 'guadeloupe', nom: 'Guadeloupe', jours: abolition('05-27') },
  { id: 'guyane', nom: 'Guyane', jours: abolition('06-10') },
  { id: 'martinique', nom: 'Martinique', jours: abolition('05-22') },
  { id: 'mayotte', nom: 'Mayotte', jours: abolition('04-27') },
  { id: 'reunion', nom: 'La Réunion', jours: abolition('12-20') },
  { id: 'saint_barthelemy', nom: 'Saint-Barthélemy', jours: abolition('10-09') },
  { id: 'saint_martin', nom: 'Saint-Martin', jours: abolition('05-28') },
];

export interface ReglagesFeries {
  /** Identifiant de TERRITOIRES, ou null : jours nationaux seuls. */
  territoire: string | null;
  /** Identifiants des jours fériés où le praticien ne travaille pas. */
  nonTravailles: readonly string[];
}
export const FERIES_PAR_DEFAUT: ReglagesFeries = { territoire: null, nonTravailles: [] };

/** Ligne `praticiens` → réglage ; colonnes absentes ou vides = le comportement par défaut. */
export function lireReglagesFeries(row: Record<string, unknown> | null | undefined): ReglagesFeries {
  const t = row?.feries_territoire, n = row?.feries_non_travailles;
  return {
    territoire: TERRITOIRES.some(x => x.id === t) ? String(t) : null,
    nonTravailles: Array.isArray(n) ? n.filter((x): x is string => typeof x === 'string') : [],
  };
}

/** Jours fériés de ce territoire, pour l'écran des Paramètres. */
export const feriesDe = (territoire: string | null): readonly Ferie[] =>
  [...FERIES_NATIONAUX, ...(TERRITOIRES.find(t => t.id === territoire)?.jours ?? [])];

const annees = new Map<string, Map<string, Ferie>>();
function feriesDeLAnnee(annee: number, territoire: string | null): Map<string, Ferie> {
  const cle = `${annee}|${territoire}`;
  let jours = annees.get(cle);
  if (!jours) {
    const p = paques(annee);
    const national = (id: string): Ferie => FERIES_NATIONAUX.find(f => f.id === id)!;
    const locaux = TERRITOIRES.find(t => t.id === territoire)?.jours ?? [];
    // Une même date peut porter deux fêtes (Ascension le 1er mai 2008) : la dernière posée l'emporte, donc la fête fixe.
    jours = new Map<string, Ferie>([
      ...locaux.map(({ id, nom, date }): [string, Ferie] => [typeof date === 'number' ? ajouterJoursCalendaires(p, date) : `${annee}-${date}`, { id, nom }]),
      [ajouterJoursCalendaires(p, 1), national('paques')], [ajouterJoursCalendaires(p, 39), national('ascension')], [ajouterJoursCalendaires(p, 50), national('pentecote')],
      ...Object.entries(FIXES).map(([jour, id]): [string, Ferie] => [`${annee}-${jour}`, national(id)]),
    ]);
    annees.set(cle, jours);
  }
  return jours;
}

/** Jour férié d'une date AAAA-MM-JJ, ou null. */
function ferieDu(date: string, territoire: string | null): Ferie | null {
  return feriesDeLAnnee(Number(date.slice(0, 4)), territoire).get(date.slice(0, 10)) ?? null;
}

/** Nom du jour férié d'une date AAAA-MM-JJ, ou null. */
export const jourFerie = (date: string, territoire: string | null = null): string | null => ferieDu(date, territoire)?.nom ?? null;

/** Vrai si c'est un jour férié où ce praticien ne travaille pas. */
export function ferieChome(date: string, reglages: ReglagesFeries): boolean {
  const f = ferieDu(date, reglages.territoire);
  return f !== null && reglages.nonTravailles.includes(f.id);
}
