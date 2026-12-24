// Une liste qui n'a pas pu être lue ressemble à une liste vide (24/12/2026) : sur un réseau faible, l'accueil
// annonçait « Aucun rendez-vous » et « Ajoutez un bénéficiaire », une fiche « Participant introuvable ». Les lectures
// du dossier (src/lib/acces/) signalent ici leur échec ; un seul bandeau le dit, au-dessus de n'importe quel écran.

let ratee = false;
const abonnes = new Set<() => void>();

function poser(valeur: boolean): void {
  if (ratee === valeur) return;
  ratee = valeur;
  abonnes.forEach(f => f());
}

export const signalerLectureRatee = () => poser(true);
/** À la sortie de l'espace praticien : la session suivante repart sans bandeau. */
export const oublierLectureRatee = () => poser(false);
export const lectureRatee = () => ratee;
export function ecouterLectureRatee(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => { abonnes.delete(rappel); };
}

/** Rend le résultat tel quel, après avoir signalé l'erreur s'il y en a une. */
export function avecSignalement<R extends { error: unknown }>(resultat: R): R {
  if (resultat.error) signalerLectureRatee();
  return resultat;
}
