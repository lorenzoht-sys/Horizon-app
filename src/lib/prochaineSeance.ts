// « Le prochain rendez-vous », une seule règle pour l'accueil, la fiche, le contrat, l'espace bénéficiaire et le serveur
// (24/12/2026). Il y en avait cinq. Trois ne regardaient que la date : l'après-midi, le bénéficiaire lisait encore son
// rendez-vous du matin, et ne pouvait donc plus prévenir d'une absence pour le suivant.
//
// Module sans import : chargé aussi par api/.

interface Creneau { date: string; heureDebut: string; heureFin?: string | null; statut: string }

const hhmm = (h: string) => h.slice(0, 5);

/**
 * Séances planifiées pas encore commencées, dans l'ordre. `jour` et `heure` : maintenant, à Paris (AAAA-MM-JJ, HH:MM).
 * `garderEnCours` garde aussi celle qui a commencé et n'est pas finie : pour la personne qui attend son enseignant.
 */
export function seancesAVenir<S extends Creneau>(seances: readonly S[], jour: string, heure: string, garderEnCours = false): S[] {
  const reste = (s: S) => s.date > jour || (s.date === jour
    && (hhmm(s.heureDebut) >= heure || (garderEnCours && !!s.heureFin && hhmm(s.heureFin) > heure)));
  return seances.filter(s => s.statut === 'planifiee' && reste(s))
    .sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut));
}
