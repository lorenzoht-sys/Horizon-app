// Changer les jours et heures d'un contrat en cours. Logique pure, testée à côté.
//
// Pourquoi (23/12/2026) : aucun écran ne le permettait. Passer de 1 à 2 séances par semaine obligeait à créer un
// second contrat (donc deux factures le même mois) ou à déplacer les séances une par une ; et la lecture de
// l'agenda ne change jamais la fréquence d'un contrat (rythmeContrat.ts), qui restait donc fausse.

import type { Contrat, PeriodiciteContrat, Seance } from '../types';
import { ajouterJoursCalendaires, genererDatesSeances, jourDeSemaineCalendaire, trouveChevauchements } from '../utils/horaires';
import { genererSeancesDuRythme, type Rythme, type SeanceGeneree } from './rythmeContrat';
import { trierJours, type Horaire, type JourSeance } from './seancesNouveauContrat';

/** Jour de la semaine selon jourDeSemaineCalendaire (0 = dimanche). */
const INDICE_JOUR: Record<JourSeance, number> = { dim: 0, lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6 };

interface PlanChangementRythme {
  rythme: Rythme;
  /** Séances planifiées qui ne correspondent plus au nouveau rythme. */
  aRetirer: Seance[];
  /** Parmi elles, celles que le praticien avait mises à un autre jour ou une autre heure que d'habitude. */
  deplacees: Seance[];
  /** Séances hors du nouveau rythme, mais préparées ou signalées : le praticien décide lui-même. */
  gardees: Seance[];
  aCreer: SeanceGeneree[];
  /** Séances à créer qui tombent en même temps qu'un autre rendez-vous. */
  conflits: { creneau: SeanceGeneree; existante: Seance }[];
}

/** Une séance que le praticien a préparée, ou dont le bénéficiaire a signalé l'absence, ne disparaît pas toute seule. */
function porteUneInformation(s: Seance): boolean {
  return s.type !== 'seance' || Boolean(s.notes?.trim() || s.objectif?.trim() || s.categorieId || s.bilanAuto || s.absenceSignaleeLe);
}

export function planChangementRythme(p: {
  contrat: Pick<Contrat, 'id' | 'dateFin'>;
  rythmeActuel: Rythme;
  /** Tout l'agenda : les autres bénéficiaires servent à repérer les créneaux pris. */
  seances: readonly Seance[];
  /** Premier jour du nouveau rythme. */
  debut: string;
  jours: readonly JourSeance[];
  horaires: Readonly<Partial<Record<JourSeance, Horaire>>>;
  periodicite: PeriodiciteContrat;
}): PlanChangementRythme {
  const { contrat, debut, periodicite } = p;
  const creneaux = trierJours(p.jours).flatMap(jour => {
    const h = p.horaires[jour];
    if (!h?.heureDebut) return [];
    // « Une semaine sur deux » se compte à partir de la première séance du nouveau rythme, pas du début du contrat.
    const ancrage = genererDatesSeances(debut, ajouterJoursCalendaires(debut, 6), jour)[0];
    return [{ jour, heureDebut: h.heureDebut, dureeMinutes: h.dureeMinutes, ancrage }];
  });
  const rythme: Rythme = { source: 'contrat', creneaux };
  const generer = (datesCouvertes: string[]) => genererSeancesDuRythme({ rythme, debut, fin: contrat.dateFin, periodicite, datesCouvertes });

  // Une séance déjà au bon jour, à la bonne heure et de la bonne durée reste telle quelle.
  const cle = (s: { date: string; heureDebut: string; dureeMinutes: number }) => `${s.date}|${s.heureDebut.slice(0, 5)}|${s.dureeMinutes}`;
  const voulues = new Set(generer([]).map(cle));
  const duContrat = p.seances.filter(s => s.contratId === contrat.id);
  const autres = duContrat.filter(s => s.statut === 'planifiee' && s.date >= debut && !voulues.has(cle(s)));
  const gardees = autres.filter(porteUneInformation);
  const aRetirer = autres.filter(s => !porteUneInformation(s));

  // Lisible seulement si l'agenda a un rythme net ; sinon tout serait « déplacé ».
  const habituels = new Set(p.rythmeActuel.creneaux.map(c => `${INDICE_JOUR[c.jour]}|${c.heureDebut}`));
  const deplacees = p.rythmeActuel.source === 'agenda'
    ? aRetirer.filter(s => !habituels.has(`${jourDeSemaineCalendaire(s.date)}|${s.heureDebut.slice(0, 5)}`))
    : [];

  const retirees = new Set(aRetirer.map(s => s.id));
  const restantes = p.seances.filter(s => !retirees.has(s.id));
  // Les dates annulées comptent comme couvertes : le praticien a déjà décidé pour ce jour-là.
  const aCreer = generer(duContrat.filter(s => !retirees.has(s.id)).map(s => s.date));
  return { rythme, aRetirer, deplacees, gardees, aCreer, conflits: trouveChevauchements(restantes, aCreer) };
}
