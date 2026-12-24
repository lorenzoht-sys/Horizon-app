// Lien agenda → bilan (chantier 15, puis audit du 2026-12-01) : « Ouvrir le bilan » depuis une séance de
// type bilan ouvre le formulaire de bilan avec ?seance=<id>. Le bilan enregistré garde ce lien
// (bilans.seance_id) ; la base passe alors la séance en « réalisée » (trigger bilans_realiser_seance,
// 20261201110000), une seule fois pour l'ordinateur et le téléphone. Avant, chaque écran le faisait
// lui-même et le lien était perdu : rouvrir la séance proposait un formulaire vierge.

import type { Bilan } from '../types';

/** Id de séance lu dans `?seance=`, seulement s'il a la forme d'un uuid (sinon ignoré). */
export function idSeanceDepuisRecherche(search: string): string | null {
  const id = new URLSearchParams(search).get('seance');
  return id && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id) ? id : null;
}

/**
 * Jour de cette séance (`?date=`), pour dater le bilan : saisir le mardi les résultats du vendredi datait le bilan du
 * mardi (24/12/2026). null si absent, illisible ou à venir : le formulaire prend alors aujourd'hui.
 */
export function dateSeanceDepuisRecherche(search: string, aujourdhui: string): string | null {
  const date = new URLSearchParams(search).get('date');
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= aujourdhui ? date : null;
}

/** Bilan déjà saisi pour cette séance : « Ouvrir le bilan » le rouvre au lieu d'en créer un second. */
export function bilanDeLaSeance(bilans: readonly Pick<Bilan, 'id' | 'seanceId'>[], seanceId: string | null): string | null {
  if (!seanceId) return null;
  return bilans.find(b => b.seanceId === seanceId)?.id ?? null;
}

/** Message lisible quand la base refuse le lien (séance d'un autre bénéficiaire, ou déjà liée). */
export function messageErreurLienBilan(message: string): string | null {
  if (/bilans_seance_id_unique/.test(message)) return 'Un bilan est déjà enregistré pour cette séance.';
  if (/Séance du bilan introuvable/.test(message)) return 'Cette séance n\'appartient pas à ce bénéficiaire, ou a été annulée.';
  return null;
}
