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
// autrement : un créneau (jour et heure) n'est retenu que s'il revient au moins 3 semaines sur les 4
// dernières semaines où le contrat a eu des séances. Une séance déplacée une fois ne compte pas ;
// « cette séance et les suivantes » déplacées du mardi au jeudi depuis 3 semaines font du jeudi le
// nouveau créneau. Un agenda irrégulier (séance placée un jour différent chaque semaine selon la
// tournée) ne donne aucun créneau : le contrat fait foi. Le rythme lu doit aussi être complet (autant
// de créneaux que de séances par semaine réellement pratiquées), sinon le contrat fait foi. Les séances
// annulées comptent (elles étaient prévues), et la lecture ne change jamais la fréquence du contrat. Cette exigence empêche aussi de doubler la
// fréquence : chaque créneau retenu est réellement hebdomadaire (relecture du 21/12/2026, qui avait
// refusé une première règle « 2 fois en 12 semaines » : un jour tournant donnait 3 séances par semaine).
//
// Logique pure (aucun accès réseau), partagée par l'écran (reprise, prolongation) et le serveur
// (api/_lib/renouvellementContrats.ts) : imports relatifs en `.js` (NodeNext).

import { addMinutes, genererDatesSeances, jourDeSemaineCalendaire, lundiDeLaSemaine, CYCLE_SEMAINES } from '../utils/horaires.js';
import type { PeriodiciteContrat } from '../types/index.js';

type CleJour = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';

const ORDRE: CleJour[] = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
/** getUTCDay() → clé : 0 = dimanche. */
const PAR_INDICE_JS: CleJour[] = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

/** Semaines de cycle observées : les 4 dernières où le contrat a eu au moins une séance (vacances sautées). */
const SEMAINES_OBSERVEES = 4;
/** Présence exigée d'un créneau sur ces semaines : 3 sur 4 tolère une seule exception (séance déplacée, absence). */
const PRESENCES_MIN = 3;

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
  /** Peut manquer en base (seances.duree_minutes sans NOT NULL) : relue alors dans heureFin. */
  dureeMinutes: number | null | undefined;
  heureFin?: string | null;
  statut: string;
  type: string;
}

/** Ce que la déduction lit d'un contrat (forme commune au front et au serveur). */
export interface ContratRythme {
  dateDebut: string;
  joursFixe: string[];
  dureesSeances: number[];
  heureDebut: string | null;
  /** Heure de chaque jour (contrats.heures_seances, 23/12/2026) ; absent = heureDebut pour tous. */
  heuresSeances?: readonly string[] | null;
  dureeMinutes?: number;
  periodicite?: PeriodiciteContrat | null;
  /** Séances par semaine de cycle déclarées : référence de fréquence quand joursFixe est vide (anciens contrats). */
  nbSeancesSemaine?: number | null;
}

/** « 9:30:00 » ou « 09:30 » → « 09:30 » ; '' si illisible. */
function heureCourte(h: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(h ?? '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

function minutes(h: string): number {
  return Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
}

/** Durée connue d'une séance (colonne, sinon heure de fin − heure de début), ou null. */
function dureeDe(s: SeanceRythme, heureDebut: string): number | null {
  if (typeof s.dureeMinutes === 'number' && s.dureeMinutes > 0) return s.dureeMinutes;
  const fin = heureCourte(s.heureFin);
  if (fin && heureDebut) {
    const d = minutes(fin) - minutes(heureDebut);
    if (d > 0) return d;
  }
  return null;
}

/** Nombre de séances le plus fréquent par semaine observée ; à égalité, le plus grand. */
function frequenceHabituelle(comptes: number[]): number {
  const compte = new Map<number, number>();
  for (const c of comptes) compte.set(c, (compte.get(c) ?? 0) + 1);
  let meilleure = 0, vue = 0;
  for (const [valeur, n] of compte) {
    if (n > vue || (n === vue && valeur > meilleure)) { meilleure = valeur; vue = n; }
  }
  return meilleure;
}

/** Valeur la plus fréquente ; à égalité, la plus récente (les tableaux sont dans l'ordre des dates). */
function plusFrequente(valeurs: number[]): number | undefined {
  const compte = new Map<number, number>();
  let meilleure: number | undefined;
  for (const v of valeurs) {
    const n = (compte.get(v) ?? 0) + 1;
    compte.set(v, n);
    if (meilleure === undefined || n >= (compte.get(meilleure) ?? 0)) meilleure = v;
  }
  return meilleure;
}

function trierCreneaux(creneaux: Creneau[]): Creneau[] {
  return [...creneaux].sort((a, b) => ORDRE.indexOf(a.jour) - ORDRE.indexOf(b.jour) || a.heureDebut.localeCompare(b.heureDebut));
}

/**
 * Rythme déclaré sur le contrat : jours_fixe[i] va avec durees_seances[i] et heures_seances[i], du lundi au dimanche.
 * Des heures qui ne vont plus avec les jours ou avec heure_debut (écrits par une ancienne version de l'application
 * encore ouverte) sont ignorées : l'heure unique fait foi, comme avant.
 */
export function rythmeDuContrat(contrat: ContratRythme): Rythme {
  const jours = [...new Set(contrat.joursFixe)]
    .filter((j): j is CleJour => (ORDRE as string[]).includes(j))
    .sort((a, b) => ORDRE.indexOf(a) - ORDRE.indexOf(b));
  const heure = heureCourte(contrat.heureDebut ?? '') || '08:00';
  const heures = (contrat.heuresSeances ?? []).map(heureCourte);
  const parJour = heures.length === jours.length && heures[0] === heure && heures.every(Boolean);
  return {
    source: 'contrat',
    creneaux: jours.map((jour, i) => ({
      jour,
      heureDebut: parJour ? heures[i] : heure,
      dureeMinutes: contrat.dureesSeances[i] ?? contrat.dureesSeances[0] ?? contrat.dureeMinutes ?? 45,
      ancrage: contrat.dateDebut,
    })),
  };
}

/**
 * Rythme réellement pratiqué avant `avant` (exclu), lu dans les séances du contrat, ou à défaut
 * celui du contrat. `seances` : les séances de CE contrat (les autres sont ignorées par l'appelant).
 * Jamais un autre nombre de séances par semaine que celui du contrat (s'il a des jours).
 *
 * Sont lues les séances de type « séance », annulées comprises, (un bilan posé sur la séance habituelle
 * garde ce type) des 4 dernières semaines de cycle où le contrat en a eu. Un créneau (jour, heure)
 * est retenu s'il est présent au moins 3 de ces 4 semaines ; sa durée est la plus fréquente parmi
 * ses séances (relue dans l'heure de fin si la colonne est vide, sinon celle du contrat). Pour un
 * même jour, le créneau le plus récent l'emporte. Si l'agenda n'a pas encore 4 semaines de séances,
 * ou si aucun créneau n'est régulier, le contrat fait foi.
 */
export function deduireRythme(params: { contrat: ContratRythme; seances: SeanceRythme[]; avant: string }): Rythme {
  const { contrat, seances, avant } = params;
  const cycle = CYCLE_SEMAINES[contrat.periodicite ?? 'semaine'] ?? 1;
  const declare = rythmeDuContrat(contrat);

  // Les séances ANNULÉES comptent : elles étaient prévues à ce créneau. Les ignorer faisait perdre un
  // créneau annulé plusieurs semaines de suite (maladie, cure) et baissait la fréquence du contrat
  // (troisième relecture du 21/12/2026).
  const utiles = seances
    .filter(s => s.type === 'seance' && s.date < avant && heureCourte(s.heureDebut) !== '')
    .sort((a, b) => a.date.localeCompare(b.date));
  if (utiles.length === 0) return declare;

  // Semaine de cycle : lundi de la semaine, regroupé par paquets de `cycle` semaines.
  const semaineDe = (date: string) => Math.floor(Math.round((Date.parse(`${lundiDeLaSemaine(date)}T00:00:00Z`) / 86_400_000) / 7) / cycle);
  const semainesActives = [...new Set(utiles.map(s => semaineDe(s.date)))].sort((a, b) => a - b);
  if (semainesActives.length < SEMAINES_OBSERVEES) return declare;
  const observees = new Set(semainesActives.slice(-SEMAINES_OBSERVEES));

  const groupes = new Map<string, { jour: CleJour; heureDebut: string; semaines: Set<number>; durees: number[]; derniere: string }>();
  for (const s of utiles) {
    const sem = semaineDe(s.date);
    if (!observees.has(sem)) continue;
    const jour = PAR_INDICE_JS[jourDeSemaineCalendaire(s.date)];
    const heureDebut = heureCourte(s.heureDebut);
    const cle = `${jour}|${heureDebut}`;
    const g = groupes.get(cle) ?? { jour, heureDebut, semaines: new Set<number>(), durees: [], derniere: s.date };
    g.semaines.add(sem);
    const d = dureeDe(s, heureDebut);
    if (d !== null) g.durees.push(d);
    if (s.date > g.derniere) g.derniere = s.date;
    groupes.set(cle, g);
  }

  const parJour = new Map<CleJour, { jour: CleJour; heureDebut: string; semaines: Set<number>; durees: number[]; derniere: string }>();
  for (const g of groupes.values()) {
    if (g.semaines.size < PRESENCES_MIN) continue;
    const actuel = parJour.get(g.jour);
    if (!actuel || g.derniere > actuel.derniere) parJour.set(g.jour, g);
  }
  if (parJour.size === 0) return declare;

  // Le rythme lu doit être COMPLET : autant de créneaux que de séances par semaine réellement
  // pratiquées. Sinon (2 séances par semaine dont une seule à jour et heure fixes), il ferait passer
  // le contrat à 1 séance par semaine, reconduite chaque année par le cron (seconde relecture du
  // 21/12/2026). Dans le doute, le contrat fait foi.
  const parSemaine = new Map<number, number>();
  for (const s of utiles) {
    const sem = semaineDe(s.date);
    if (observees.has(sem)) parSemaine.set(sem, (parSemaine.get(sem) ?? 0) + 1);
  }
  if (parJour.size !== frequenceHabituelle([...parSemaine.values()])) return declare;
  // Garde-fou : la lecture de l'agenda ne change JAMAIS le nombre de séances par semaine prévu au
  // contrat, ni à la baisse (créneau annulé plusieurs semaines) ni à la hausse (séances reportées :
  // l'originale « reportée » et sa remplaçante comptent toutes deux). Elle ne corrige que les jours,
  // heures et durées ; changer la fréquence reste une décision du praticien (relectures du 21/12/2026).
  // Ancien contrat sans jours : la référence est nb_seances_semaine (cinquième relecture du 21/12/2026).
  const frequenceContrat = declare.creneaux.length > 0 ? declare.creneaux.length : (contrat.nbSeancesSemaine ?? 0);
  if (frequenceContrat > 0 && parJour.size !== frequenceContrat) return declare;

  const dureeParDefaut = (jour: CleJour) =>
    declare.creneaux.find(c => c.jour === jour)?.dureeMinutes ?? declare.creneaux[0]?.dureeMinutes ?? contrat.dureeMinutes ?? 45;
  return {
    source: 'agenda',
    creneaux: trierCreneaux([...parJour.values()].map(g => ({
      jour: g.jour,
      heureDebut: g.heureDebut,
      dureeMinutes: plusFrequente(g.durees) ?? dureeParDefaut(g.jour),
      ancrage: g.derniere,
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

/** Heures du lundi au dimanche, ou null si c'est la même chaque jour. */
export const heuresParJour = (heures: readonly string[]): string[] | null => (new Set(heures).size > 1 ? [...heures] : null);

/**
 * Colonnes du contrat qui décrivent ce rythme, pour les remettre d'accord avec l'agenda après une
 * reprise, un renouvellement ou une prolongation. heures_seances reste vide quand l'heure est la même chaque jour :
 * heure_debut (premier créneau de la semaine) suffit.
 */
export function colonnesDuRythme(rythme: Rythme): { jours_fixe: CleJour[]; durees_seances: number[]; nb_seances_semaine: number; heure_debut: string; heures_seances: string[] | null; duree_minutes: number } | null {
  if (rythme.creneaux.length === 0) return null;
  const tries = trierCreneaux(rythme.creneaux);
  return {
    jours_fixe: tries.map(c => c.jour),
    durees_seances: tries.map(c => c.dureeMinutes),
    nb_seances_semaine: tries.length,
    heure_debut: tries[0].heureDebut,
    heures_seances: heuresParJour(tries.map(c => c.heureDebut)),
    duree_minutes: tries[0].dureeMinutes,
  };
}

/** Vrai si les colonnes du contrat ne décrivent pas ce rythme (jours, durées ou heures). */
export function contratDiffereDuRythme(contrat: ContratRythme, rythme: Rythme): boolean {
  const cols = colonnesDuRythme(rythme);
  if (!cols) return false;
  const declare = rythmeDuContrat(contrat).creneaux;
  return JSON.stringify(declare.map(c => c.jour)) !== JSON.stringify(cols.jours_fixe)
    || JSON.stringify(declare.map(c => c.dureeMinutes)) !== JSON.stringify(cols.durees_seances)
    || heureCourte(contrat.heureDebut ?? '') !== cols.heure_debut
    || JSON.stringify(declare.map(c => c.heureDebut)) !== JSON.stringify(trierCreneaux(rythme.creneaux).map(c => c.heureDebut));
}

const NOMS_JOURS: Record<CleJour, string> = {
  lun: 'lundi', mar: 'mardi', mer: 'mercredi', jeu: 'jeudi', ven: 'vendredi', sam: 'samedi', dim: 'dimanche',
};

/** « jeudi 14:00 (45 min), vendredi 10:30 (60 min) » */
export function decrireRythme(rythme: Rythme): string {
  return rythme.creneaux.map(c => `${NOMS_JOURS[c.jour]} ${c.heureDebut.replace(':', 'h')} (${c.dureeMinutes} min)`).join(', ');
}
