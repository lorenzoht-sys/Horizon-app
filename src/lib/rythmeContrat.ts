// Rythme d'un contrat : les jours, heures et durées auxquels les séances ont RÉELLEMENT lieu.
//
// Pourquoi (retour de Pierre du 20/12/2026, « des jours qui sautent ») : la reprise après une
// pause et le renouvellement automatique recréaient les séances sur les colonnes du contrat
// (jours_fixe, durees_seances, heure_debut), saisies une fois à la création et jamais mises à jour
// depuis. Or le praticien organise son planning dans l'agenda : il glisse le bénéficiaire le jeudi
// à 14 h alors que le contrat dit « mardi, 08:00 ». Au 08/12/2026, 15 suivis sur 20 avaient un
// agenda différent de leur contrat (291 séances hors des jours du contrat). Chaque reprise ou
// renouvellement faisait donc « sauter » les séances vers des jours et une heure que le praticien
// n'avait jamais choisis.
//
// Règle : le rythme se lit dans l'agenda du contrat ; les colonnes du contrat ne servent que de
// repli quand l'agenda ne dit rien de net (contrat neuf, aucune séance). Ce qui reste vrai de
// l'ancienne règle (« une séance déplacée à la main ne doit pas déformer le rythme ») est garanti
// autrement : un créneau doit revenir au moins deux fois et être encore pratiqué à la fin de la
// période observée. Une séance déplacée une fois ne compte pas ; « cette séance et les suivantes »
// déplacées du mardi au jeudi font du jeudi le nouveau créneau, et le mardi tombe en désuétude.
//
// Logique pure (aucun accès réseau), partagée par l'écran (reprise, prolongation) et le serveur
// (api/_lib/renouvellementContrats.ts) : imports relatifs en `.js` (NodeNext).

import { addMinutes, ajouterJoursCalendaires, genererDatesSeances, jourDeSemaineCalendaire, CYCLE_SEMAINES } from '../utils/horaires.js';
import type { PeriodiciteContrat } from '../types/index.js';

export type CleJour = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';

const ORDRE: CleJour[] = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
/** getUTCDay() → clé : 0 = dimanche. */
const PAR_INDICE_JS: CleJour[] = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

/** Semaines observées pour lire le rythme, par semaine du cycle (×2 pour « une semaine sur deux »). */
const FENETRE_SEMAINES = 12;
/** Un créneau dont la dernière séance date de plus de 2 cycles avant la séance la plus récente est abandonné. */
const CYCLES_AVANT_ABANDON = 2;
/** Nombre minimal de séances pour qu'un créneau soit retenu : une séance isolée ne fait pas un rythme. */
const OCCURRENCES_MIN = 2;

interface Creneau {
  jour: CleJour;
  heureDebut: string;
  dureeMinutes: number;
  /** Date d'une séance du créneau : fixe la phase des cycles de 2 ou 3 semaines (même semaine de cycle). */
  ancrage: string;
}

export interface Rythme {
  creneaux: Creneau[];
  /** 'agenda' : lu dans les séances ; 'contrat' : repli sur les colonnes du contrat. */
  source: 'agenda' | 'contrat';
}

/** Ce que la déduction lit d'une séance (forme commune au front et au serveur). */
export interface SeanceRythme {
  date: string;
  heureDebut: string;
  dureeMinutes: number;
  statut: string;
  type: string;
}

/** Ce que la déduction lit d'un contrat (forme commune au front et au serveur). */
export interface ContratRythme {
  dateDebut: string;
  joursFixe: string[];
  dureesSeances: number[];
  heureDebut: string | null;
  dureeMinutes?: number;
  periodicite?: PeriodiciteContrat | null;
}

function heureCourte(h: string): string {
  return (h || '').slice(0, 5);
}

function trierCreneaux(creneaux: Creneau[]): Creneau[] {
  return [...creneaux].sort((a, b) => ORDRE.indexOf(a.jour) - ORDRE.indexOf(b.jour) || a.heureDebut.localeCompare(b.heureDebut));
}

/** Rythme déclaré sur le contrat : jours_fixe[i] va avec durees_seances[i] dans l'ordre lundi → dimanche. */
export function rythmeDuContrat(contrat: ContratRythme): Rythme {
  const jours = [...new Set(contrat.joursFixe)]
    .filter((j): j is CleJour => (ORDRE as string[]).includes(j))
    .sort((a, b) => ORDRE.indexOf(a) - ORDRE.indexOf(b));
  const heure = heureCourte(contrat.heureDebut ?? '') || '08:00';
  return {
    source: 'contrat',
    creneaux: jours.map((jour, i) => ({
      jour,
      heureDebut: heure,
      dureeMinutes: contrat.dureesSeances[i] ?? contrat.dureesSeances[0] ?? contrat.dureeMinutes ?? 45,
      ancrage: contrat.dateDebut,
    })),
  };
}

/**
 * Rythme réellement pratiqué avant `avant` (exclu), lu dans les séances du contrat, ou à défaut
 * celui du contrat. `seances` : les séances de CE contrat (les autres sont ignorées par l'appelant).
 *
 * Sont lues les séances non annulées de type « séance » (un bilan posé sur la séance habituelle
 * garde ce type), sur les 12 semaines (× cycle) qui précèdent la plus récente d'entre elles.
 * Un créneau (jour, heure, durée) est retenu s'il revient au moins 2 fois et si sa dernière séance
 * date d'au plus 2 cycles avant la plus récente. Pour un même jour, le créneau le plus récent
 * l'emporte (changement d'heure), à égalité le plus fréquent.
 */
export function deduireRythme(params: { contrat: ContratRythme; seances: SeanceRythme[]; avant: string }): Rythme {
  const { contrat, seances, avant } = params;
  const cycle = CYCLE_SEMAINES[contrat.periodicite ?? 'semaine'] ?? 1;

  const utiles = seances.filter(s => s.statut !== 'annulee' && s.type === 'seance' && s.date < avant && !!s.heureDebut);
  if (utiles.length === 0) return rythmeDuContrat(contrat);

  const plusRecente = utiles.reduce((m, s) => (s.date > m ? s.date : m), utiles[0].date);
  const debutFenetre = ajouterJoursCalendaires(plusRecente, -(FENETRE_SEMAINES * 7 * cycle) + 1);
  const seuilAbandon = ajouterJoursCalendaires(plusRecente, -(CYCLES_AVANT_ABANDON * 7 * cycle));

  const groupes = new Map<string, { jour: CleJour; heureDebut: string; dureeMinutes: number; nb: number; derniere: string }>();
  for (const s of utiles) {
    if (s.date < debutFenetre) continue;
    const jour = PAR_INDICE_JS[jourDeSemaineCalendaire(s.date)];
    const heureDebut = heureCourte(s.heureDebut);
    const cle = `${jour}|${heureDebut}|${s.dureeMinutes}`;
    const g = groupes.get(cle);
    if (g) {
      g.nb += 1;
      if (s.date > g.derniere) g.derniere = s.date;
    } else {
      groupes.set(cle, { jour, heureDebut, dureeMinutes: s.dureeMinutes, nb: 1, derniere: s.date });
    }
  }

  const parJour = new Map<CleJour, { jour: CleJour; heureDebut: string; dureeMinutes: number; nb: number; derniere: string }>();
  for (const g of groupes.values()) {
    if (g.nb < OCCURRENCES_MIN || g.derniere < seuilAbandon) continue;
    const actuel = parJour.get(g.jour);
    if (!actuel || g.derniere > actuel.derniere || (g.derniere === actuel.derniere && g.nb > actuel.nb)) {
      parJour.set(g.jour, g);
    }
  }

  if (parJour.size === 0) return rythmeDuContrat(contrat);
  return {
    source: 'agenda',
    creneaux: trierCreneaux([...parJour.values()].map(g => ({
      jour: g.jour, heureDebut: g.heureDebut, dureeMinutes: g.dureeMinutes, ancrage: g.derniere,
    }))),
  };
}

export interface SeanceGeneree {
  date: string;
  heureDebut: string;
  heureFin: string;
  dureeMinutes: number;
}

/**
 * Séances à créer de `debut` à `fin` (inclus) selon le rythme, triées par date. Les dates déjà
 * pourvues pour ce contrat (`datesCouvertes`) sont sautées : la base n'accepte qu'une séance non
 * annulée par bénéficiaire, contrat et date (seances_no_double_contrat_idx).
 */
export function genererSeancesDuRythme(params: {
  rythme: Rythme;
  debut: string;
  fin: string;
  periodicite?: PeriodiciteContrat | null;
  datesCouvertes: Iterable<string>;
}): SeanceGeneree[] {
  const { rythme, debut, fin, periodicite, datesCouvertes } = params;
  if (debut > fin) return [];
  const prises = new Set(datesCouvertes);
  const sortie: SeanceGeneree[] = [];
  for (const c of rythme.creneaux) {
    for (const date of genererDatesSeances(debut, fin, c.jour, periodicite ?? 'semaine', c.ancrage)) {
      if (prises.has(date)) continue;
      prises.add(date);
      sortie.push({ date, heureDebut: c.heureDebut, heureFin: addMinutes(c.heureDebut, c.dureeMinutes), dureeMinutes: c.dureeMinutes });
    }
  }
  return sortie.sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut));
}

/**
 * Colonnes du contrat qui décrivent ce rythme, pour les remettre d'accord avec l'agenda après une
 * reprise, un renouvellement ou une prolongation. Le contrat ne garde qu'une heure : celle du
 * premier créneau de la semaine (les autres heures restent lues dans l'agenda à la fois suivante).
 */
export function colonnesDuRythme(rythme: Rythme): { jours_fixe: CleJour[]; durees_seances: number[]; nb_seances_semaine: number; heure_debut: string } | null {
  if (rythme.creneaux.length === 0) return null;
  const tries = trierCreneaux(rythme.creneaux);
  return {
    jours_fixe: tries.map(c => c.jour),
    durees_seances: tries.map(c => c.dureeMinutes),
    nb_seances_semaine: tries.length,
    heure_debut: tries[0].heureDebut,
  };
}

/** Vrai si les colonnes du contrat ne décrivent pas ce rythme (jours, durées ou heure du premier créneau). */
export function contratDiffereDuRythme(contrat: ContratRythme, rythme: Rythme): boolean {
  const cols = colonnesDuRythme(rythme);
  if (!cols) return false;
  const declare = rythmeDuContrat(contrat).creneaux;
  return JSON.stringify(declare.map(c => c.jour)) !== JSON.stringify(cols.jours_fixe)
    || JSON.stringify(declare.map(c => c.dureeMinutes)) !== JSON.stringify(cols.durees_seances)
    || heureCourte(contrat.heureDebut ?? '') !== cols.heure_debut;
}

const NOMS_JOURS: Record<CleJour, string> = {
  lun: 'lundi', mar: 'mardi', mer: 'mercredi', jeu: 'jeudi', ven: 'vendredi', sam: 'samedi', dim: 'dimanche',
};

/** « jeudi 14:00 (45 min), vendredi 10:30 (60 min) » */
export function decrireRythme(rythme: Rythme): string {
  return rythme.creneaux.map(c => `${NOMS_JOURS[c.jour]} ${c.heureDebut.replace(':', 'h')} (${c.dureeMinutes} min)`).join(', ');
}
