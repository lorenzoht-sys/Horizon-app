import { supabase } from '../supabase';

// Ce qu'on retire quand un bénéficiaire est archivé (demande de Pierre du 30/11/2026 : « un patient en
// archive n'a plus de bilan à compléter ni de bilan à faire »). Son dossier, ses bilans saisis, ses
// séances passées et ses factures restent intacts ; seul ce qui appelle encore une action disparaît.
// Chaque requête porte son propre filtre explicite (bénéficiaire, statut, date) ; la RLS limite en plus
// au praticien connecté.

/** Rendez-vous encore planifiés aujourd'hui ou plus tard (séances et bilans), pour la confirmation. */
export function compterRendezVousAVenir(participantId: string, aujourdhui: string) {
  return supabase
    .from('seances')
    .select('id', { count: 'exact', head: true })
    .eq('participant_id', participantId)
    .eq('statut', 'planifiee')
    .gte('date', aujourdhui);
}

/** Supprime les rendez-vous encore planifiés à partir d'aujourd'hui. Jamais une séance réalisée ou annulée. */
export function supprimerRendezVousAVenir(participantId: string, aujourdhui: string) {
  return supabase
    .from('seances')
    .delete()
    .eq('participant_id', participantId)
    .eq('statut', 'planifiee')
    .gte('date', aujourdhui)
    .select('id');
}

/** Coupe les bilans automatiques : plus aucun bilan ne sera posé dans l'agenda. */
export function couperBilansAutomatiques(participantId: string) {
  return supabase.from('bilans_auto').update({ actif: false }).eq('participant_id', participantId);
}

/** Supprime la sauvegarde en ligne du bilan commencé (la copie locale est retirée par l'appelant). */
export function supprimerBrouillonBilanEnLigne(participantId: string) {
  return supabase.from('bilans_brouillons').delete().eq('participant_id', participantId);
}
