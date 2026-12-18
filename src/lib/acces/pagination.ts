// Lecture paginée partagée (2026-12-18, Q-60). PostgREST plafonne chaque
// réponse à 1000 lignes : au-delà, les lignes manquent SANS erreur. Ce helper
// boucle sur `.range(de, a)` jusqu'à une page incomplète. Il reprend à
// l'identique la sémantique de l'ancien `lireToutesLesLignes` privé de
// api/_lib/facturationMensuelle.ts : toute erreur, sur n'importe quelle page,
// fait échouer l'ensemble, jamais de résultat partiel.
//
// Module PUR : aucun import (ni client Supabase du front, ni dépendance) pour
// rester chargeable côté api/ (NodeNext) comme côté front.

export interface PageLue<T, E extends { message: string }> {
  data: T[] | null;
  error: E | null;
}

/**
 * Pourquoi un retour `{ data, error }` plutôt qu'une Error levée : les hooks
 * du front visés par Q-61 (useAgenda, useCoursCollectifs, useContrats,
 * useEvenementsAgenda, useParticipants) consomment tous aujourd'hui
 * `{ data, error }` dans un `.then` ou après un `await`, journalisent l'objet
 * d'erreur PostgREST d'origine puis sortent, sans lever. Garder cette forme
 * (et l'objet d'erreur intact, avec son `code`) leur permet d'adopter le
 * helper sans changer leur traitement d'erreur ni risquer une promesse
 * rejetée non gérée. Les appelants qui lèvent (facturation mensuelle) gardent
 * un adaptateur d'une ligne.
 *
 * En cas d'erreur : `{ data: null, error }`. Sinon : `{ data: toutesLesLignes, error: null }`.
 */
export async function lireToutesLesPages<T, E extends { message: string } = { message: string }>(
  construire: (de: number, a: number) => PromiseLike<PageLue<T, E>>,
  taillePage = 1000,
): Promise<{ data: T[]; error: null } | { data: null; error: E }> {
  // Une taille nulle ou négative ferait boucler sans fin (`de` n'avancerait pas ou reculerait) :
  // erreur de programmation, levée tout de suite (revue sécurité Q-60).
  if (!Number.isInteger(taillePage) || taillePage < 1) {
    throw new RangeError(`taillePage doit être un entier positif (reçu : ${taillePage})`);
  }
  const lignes: T[] = [];
  for (let de = 0; ; de += taillePage) {
    const { data, error } = await construire(de, de + taillePage - 1);
    if (error) return { data: null, error };
    lignes.push(...(data ?? []));
    if (!data || data.length < taillePage) return { data: lignes, error: null };
  }
}
