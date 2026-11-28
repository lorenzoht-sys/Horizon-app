import { addMonths, format } from 'date-fns';
import type { Seance } from '../types';
import { ajouterJoursCalendaires, lundiDeLaSemaine, trouverSerieRecurrente } from '../utils/horaires';

// Programmation automatique des bilans (chantier 15) : logique pure, sans Supabase ni React, pour
// que la règle de calcul des dates soit testée à part (bilansAuto.test.ts).
//
// Règle : à partir du DERNIER bilan connu du bénéficiaire (séance de type bilan non annulée, ou date
// d'un bilan déjà saisi dans sa fiche), on prévoit un bilan tous les N mois, jusqu'à HORIZON_MOIS
// après aujourd'hui. Chaque date est calculée depuis la référence (référence + k × N mois), jamais en
// ajoutant N mois à la date précédente : sinon un 31 janvier devient 28 février puis 28 mai et la
// série dérive.

const HORIZON_MOIS = 12;
export const FREQUENCES_BILAN_MOIS = [1, 2, 3, 4, 6, 12] as const;

const estBilanParType = (s: Seance) => s.type === 'bilan' || s.type === 'bilan_initial';
const estVivante = (s: Seance) => s.statut !== 'annulee' && s.statut !== 'reportee';

function parseJour(date: string): Date {
  return new Date(`${date}T12:00:00`);
}

/** Dernier bilan connu : max entre les séances « bilan » vivantes et les dates de bilans saisis. */
export function referenceBilan(
  seances: Seance[],
  participantId: string,
  datesBilansSaisis: string[] = [],
  categorieBilanId?: string,
): { date: string; heureDebut: string | null; dureeMinutes: number | null } | null {
  const bilans = seances
    .filter(s => s.participantId === participantId && estSeanceDeBilan(s, categorieBilanId) && estVivante(s))
    .sort((a, b) => a.date.localeCompare(b.date));
  const derniere = bilans[bilans.length - 1];
  const derniereSaisie = [...datesBilansSaisis].sort().pop();

  if (derniere && (!derniereSaisie || derniere.date >= derniereSaisie)) {
    return { date: derniere.date, heureDebut: derniere.heureDebut, dureeMinutes: derniere.dureeMinutes };
  }
  if (derniereSaisie) return { date: derniereSaisie, heureDebut: null, dureeMinutes: null };
  return null;
}

/**
 * Dates des bilans à prévoir, strictement après la référence et à partir d'aujourd'hui, dans
 * l'horizon. Triées. Les dates où un bilan vivant existe déjà sont écartées (idempotent).
 */
export function datesBilansAPrevoir(params: {
  reference: string;
  frequenceMois: number;
  aujourdhui: string;
  datesExistantes?: string[];
  horizonMois?: number;
}): string[] {
  const { reference, frequenceMois, aujourdhui, datesExistantes = [], horizonMois = HORIZON_MOIS } = params;
  if (!Number.isInteger(frequenceMois) || frequenceMois < 1) return [];
  const base = parseJour(reference);
  const limite = format(addMonths(parseJour(aujourdhui), horizonMois), 'yyyy-MM-dd');
  const deja = new Set(datesExistantes);
  const dates: string[] = [];
  for (let k = 1; k <= 240; k++) {
    const d = format(addMonths(base, k * frequenceMois), 'yyyy-MM-dd');
    if (d > limite) break;
    if (d < aujourdhui || deja.has(d)) continue;
    dates.push(d);
  }
  return dates;
}

// placerBilans (création d'un rendez-vous de bilan à part, décalé par pas de 30 min) a été retiré le
// 28/11/2026 : le bilan prend désormais la place de la séance habituelle (voir plus bas).

/**
 * Séances « bilan automatique » encore à venir et planifiées d'un bénéficiaire : celles qu'on retire
 * (rendez-vous à part) ou qu'on remet en séance (séance habituelle) quand l'option est désactivée ou
 * la fréquence changée. Une séance posée automatiquement puis
 * déplacée à la main perd son marqueur (useAgenda.modifierSeance) et n'est donc jamais retirée.
 */
export function bilansAutoARetirer(seances: Seance[], participantId: string, aujourdhui: string): Seance[] {
  return seances.filter(s =>
    s.participantId === participantId && s.bilanAuto === true && s.statut === 'planifiee' && s.date >= aujourdhui,
  );
}

// ── Bilan placé sur la séance habituelle (retour de Pierre, 28/11/2026) ──────
// « Je ne vais pas intervenir deux fois dans la même semaine parce qu'un bilan est prévu. » Le bilan
// ne crée plus de rendez-vous : il transforme la séance habituelle de la semaine visée. Décision de
// Lorenzo (28/11/2026) : cette séance reste FACTURÉE comme avant, quel que soit le réglage
// « facturer les bilans » du contrat. Elle garde donc son type « seance » (la facturation ne lit que
// le type, voir supabase/migrations/20261022100000_facture_presentation.sql) et reçoit seulement la
// catégorie « Bilan » du praticien (violet dans l'agenda) et le marqueur bilanAuto. Ni date, ni
// horaire, ni contrat ne changent, et aucune autre occurrence de la série n'est touchée.

/** Une séance compte comme bilan : type bilan, ou séance habituelle passée dans la catégorie « Bilan ». */
export function estSeanceDeBilan(s: Seance, categorieBilanId?: string): boolean {
  return estBilanParType(s) || (!!categorieBilanId && s.type === 'seance' && s.categorieId === categorieBilanId);
}

/** Séance habituelle transformée en bilan : elle n'est jamais supprimée, seulement remise en séance. */
export function estSeanceTransformeeEnBilan(s: Seance, categorieBilanId?: string): boolean {
  return s.type === 'seance' && !!s.contratId && !!categorieBilanId && s.categorieId === categorieBilanId;
}

function ecartJours(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/** Séances habituelles encore à venir qu'on peut transformer en bilan (planifiées, liées à un contrat). */
function seancesHabituellesCandidates(seances: Seance[], participantId: string, aujourdhui: string, categorieBilanId?: string): Seance[] {
  return seances
    .filter(s => s.participantId === participantId && s.type === 'seance' && s.statut === 'planifiee'
      && !!s.contratId && s.date >= aujourdhui && !estSeanceDeBilan(s, categorieBilanId))
    .sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut));
}

/** Autres séances habituelles sur lesquelles déplacer un bilan : deux semaines au plus de part et d'autre. */
export function seancesPourDeplacerLeBilan(seances: Seance[], bilan: Seance, aujourdhui: string, categorieBilanId?: string): Seance[] {
  return seancesHabituellesCandidates(seances, bilan.participantId, aujourdhui, categorieBilanId)
    .filter(s => ecartJours(s.date, bilan.date) <= 14);
}

/**
 * Pour chaque date de bilan prévue, la séance habituelle de la même semaine (lundi → dimanche) la plus
 * proche de cette date. `sansSeance` = semaines sans séance habituelle : rien n'est créé, le praticien
 * choisit lui-même une date. Une semaine qui a déjà un bilan (quel qu'il soit) est ignorée, pour qu'un
 * bénéficiaire suivi deux fois par semaine n'ait jamais deux bilans la même semaine.
 */
export function choisirSeancesATransformer(params: {
  dates: string[];
  seances: Seance[];
  participantId: string;
  aujourdhui: string;
  categorieBilanId?: string;
}): { aTransformer: { dateVisee: string; seance: Seance }[]; sansSeance: string[] } {
  const { dates, seances, participantId, aujourdhui, categorieBilanId } = params;
  const candidates = seancesHabituellesCandidates(seances, participantId, aujourdhui, categorieBilanId);
  const semainesAvecBilan = new Set(seances
    .filter(s => s.participantId === participantId && estVivante(s) && estSeanceDeBilan(s, categorieBilanId))
    .map(s => lundiDeLaSemaine(s.date)));
  const prises = new Set<string>();
  const aTransformer: { dateVisee: string; seance: Seance }[] = [];
  const sansSeance: string[] = [];

  for (const date of dates) {
    const lundi = lundiDeLaSemaine(date);
    if (semainesAvecBilan.has(lundi)) continue;
    const dimanche = ajouterJoursCalendaires(lundi, 6);
    const choix = candidates
      .filter(s => !prises.has(s.id) && s.date >= lundi && s.date <= dimanche)
      .sort((a, b) => ecartJours(a.date, date) - ecartJours(b.date, date) || a.date.localeCompare(b.date))[0];
    if (!choix) { sansSeance.push(date); continue; }
    prises.add(choix.id);
    semainesAvecBilan.add(lundi);
    aTransformer.push({ dateVisee: date, seance: choix });
  }
  return { aTransformer, sansSeance };
}

/** Champs à écrire sur LA séance transformée. Rien d'autre : date, horaire, contrat et type restent. */
export function majTransformerEnBilan(categorieBilanId: string): Pick<Seance, 'categorieId' | 'bilanAuto'> {
  return { categorieId: categorieBilanId, bilanAuto: true };
}

/**
 * Champs pour remettre une séance transformée en séance habituelle : elle reprend la catégorie la plus
 * fréquente des autres occurrences de sa série (la sienne avant transformation n'est pas conservée en
 * base), ou aucune catégorie.
 */
export function majRemettreEnSeance(seance: Seance, seances: Seance[], categorieBilanId?: string): Pick<Seance, 'categorieId' | 'bilanAuto'> {
  const compte = new Map<string, number>();
  for (const s of trouverSerieRecurrente(seances, seance)) {
    if (s.id === seance.id || !s.categorieId || s.categorieId === categorieBilanId) continue;
    compte.set(s.categorieId, (compte.get(s.categorieId) ?? 0) + 1);
  }
  const categorieId = [...compte.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return { categorieId, bilanAuto: false };
}
