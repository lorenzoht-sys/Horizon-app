// Séances à placer dans l'agenda à la création d'un contrat. Logique pure, testée à côté.
//
// Pourquoi (2026-12-22) : « Créer le contrat et générer les séances » n'en créait aucune. La génération était
// passée au planificateur de tournée, retiré le 2026-10-25, et le formulaire y renvoyait toujours. L'heure n'était
// demandée nulle part : le contrat valait 08:00, heure que reprenaient ensuite le renouvellement et la reprise.
import type { Contrat, JourSemaine, Participant, PeriodiciteContrat, Seance } from '../types';
import { genererSeancesDuRythme, type SeanceGeneree } from './rythmeContrat';

export type JourSeance = JourSemaine | 'dim';
export interface Horaire { heureDebut: string; dureeMinutes: number }

export const JOURS_SEANCE: { key: JourSeance; label: string; nom: string }[] = [
  { key: 'lun', label: 'Lun', nom: 'Lundi' }, { key: 'mar', label: 'Mar', nom: 'Mardi' }, { key: 'mer', label: 'Mer', nom: 'Mercredi' },
  { key: 'jeu', label: 'Jeu', nom: 'Jeudi' }, { key: 'ven', label: 'Ven', nom: 'Vendredi' }, { key: 'sam', label: 'Sam', nom: 'Samedi' },
  { key: 'dim', label: 'Dim', nom: 'Dimanche' },
];

const ORDRE: JourSeance[] = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];

export const trierJours = (jours: readonly JourSeance[]) => [...jours].sort((a, b) => ORDRE.indexOf(a) - ORDRE.indexOf(b));

/**
 * Séances du contrat, au jour et à l'heure choisis. Jamais dans le passé, même si le contrat a déjà commencé :
 * même règle que la reprise après une pause. `maximum` : nombre de séances prescrites, s'il y en a un.
 */
export function seancesNouveauContrat(p: {
  jours: readonly JourSeance[];
  horaires: Readonly<Partial<Record<JourSeance, Horaire>>>;
  dateDebut: string;
  dateFin: string;
  periodicite: PeriodiciteContrat;
  aujourdhui: string;
  maximum?: number;
}): SeanceGeneree[] {
  const creneaux = trierJours(p.jours).flatMap(jour => {
    const h = p.horaires[jour];
    // L'ancrage est le début du contrat : « une semaine sur deux » se compte à partir de là, comme au renouvellement.
    // Heure en cours de saisie (champ vidé) : ce jour attend, sans rien inventer.
    return h?.heureDebut ? [{ jour, heureDebut: h.heureDebut, dureeMinutes: h.dureeMinutes, ancrage: p.dateDebut }] : [];
  });
  const seances = genererSeancesDuRythme({
    rythme: { source: 'contrat', creneaux },
    debut: p.dateDebut > p.aujourdhui ? p.dateDebut : p.aujourdhui,
    fin: p.dateFin, periodicite: p.periodicite, datesCouvertes: [],
  });
  return p.maximum === undefined ? seances : seances.slice(0, p.maximum);
}

/** Lignes d'agenda correspondantes, au domicile du bénéficiaire. */
export function versSeancesAgenda(
  seances: readonly SeanceGeneree[],
  contrat: Pick<Contrat, 'id' | 'participantId'>,
  participant: Pick<Participant, 'adresseRue' | 'adresseCodePostal' | 'adresseVille' | 'coordonnees'>,
): Omit<Seance, 'id'>[] {
  const adresse = [participant.adresseRue, participant.adresseCodePostal, participant.adresseVille].filter(Boolean).join(', ');
  const coordonnees = participant.coordonnees ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng } : undefined;
  return seances.map(s => ({
    participantId: contrat.participantId, contratId: contrat.id, ...s, type: 'seance', statut: 'planifiee', adresse, coordonnees,
  }));
}
