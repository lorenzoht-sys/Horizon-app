// Où en est un contrat : ce qui est fait, ce qui est placé, ce qui reste à placer.
//
// Avant le 23/12/2026, la fiche montrait « 6 / 6, 100 % » pour un contrat qui courait encore neuf mois : le
// total ne comptait que les séances déjà placées dans l'agenda. Le pourcentage est maintenant celui du temps
// écoulé, et l'écart entre la fin du contrat et la dernière séance placée se voit et se comble.

import type { Contrat, Seance } from '../types';
import { ajouterJoursCalendaires } from '../utils/horaires';
import { rythmeReelDuContrat } from '../utils/repriseContrat';
import { genererSeancesDuRythme, type Rythme, type SeanceGeneree } from './rythmeContrat';

export interface SuiviContrat {
  /** Séances passées encore « planifiées » : à marquer réalisées ou annulées. */
  aConfirmer: number;
  /** Séances placées à partir d'aujourd'hui. */
  aVenir: number;
  /** Date de la dernière séance connue du contrat, tous statuts. */
  derniereSeance: string | null;
  /** Part du contrat écoulée, de 0 à 100. */
  tempsEcoule: number;
  /** Rythme pratiqué (agenda), sinon celui du contrat. */
  rythme: Rythme;
  /** Séances que le rythme prévoit après la dernière placée, jusqu'à la fin du contrat. */
  aPlacer: SeanceGeneree[];
}

const jours = (de: string, a: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

export function suiviContrat(contrat: Contrat, toutes: readonly Seance[], aujourdhui: string): SuiviContrat {
  const seances = toutes.filter(s => s.contratId === contrat.id);
  const planifiees = seances.filter(s => s.statut === 'planifiee');
  const derniereSeance = seances.reduce<string | null>((max, s) => (max === null || s.date > max ? s.date : max), null);
  const lendemain = derniereSeance ? ajouterJoursCalendaires(derniereSeance, 1) : contrat.dateDebut;
  const rythme = rythmeReelDuContrat(contrat, seances, lendemain);

  const duree = Math.max(1, jours(contrat.dateDebut, contrat.dateFin));
  const tempsEcoule = Math.min(100, Math.max(0, Math.round((jours(contrat.dateDebut, aujourdhui) / duree) * 100)));

  // Seulement APRÈS la dernière séance : un trou au milieu (vacances, séance supprimée) est un choix.
  const debut = [lendemain, ajouterJoursCalendaires(aujourdhui, 1), contrat.dateDebut].sort()[2];
  const enCours = contrat.statut === 'actif' || contrat.statut === 'a_venir';
  const aPlacer = enCours
    ? genererSeancesDuRythme({ rythme, debut, fin: contrat.dateFin, periodicite: contrat.periodicite ?? 'semaine', datesCouvertes: seances.map(s => s.date) })
    : [];

  return {
    aConfirmer: planifiees.filter(s => s.date < aujourdhui).length,
    aVenir: planifiees.filter(s => s.date >= aujourdhui).length,
    derniereSeance, tempsEcoule, rythme, aPlacer,
  };
}

/** L'agenda s'arrête nettement avant le contrat (une seule séance d'écart ne mérite pas un avertissement). */
export function agendaIncomplet(suivi: SuiviContrat): boolean {
  return suivi.aPlacer.length >= 2;
}
