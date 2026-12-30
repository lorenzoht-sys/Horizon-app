// Écriture d'une séance faite par le bénéficiaire : la séance ET ses exercices, ou rien (24/12/2026).
//
// Les exercices étaient écrits un par un après la séance. Une coupure au milieu laissait une séance sans ses
// exercices, et le nouvel essai était refusé (« déjà validée ») : le praticien lisait un taux de réalisation faux, le
// bénéficiaire un refus qu'il ne pouvait pas résoudre. Même impasse quand seule la réponse se perdait en route.
import type { getServiceClient } from './patientAuth.js';
import { resumeErreur } from './journal.js';

type Client = ReturnType<typeof getServiceClient>;

export interface LigneSeanceFaite {
  /** Choisi par l'application au début de la séance : un nouvel essai porte le même. Absent : la base le tire. */
  id?: string;
  participant_id: string;
  programme_id: string;
  seance_id: string;
  date_seance: string;
  passage: number;
  statut: string;
  raison?: string | null;
  commentaire_patient: string | null;
  duree_minutes: number | null;
}
interface LigneExerciceFait { exercice_id: string; realise: boolean; raison: string | null; commentaire: string | null }

type Resultat = { ok: true; id: string } | { ok: false; motif: 'deja_validee' | 'erreur' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const identifiantSeance = (v: unknown): string | undefined => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : undefined);

/** Retire CETTE séance de CE bénéficiaire, par identifiant ; ses exercices partent avec (ON DELETE CASCADE). */
const retirer = (supabase: Client, id: string, participantId: string) =>
  supabase.from('seances_patient').delete().eq('id', id).eq('participant_id', participantId);

export async function enregistrerSeanceFaite(supabase: Client, ligne: LigneSeanceFaite, exercices: LigneExerciceFait[]): Promise<Resultat> {
  // Un essai précédent du même envoi, complet ou non : celui-ci le remplace, avec les réponses corrigées entre-temps.
  if (ligne.id) {
    const { error } = await retirer(supabase, ligne.id, ligne.participant_id);
    if (error) { console.error('[seance] essai précédent non retiré:', resumeErreur(error)); return { ok: false, motif: 'erreur' }; }
  }
  const { data: seance, error } = await supabase.from('seances_patient').insert(ligne).select('id').single();
  if (error || !seance) return { ok: false, motif: error?.code === '23505' ? 'deja_validee' : 'erreur' };
  if (exercices.length === 0) return { ok: true, id: seance.id };

  // Un seul ordre d'écriture : tous les exercices, ou aucun.
  const { error: exErr } = await supabase.from('exercices_realises').insert(exercices.map(e => ({ ...e, seance_patient_id: seance.id })));
  if (!exErr) return { ok: true, id: seance.id };
  console.error('[seance] exercices non enregistrés, séance retirée:', resumeErreur(exErr));
  const { error: retraitErr } = await retirer(supabase, seance.id, ligne.participant_id);
  if (retraitErr) console.error('[seance] séance sans exercices non retirée:', seance.id, resumeErreur(retraitErr));
  return { ok: false, motif: 'erreur' };
}
