// Calculs du portail structure (src/pages/PortailStructure.tsx), isolés ici pour être testés.
//
// Audit du 02/12/2026 (cas réel d'une association, retours de Pierre) : la saisie côté praticien
// était juste (bénéficiaires rattachés, cours clôturés, présences validées, bilans initiaux saisis),
// mais le portail
//   - ignorait les cours collectifs : il ne lisait que les séances individuelles, d'où « 0 séance
//     réalisée » pour une structure suivie uniquement en collectif ;
//   - calculait un « taux de présence » inventé : séances réalisées ÷ (bénéficiaires × 4) ;
//   - affichait « Aucun bilan réalisé » sur la fiche d'un bénéficiaire qui n'avait qu'un bilan, et une
//     « progression » ou un statut « Stable » sans point de comparaison ;
//   - appliquait sa propre règle de rappel (90 jours) au lieu de celle de tout Horizon (echeanceBilan).
// Aucune donnée nouvelle n'est demandée à la structure ni au praticien : tout vient de ce qui est déjà
// saisi.

import type { Seance, SuiviBilans } from '../types';
import { echeanceBilan, type ContexteBilan } from './tableauDeBord';
import { tendanceGenerale, type BilanPortail } from './profilPortail';

// ── Bilans ────────────────────────────────────────────────────────────────────────────────────
// Le portail reçoit, par bilan, un niveau par repère (src/lib/profilPortail.ts), jamais de mesure.
// Le « score de forme » sur 100 (plafonds arbitraires) est retiré le 02/12/2026.

/** Premier et dernier bilan, du plus ancien au plus récent. `dernier` vaut null s'il n'y en a qu'un. */
export function bilansReperes<B extends Pick<BilanPortail, 'date'>>(bilans: readonly B[]): { initial: B | null; dernier: B | null } {
  const tries = [...bilans].sort((a, b) => a.date.localeCompare(b.date));
  const initial = tries[0] ?? null;
  const dernier = tries.length > 1 ? tries[tries.length - 1] : null;
  return { initial, dernier };
}

/** Ton d'un statut : la page en tire la couleur et l'icône. */
export type TonStatut = 'vigilance' | 'positif' | 'neutre';
interface Statut { ton: TonStatut; label: string }

// ── Rappel de bilan : la règle de tout Horizon ──────────────────────────────────────────────────

export interface ReglageBilansPortail { suivi: SuiviBilans; frequenceMois?: number; datePonctuel?: string }

/**
 * Contexte de echeanceBilan côté portail : archivage, suivi réglé sur la fiche, bilan déjà planifié
 * dans l'agenda. Pas d'état « à saisir » : c'est une tâche du praticien, pas une information pour la
 * structure (un bilan fait mais pas encore saisi reste « à faire » vu de la structure, qui n'en a pas
 * les résultats).
 */
export function contexteBilanPortail(
  archive: boolean | undefined,
  reglage: ReglageBilansPortail | undefined,
  bilansPlanifies: readonly string[],
  aujourdhui: string,
): ContexteBilan {
  const prochain = bilansPlanifies.filter(d => d >= aujourdhui).sort()[0] ?? null;
  return { archive, ...reglage, prochainPlanifie: prochain };
}

/**
 * Statut d'un bénéficiaire suivi. Un seul bilan : « Bilan initial réalisé », jamais une progression
 * ni un « stable » sans point de comparaison. Deux bilans ou plus : la tendance des repères.
 */
export function statutBeneficiaire(bilans: readonly BilanPortail[], aujourdhui: string, contexte: ContexteBilan): Statut {
  const e = echeanceBilan(bilans, aujourdhui, contexte);
  if (e.etat === 'initial') return { ton: 'vigilance', label: 'Bilan initial à faire' };
  if (e.etat === 'retard') return { ton: 'vigilance', label: 'Bilan à faire' };
  const { initial, dernier } = bilansReperes(bilans);
  if (!initial) return { ton: 'neutre', label: 'Pas encore de bilan' };
  if (!dernier) return { ton: 'neutre', label: 'Bilan initial réalisé' };
  const t = tendanceGenerale(initial.profil, dernier.profil);
  if (t === 'progression') return { ton: 'positif', label: 'En progression' };
  if (t === 'vigilance') return { ton: 'vigilance', label: 'À surveiller' };
  if (t === 'stable') return { ton: 'neutre', label: 'Stable' };
  return { ton: 'neutre', label: 'Bilan de suivi réalisé' };
}

/** « À faire » au sens du résumé : bilan initial ou bilan en retard (même règle que l'accueil). */
export function bilanEstAFaire(bilans: readonly Pick<BilanPortail, 'date'>[], aujourdhui: string, contexte: ContexteBilan): boolean {
  const { etat } = echeanceBilan(bilans, aujourdhui, contexte);
  return etat === 'initial' || etat === 'retard';
}

/** Une ligne sur le prochain bilan, ou null quand aucun n'est prévu. */
export function libelleProchainBilan(bilans: readonly Pick<BilanPortail, 'date'>[], aujourdhui: string, contexte: ContexteBilan): string | null {
  const e = echeanceBilan(bilans, aujourdhui, contexte);
  switch (e.etat) {
    case 'planifie':
    case 'a_jour':
    case 'bientot': return `Prochain bilan ${e.libelle.charAt(0).toLowerCase()}${e.libelle.slice(1)}`;
    case 'retard': return 'Prochain bilan : à faire';
    case 'initial': return 'Bilan initial : à faire';
    default: return null;
  }
}

// ── Séances et présences ───────────────────────────────────────────────────────────────────────

export type StatutCours = 'planifie' | 'realise' | 'annule';
export type StatutPresence = 'present' | 'absent' | 'excuse';

/** Cours collectif de la structure, tel que l'envoie api/structure/data.ts (colonnes fermées). */
export interface CoursPortail { id: string; date: string; statut: StatutCours; titre?: string; heureDebut?: string; dureeMinutes?: number }
/** Inscription d'un bénéficiaire rattaché à un cours de la structure (ni notes ni ressentis). */
export interface PresencePortail { coursId: string; participantId: string; statutPresence: StatutPresence }

type SeancePortail = Pick<Seance, 'id' | 'participantId' | 'date' | 'statut' | 'absenceSignaleeLe'> & Partial<Pick<Seance, 'heureDebut' | 'dureeMinutes'>>;

export type EtatSuivi = 'present' | 'absent' | 'excuse' | 'prevu' | 'annule';
interface EntreeSuivi { date: string; nature: 'individuelle' | 'collective'; etat: EtatSuivi }

/**
 * Tout ce qu'a suivi (ou devait suivre) un bénéficiaire : ses séances individuelles et ses cours
 * collectifs. Séance individuelle annulée : « excusé » si le bénéficiaire a signalé son absence,
 * sinon « annulé » (annulation du praticien, qui ne compte pas comme une absence).
 */
export function entreesSuivi(
  participantId: string,
  seances: readonly SeancePortail[],
  cours: readonly CoursPortail[],
  presences: readonly PresencePortail[],
): EntreeSuivi[] {
  const entrees: EntreeSuivi[] = [];
  for (const s of seances) {
    if (s.participantId !== participantId) continue;
    const etat: EtatSuivi = s.statut === 'realisee' ? 'present'
      : s.statut === 'planifiee' ? 'prevu'
      : s.absenceSignaleeLe ? 'excuse' : 'annule';
    entrees.push({ date: s.date, nature: 'individuelle', etat });
  }
  const coursParId = new Map(cours.map(c => [c.id, c]));
  for (const p of presences) {
    if (p.participantId !== participantId) continue;
    const c = coursParId.get(p.coursId);
    if (!c) continue;
    const etat: EtatSuivi = c.statut === 'realise' ? p.statutPresence : c.statut === 'planifie' ? 'prevu' : 'annule';
    entrees.push({ date: c.date, nature: 'collective', etat });
  }
  return entrees.sort((a, b) => b.date.localeCompare(a.date));
}

/** Présences ÷ (présences + absences + excusés), en %. Null s'il n'y a encore rien à compter. */
export function tauxPresence(entrees: readonly EntreeSuivi[]): number | null {
  let presents = 0, attendus = 0;
  for (const e of entrees) {
    if (e.etat === 'present') { presents++; attendus++; }
    else if (e.etat === 'absent' || e.etat === 'excuse') attendus++;
  }
  return attendus > 0 ? Math.round((presents / attendus) * 100) : null;
}

type LigneSeance =
  | { cle: string; date: string; nature: 'individuelle'; participantId: string }
  | { cle: string; date: string; nature: 'collective'; titre: string; presents: number; inscrits: number };

/**
 * Séances réalisées d'un mois (AAAA-MM, ou '' pour toutes) pour la structure : chaque séance individuelle réalisée d'un
 * bénéficiaire rattaché, et chaque cours collectif réalisé, compté une fois quel que soit le nombre
 * de présents (même unité que la facturation de la structure, src/lib/coursCollectifs.ts).
 */
export function seancesRealiseesDuMois(
  mois: string,
  seances: readonly SeancePortail[],
  cours: readonly CoursPortail[],
  presences: readonly PresencePortail[],
): LigneSeance[] {
  const lignes: LigneSeance[] = [];
  for (const s of seances) {
    if (s.statut === 'realisee' && s.date.startsWith(mois)) {
      lignes.push({ cle: `s-${s.id}`, date: s.date, nature: 'individuelle', participantId: s.participantId });
    }
  }
  for (const c of cours) {
    if (c.statut !== 'realise' || !c.date.startsWith(mois)) continue;
    const inscrits = presences.filter(p => p.coursId === c.id);
    lignes.push({
      cle: `c-${c.id}`, date: c.date, nature: 'collective', titre: c.titre?.trim() || 'Séance collective',
      presents: inscrits.filter(p => p.statutPresence === 'present').length,
      inscrits: inscrits.length,
    });
  }
  return lignes.sort((a, b) => b.date.localeCompare(a.date));
}

/** Résumé d'un mois : séances réalisées, bénéficiaires venus au moins une fois, taux de présence. */
export function resumeMois(
  mois: string,
  participantIds: readonly string[],
  seances: readonly SeancePortail[],
  cours: readonly CoursPortail[],
  presences: readonly PresencePortail[],
): { seancesRealisees: number; beneficiairesPresents: number; taux: number | null } {
  const duMois = participantIds.map(id => entreesSuivi(id, seances, cours, presences).filter(e => e.date.startsWith(mois)));
  return {
    seancesRealisees: seancesRealiseesDuMois(mois, seances, cours, presences).length,
    beneficiairesPresents: duMois.filter(es => es.some(e => e.etat === 'present')).length,
    taux: tauxPresence(duMois.flat()),
  };
}

/** Date civile AAAA-MM-JJ d'un objet Date, à l'heure locale (toISOString passe en UTC et recule d'un jour la nuit). */
export function jourLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type SeanceAVenir =
  | { cle: string; date: string; heure: string; dureeMinutes: number | null; nature: 'collective'; titre: string; inscrits: number }
  | { cle: string; date: string; heure: string; dureeMinutes: number | null; nature: 'individuelle'; participantId: string };

/**
 * Prochaines séances, de la plus proche à la plus lointaine : cours de la structure encore
 * planifiés et séances individuelles planifiées des bénéficiaires rattachés, à partir d'aujourd'hui.
 * `participantId` : celles d'un seul bénéficiaire (ses cours, par ses inscriptions).
 */
export function seancesAVenir(
  aujourdhui: string,
  seances: readonly SeancePortail[],
  cours: readonly CoursPortail[],
  presences: readonly PresencePortail[],
  participantId?: string,
): SeanceAVenir[] {
  const liste: SeanceAVenir[] = [];
  for (const c of cours) {
    if (c.statut !== 'planifie' || c.date < aujourdhui) continue;
    const inscrits = presences.filter(p => p.coursId === c.id);
    if (participantId && !inscrits.some(p => p.participantId === participantId)) continue;
    liste.push({
      cle: `c-${c.id}`, date: c.date, heure: (c.heureDebut ?? '').slice(0, 5), dureeMinutes: c.dureeMinutes ?? null,
      nature: 'collective', titre: c.titre?.trim() || 'Séance collective', inscrits: inscrits.length,
    });
  }
  for (const s of seances) {
    if (s.statut !== 'planifiee' || s.date < aujourdhui) continue;
    if (participantId && s.participantId !== participantId) continue;
    liste.push({
      cle: `s-${s.id}`, date: s.date, heure: (s.heureDebut ?? '').slice(0, 5), dureeMinutes: s.dureeMinutes ?? null,
      nature: 'individuelle', participantId: s.participantId,
    });
  }
  return liste.sort((a, b) => a.date.localeCompare(b.date) || a.heure.localeCompare(b.heure));
}
