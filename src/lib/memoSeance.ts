// Mémo d'une séance : objectif et note écrits par le praticien (colonnes `objectif` et `notes` de seances), jamais
// montrés au bénéficiaire.
//
// Pourquoi ce module (30/12/2026, retour de Pierre : « je ne retrouve plus mes mémos ») : le mémo n'apparaissait qu'à
// l'accueil, pour le tout prochain rendez-vous ; la note « prochaine séance » d'un compte rendu dicté n'était rappelée
// nulle part ; un report la laissait sur l'ancienne séance.

import type { Seance } from '../types';
import type { CompteRenduSeance } from '../types/seance';
import { formatDate } from './agendaCommun';

/** Ligne écrite par l'application lors d'un report : une trace, pas un mémo. */
const TRACE_REPORT = /^Reportée depuis le .*$/;

function sansTraceReport(notes: string | null | undefined): string {
  return (notes ?? '').split('\n').filter(l => !TRACE_REPORT.test(l.trim())).join('\n').trim();
}

/** Note de la séance créée par un report : celle du praticien d'abord, puis l'origine (la dernière seulement). */
export function notesApresReport(seance: Pick<Seance, 'notes' | 'date'>): string {
  return [sansTraceReport(seance.notes), `Reportée depuis le ${formatDate(seance.date)}`].filter(Boolean).join('\n');
}

export interface MemoSeance {
  seanceId: string;
  date: string;
  heure: string;
  statut: Seance['statut'];
  objectif: string;
  note: string;
}

function memoDe(s: Seance): MemoSeance | null {
  const objectif = s.objectif?.trim() ?? '';
  const note = sansTraceReport(s.notes);
  return objectif || note ? { seanceId: s.id, date: s.date, heure: s.heureDebut.slice(0, 5), statut: s.statut, objectif, note } : null;
}

/**
 * Mémos d'un bénéficiaire hors séance `saufId` (déjà affichée), du plus récent au plus ancien. Une séance reportée n'est
 * citée que si son mémo ne se retrouve sur aucune autre : c'est le cas des reports faits avant le 30/12/2026.
 */
export function memosDuBeneficiaire(seances: readonly Seance[], participantId: string, saufId: string | null = null): MemoSeance[] {
  const tous = seances.filter(s => s.participantId === participantId).flatMap(s => memoDe(s) ?? []);
  return tous
    .filter(m => m.seanceId !== saufId)
    .filter(m => m.statut !== 'reportee' || !tous.some(a => a.statut !== 'reportee' && a.objectif === m.objectif && a.note === m.note))
    .sort((a, b) => b.date.localeCompare(a.date) || b.heure.localeCompare(a.heure));
}

export type NoteDictee = Pick<CompteRenduSeance, 'dateSeance' | 'prochaineSeanceNotes'> & { createdAt?: string };

/**
 * Note « prochaine séance » du dernier compte rendu, à rappeler avant `seance`. Elle s'efface seule quand une séance a eu
 * lieu depuis, ou qu'un compte rendu plus récent n'en laisse pas : elle parlait de cette séance-là.
 */
export function noteDicteeAVoir(
  comptesRendus: readonly NoteDictee[],
  seance: Pick<Seance, 'date'>,
  seancesDuBeneficiaire: readonly Pick<Seance, 'date' | 'statut'>[],
): { date: string; texte: string } | null {
  const dernier = comptesRendus
    // Strictement avant : dicté le jour même, il raconte la séance du jour et parle de la suivante.
    .filter(c => c.dateSeance < seance.date)
    .sort((a, b) => b.dateSeance.localeCompare(a.dateSeance) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
  const texte = dernier?.prochaineSeanceNotes?.trim();
  if (!dernier || !texte) return null;
  const faiteDepuis = seancesDuBeneficiaire.some(s => s.statut === 'realisee' && s.date > dernier.dateSeance && s.date < seance.date);
  return faiteDepuis ? null : { date: dernier.dateSeance, texte };
}
