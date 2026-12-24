// Lecture du suivi d'un bénéficiaire côté praticien : séances réalisées,
// assiduité, ressentis après séance, appareils abonnés aux rappels.
//
// ── Pourquoi ce module (2026-11-10, fiabilisation lot 2) ────────────────
// Ces requêtes vivaient dans les pages (Dashboard, ParticipantProfile), en
// partie dupliquées. Les regrouper ici a deux effets : la règle « ressentis
// préoccupants » n'existe plus qu'à un endroit, testé ; et pour la migration
// HDS, changer de source de données se fait ici, pas dans des écrans de
// 2 000 lignes. Les pages ne gardent que l'affichage.
import { supabase } from './supabase';
import { enLots } from './lots';
import type { RaisonExercice, RaisonSeance } from './raisonsPatient';
import { douleurDeLaSeance, type DouleurSignalee, type RemarqueExercice } from './douleurSignalee';

export interface RetourSeance {
  id: string;
  date: string;
  /** Séance dont il parle ; absente des anciens ressentis. */
  seancePatientId?: string | null;
  borgRpe: number;
  bienEtre: number;
}

export interface SeancePatientStat {
  id: string;
  seanceId: string;
  programmeId: string;
  dateSeance: string;
  statut: string;
  /** Pourquoi elle n'a pas été faite (statut « non_realisee »). */
  raison: RaisonSeance | null;
  commentairePatient: string | null;
  dureeMinutes: number | null;
  nbRealises: number;
  nbTotal: number;
  /** Ce que le bénéficiaire a écrit sur ses exercices. */
  remarques: RemarqueExercice[];
}

interface ExerciceRealise {
  seance_patient_id: string;
  realise: boolean;
  commentaire: string | null;
  raison: RaisonExercice | null;
  programme_exercices: { nom: string } | null;
}

const COLONNES_EXERCICE_REALISE = 'seance_patient_id, realise, commentaire, raison, programme_exercices(nom)';

function versRemarques(exercices: readonly Omit<ExerciceRealise, 'seance_patient_id'>[]): RemarqueExercice[] {
  return exercices.flatMap(e => (e.commentaire?.trim() || e.raison
    ? [{ exercice: e.programme_exercices?.nom ?? 'Exercice', realise: e.realise, raison: e.raison, texte: e.commentaire?.trim() ?? '' }]
    : []));
}

/**
 * Règle d'alerte « à surveiller » : sur les 3 derniers retours (du plus
 * récent au plus ancien), effort toujours ≥ 8 (Borg) OU bien-être toujours
 * ≥ 4 (fatigué / épuisé). Moins de 3 retours : pas d'alerte.
 */
export function ressentisPreoccupants(retours: readonly { borgRpe: number; bienEtre: number }[]): boolean {
  if (retours.length < 3) return false;
  const last3 = retours.slice(0, 3);
  return last3.every(r => r.borgRpe >= 8) || last3.every(r => r.bienEtre >= 4);
}

// Par lots : la liste d'identifiants part dans l'URL, PostgREST refuse la
// requête (400) quand elle devient trop longue.
async function chargerExercicesRealises(seancePatientIds: string[]): Promise<ExerciceRealise[]> {
  if (seancePatientIds.length === 0) return [];
  const client = supabase;
  const reponses = await Promise.all(enLots(seancePatientIds).map(lot => client
    .from('exercices_realises')
    .select(COLONNES_EXERCICE_REALISE)
    .in('seance_patient_id', lot)));
  return reponses.flatMap(r => (r.data ?? []) as unknown as ExerciceRealise[]);
}

/** Ressentis récents de plusieurs bénéficiaires, du plus récent au plus ancien pour chacun. */
export async function chargerRetoursParBeneficiaire(
  participantIds: string[],
): Promise<Record<string, { borgRpe: number; bienEtre: number }[]>> {
  if (participantIds.length === 0) return {};
  const client = supabase;
  // Chaque bénéficiaire est dans un seul lot : l'ordre par date de ses
  // retours est conservé.
  const reponses = await Promise.all(enLots(participantIds).map(lot => client
    .from('retours_seance')
    .select('participant_id, borg_rpe, bien_etre')
    .in('participant_id', lot)
    .order('date', { ascending: false })));
  const parBeneficiaire: Record<string, { borgRpe: number; bienEtre: number }[]> = {};
  for (const r of reponses.flatMap(x => (x.data ?? []) as unknown as { participant_id: string; borg_rpe: number; bien_etre: number }[])) {
    if (!parBeneficiaire[r.participant_id]) parBeneficiaire[r.participant_id] = [];
    parBeneficiaire[r.participant_id].push({ borgRpe: r.borg_rpe, bienEtre: r.bien_etre });
  }
  return parBeneficiaire;
}

/** 30 derniers ressentis d'un bénéficiaire. null si la lecture a échoué. */
export async function chargerRetoursSeance(participantId: string): Promise<RetourSeance[] | null> {
  const { data } = await supabase
    .from('retours_seance')
    .select('id, date, seance_id, borg_rpe, bien_etre')
    .eq('participant_id', participantId)
    .order('date', { ascending: false })
    .limit(30);
  if (!data) return null;
  return (data as unknown as { id: string; date: string; seance_id: string | null; borg_rpe: number; bien_etre: number }[]).map(r => ({
    id: r.id,
    date: r.date,
    seancePatientId: r.seance_id,
    borgRpe: r.borg_rpe,
    bienEtre: r.bien_etre,
  }));
}

/** 30 dernières séances réalisées par un bénéficiaire, avec le nombre d'exercices cochés. */
export async function chargerSeancesStats(participantId: string): Promise<SeancePatientStat[]> {
  const { data } = await supabase.from('seances_patient')
    .select('id, seance_id, programme_id, date_seance, statut, raison, commentaire_patient, duree_minutes')
    .eq('participant_id', participantId)
    .order('date_seance', { ascending: false })
    .limit(30);
  const lignes = (data ?? []) as unknown as {
    id: string; seance_id: string; programme_id: string; date_seance: string; statut: string; raison: RaisonSeance | null;
    commentaire_patient: string | null; duree_minutes: number | null;
  }[];
  if (lignes.length === 0) return [];
  const exercices = await chargerExercicesRealises(lignes.map(s => s.id));
  return lignes.map(sp => {
    const items = exercices.filter(e => e.seance_patient_id === sp.id);
    return {
      id: sp.id,
      seanceId: sp.seance_id,
      programmeId: sp.programme_id,
      dateSeance: sp.date_seance,
      statut: sp.statut,
      raison: sp.raison,
      commentairePatient: sp.commentaire_patient ?? null,
      dureeMinutes: sp.duree_minutes ?? null,
      nbRealises: items.filter(e => e.realise).length,
      nbTotal: items.length,
      remarques: versRemarques(items),
    };
  });
}

/** Douleurs écrites par ces bénéficiaires dans leur espace depuis une date (AAAA-MM-JJ), par bénéficiaire. */
export async function chargerDouleursParBeneficiaire(
  participantIds: string[],
  depuis: string,
): Promise<Record<string, DouleurSignalee[]>> {
  const client = supabase;
  const reponses = await Promise.all(enLots(participantIds).map(lot => client
    .from('seances_patient')
    .select('participant_id, date_seance, raison, commentaire_patient, exercices_realises(realise, commentaire, raison, programme_exercices(nom))')
    .in('participant_id', lot)
    .gte('date_seance', depuis)));
  const parBeneficiaire: Record<string, DouleurSignalee[]> = {};
  for (const r of reponses) {
    // Une panne ne doit pas se lire « personne n'a mal » sans laisser de trace.
    if (r.error) console.error('Erreur chargement des douleurs signalées :', r.error);
    for (const s of (r.data ?? []) as unknown as {
      participant_id: string; date_seance: string; raison: RaisonSeance | null; commentaire_patient: string | null;
      exercices_realises: Omit<ExerciceRealise, 'seance_patient_id'>[];
    }[]) {
      const d = douleurDeLaSeance({ dateSeance: s.date_seance, raison: s.raison, commentairePatient: s.commentaire_patient, remarques: versRemarques(s.exercices_realises) });
      if (d) (parBeneficiaire[s.participant_id] ??= []).push(d);
    }
  }
  return parBeneficiaire;
}

/** Nombre d'appareils du bénéficiaire abonnés aux rappels. null si Supabase n'est pas configuré. */
export async function compterAppareilsRappels(participantId: string): Promise<number | null> {
  const { count } = await supabase
    .from('push_subscriptions')
    .select('id', { count: 'exact', head: true })
    .eq('participant_id', participantId);
  return count ?? 0;
}
