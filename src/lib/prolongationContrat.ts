// Prolonger un contrat plutôt que d'en créer un second (21/12/2026).
//
// Retour de Pierre du 20/12 : en « renouvelant » un suivi, il obtenait deux factures pour le même
// mois. « Renouveler » ouvrait un formulaire de contrat vierge : le nouveau contrat s'ajoutait à
// l'ancien sans le terminer, et Horizon fait une facture par contrat et par mois
// (factures_contrat_periode_vivante_idx). Prolonger garde un seul contrat : une facture par mois,
// un historique continu, des tarifs qui changent par versions datées sur ce même contrat
// (tarifs_contrats), et des séances recréées au rythme réel de l'agenda (rythmeContrat.ts).

import type { Contrat, Seance } from '../types';
import { ajouterMois } from './dates';
import { ajouterJoursCalendaires } from '../utils/horaires';
import { rythmeReelDuContrat } from '../utils/repriseContrat';
import { genererSeancesDuRythme, type Rythme, type SeanceGeneree } from './rythmeContrat';

interface ChoixDuree { libelle: string; dateFin: string }

/** Durées proposées, comptées depuis la fin actuelle (même jour, fin de mois ramenée), ou depuis aujourd'hui si elle est passée. */
export function choixDeProlongation(contrat: Pick<Contrat, 'dateFin'>, aujourdhuiStr: string): ChoixDuree[] {
  const base = contrat.dateFin >= aujourdhuiStr ? contrat.dateFin : aujourdhuiStr;
  return [
    { libelle: '3 mois', dateFin: ajouterMois(base, 3) },
    { libelle: '6 mois', dateFin: ajouterMois(base, 6) },
    { libelle: '1 an', dateFin: ajouterMois(base, 12) },
  ];
}

type PlanProlongation =
  | { erreur: string }
  | {
      /** Premier jour des nouvelles séances : lendemain de la fin actuelle, jamais avant aujourd'hui. */
      debut: string;
      fin: string;
      rythme: Rythme;
      seances: SeanceGeneree[];
    };

/**
 * Ce que fera la prolongation jusqu'à `nouvelleFin` : rythme lu dans les séances du contrat
 * d'avant le début de la prolongation, séances à créer (dates déjà pourvues sautées).
 */
export function planProlongation(params: {
  contrat: Contrat;
  seancesDuContrat: Seance[];
  nouvelleFin: string;
  aujourdhuiStr: string;
}): PlanProlongation {
  const { contrat, seancesDuContrat, nouvelleFin, aujourdhuiStr } = params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nouvelleFin)) return { erreur: 'Choisissez une date de fin.' };
  if (nouvelleFin <= contrat.dateFin) return { erreur: 'La nouvelle date de fin doit être après la fin actuelle.' };
  if (nouvelleFin < aujourdhuiStr) return { erreur: 'La nouvelle date de fin est déjà passée.' };

  const lendemain = ajouterJoursCalendaires(contrat.dateFin, 1);
  const debut = lendemain > aujourdhuiStr ? lendemain : aujourdhuiStr;
  const duContrat = seancesDuContrat.filter(s => s.contratId === contrat.id);
  const rythme = rythmeReelDuContrat(contrat, duContrat, debut);
  const seances = genererSeancesDuRythme({
    rythme,
    debut,
    fin: nouvelleFin,
    periodicite: contrat.periodicite ?? 'semaine',
    datesCouvertes: duContrat.filter(s => s.statut !== 'annulee').map(s => s.date),
  });
  return { debut, fin: nouvelleFin, rythme, seances };
}

/**
 * Contrats du même bénéficiaire avec lesquels un NOUVEAU contrat commençant le `debut` partagerait
 * un mois de facturation : encore en cours sur la période, ou terminés dans le mois où il commence.
 * C'est le cas « dans la continuité » qui donnait deux factures le même mois (20/12/2026). Le
 * formulaire de contrat avertit et propose de prolonger l'existant à la place.
 */
export function contratsEnContinuite(
  contrats: Pick<Contrat, 'id' | 'participantId' | 'dateDebut' | 'dateFin' | 'statut'>[],
  participantId: string,
  debut: string,
  fin: string,
): typeof contrats {
  if (!debut) return [];
  const premierDuMois = `${debut.slice(0, 7)}-01`;
  return contrats.filter(c =>
    c.participantId === participantId
    && c.dateFin >= premierDuMois
    && (!fin || c.dateDebut <= fin),
  );
}

// En cours, puis en pause, puis à venir, puis terminé ; à égalité, celui qui va le plus loin.
const RANG: Record<Contrat['statut'], number> = { actif: 0, suspendu: 1, a_venir: 2, termine: 3 };

/** Le contrat à poursuivre plutôt que d'en créer un autre ; undefined pour un premier contrat. */
export function contratAPoursuivre(contrats: readonly Contrat[], participantId: string): Contrat | undefined {
  return contrats
    .filter(c => c.participantId === participantId)
    .sort((a, b) => RANG[a.statut] - RANG[b.statut] || b.dateFin.localeCompare(a.dateFin))[0];
}

/** Ouvre directement la fenêtre qui poursuit ce contrat : sa fin, ou sa reprise s'il est en pause. */
export const lienPoursuivreContrat = (c: Pick<Contrat, 'id' | 'participantId'>) =>
  `/participant/${c.participantId}?onglet=contrats&poursuivre=${c.id}`;
