// src/utils/repriseContrat.ts
//
// Reprise d'un contrat mis en pause (statut 'suspendu' → 'actif') et
// régénération des séances de la période restante.
//
// Logique PURE : aucun accès réseau, aucun état React — testable directement
// (voir repriseContrat.test.ts). ContratsTab.tsx se contente d'appeler
// evaluerReprise() puis, selon la décision, calculerSeancesReprise().
//
// Deux invariants portent tout ce module :
//
//   1. JAMAIS DE SÉANCE DANS LE PASSÉ. La régénération démarre à
//      calculerDebutReprise() (utils/horaires.ts) : aujourd'hui, ou la date
//      de reprise prévue si elle est encore future. Une pause longue ne doit
//      pas recréer les séances qu'on a précisément supprimées en la posant.
//
//   2. LE RYTHME EST CELUI DE L'AGENDA AVANT LA PAUSE (depuis le 21/12/2026),
//      lu par deduireRythme (src/lib/rythmeContrat.ts), même règle que le
//      renouvellement automatique (api/_lib/renouvellementContrats.ts).
//      Jusque-là, il venait des seules colonnes du contrat (jours_fixe,
//      heure_debut souvent 08:00), jamais mises à jour : la reprise replaçait
//      les séances sur des jours que le praticien n'utilisait plus (retour de
//      Pierre du 20/12). Une séance déplacée une seule fois avant la pause ne
//      compte toujours pas (3 semaines sur 4 exigées) ; sans rythme régulier
//      dans l'agenda, le contrat fait foi.

import type { Contrat, Seance, Participant } from '../types';
import { calculerDebutReprise } from './horaires';
import { ajouterAns } from '../lib/dates';
import { deduireRythme, genererSeancesDuRythme, type Rythme } from '../lib/rythmeContrat';

/** Rythme d'un contrat de l'écran, lu dans ses séances d'avant `avant` (voir deduireRythme). */
export function rythmeReelDuContrat(contrat: Contrat, seancesDuContrat: Seance[], avant: string): Rythme {
  return deduireRythme({
    contrat: {
      dateDebut: contrat.dateDebut,
      joursFixe: contrat.joursFixe ?? [],
      dureesSeances: contrat.dureesSeances ?? [],
      heureDebut: contrat.heureDebut,
      heuresSeances: contrat.heuresSeances,
      dureeMinutes: contrat.dureeMinutes,
      periodicite: contrat.periodicite,
      nbSeancesSemaine: contrat.nbSeancesSemaine,
    },
    seances: seancesDuContrat
      .filter(s => s.contratId === contrat.id)
      .map(s => ({ date: s.date, heureDebut: s.heureDebut, heureFin: s.heureFin, dureeMinutes: s.dureeMinutes, statut: s.statut, type: s.type })),
    avant,
  });
}

/** Prolongation appliquée à un contrat à durée indéterminée expiré pendant
 * la pause — un an, comme calculerNouvelleDateFin() du cron. Même fonction
 * que le cron depuis le 20/12/2026 : un 29/02 donnait le 01/03 ici et le 28/02
 * côté serveur. */
export function prolongerDateFinUnAn(dateFinActuelle: string): string {
  return ajouterAns(dateFinActuelle, 1);
}

type DecisionReprise =
  /** Cas normal : le contrat n'est pas expiré, on reprend tel quel. */
  | { type: 'reprend'; debutGeneration: string; finGeneration: string }
  /** Durée indéterminée expirée pendant la pause : prolongée silencieusement,
   *  sans rien demander au praticien (il n'a jamais choisi cette échéance). */
  | { type: 'prolonge'; debutGeneration: string; finGeneration: string; nouvelleDateFin: string }
  /** Durée fixe expirée pendant la pause : reprise refusée. Une date de fin
   *  prescrite ne se réécrit jamais toute seule — c'est au praticien de
   *  trancher, via « Corriger la date de fin ». */
  | { type: 'bloque'; dateFinExpiree: string };

/**
 * Décide ce qui doit se passer au clic sur « Reprendre ».
 *
 * `aujourdhuiStr` est la date RÉELLE du clic, et c'est elle seule qui décide
 * du blocage — jamais contrat.dateReprisePrevue, qui n'est qu'un pense-bête
 * saisi au moment de la pause et qui peut être largement dépassé. Un contrat
 * dont la reprise était prévue le 27/11 mais sur lequel on clique le 08/12
 * est traité comme une reprise du 08/12.
 *
 * L'expiration est stricte (`dateFin < aujourd'hui`) : le dernier jour du
 * contrat reste un jour valide pour reprendre.
 */
export function evaluerReprise(contrat: Contrat, aujourdhuiStr: string): DecisionReprise {
  const expire = contrat.dateFin < aujourdhuiStr;
  const debutGeneration = calculerDebutReprise(aujourdhuiStr, contrat.dateReprisePrevue);

  if (!expire) {
    return { type: 'reprend', debutGeneration, finGeneration: contrat.dateFin };
  }

  if (contrat.dureeIndeterminee) {
    const nouvelleDateFin = prolongerDateFinUnAn(contrat.dateFin);
    return { type: 'prolonge', debutGeneration, finGeneration: nouvelleDateFin, nouvelleDateFin };
  }

  return { type: 'bloque', dateFinExpiree: contrat.dateFin };
}

/**
 * Séances à créer pour la période restante, d'après le rythme réel du contrat
 * (`seancesDuContrat`, lues avant debutGeneration), ou à défaut ses colonnes.
 *
 * `datesDejaCouvertes` : dates ayant déjà une séance non annulée pour ce
 * bénéficiaire et ce contrat. Filtrées ici, AVANT tout insert, plutôt que de
 * laisser la contrainte d'unicité (seances_no_double_contrat_idx) rejeter
 * l'opération — même précaution que PlanningGrilleView.
 *
 * L'ancrage du cycle bimensuel/trimestriel reste contrat.dateDebut : une
 * pause ne redémarre pas le cycle, sinon un contrat « une semaine sur deux »
 * changerait de semaines à chaque reprise.
 */
export function calculerSeancesReprise(params: {
  contrat: Contrat;
  participant: Participant | undefined;
  debutGeneration: string;
  finGeneration: string;
  datesDejaCouvertes: string[] | Set<string>;
  /** Séances du contrat (toutes dates) : le rythme est lu dans celles d'avant debutGeneration. */
  seancesDuContrat?: Seance[];
}): Omit<Seance, 'id'>[] {
  const { contrat, participant, debutGeneration, finGeneration, datesDejaCouvertes, seancesDuContrat = [] } = params;

  if (debutGeneration > finGeneration) return [];
  const rythme = rythmeReelDuContrat(contrat, seancesDuContrat, debutGeneration);

  const adresse = participant
    ? [participant.adresseRue, participant.adresseCodePostal, participant.adresseVille].filter(Boolean).join(', ')
    : '';
  const coordonnees = participant?.coordonnees
    ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng }
    : undefined;

  return genererSeancesDuRythme({
    rythme,
    debut: debutGeneration,
    fin: finGeneration,
    periodicite: contrat.periodicite ?? 'semaine',
    datesCouvertes: datesDejaCouvertes,
  }).map(g => ({
    participantId: contrat.participantId,
    contratId: contrat.id,
    date: g.date,
    heureDebut: g.heureDebut,
    heureFin: g.heureFin,
    dureeMinutes: g.dureeMinutes,
    type: 'seance' as const,
    statut: 'planifiee' as const,
    adresse,
    coordonnees,
  }));
}
