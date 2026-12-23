// Progression d'un contrat : séances réalisées sur séances prévues.
//
// Pourquoi (audit du 2026-12-01) : la fiche bénéficiaire, le dossier PDF et les contextes envoyés à
// l'IA lisaient `contrats.nombre_seances_realisees`, un compteur que plus aucun écran n'incrémentait
// (« 0 / N séances réalisées » quoi qu'il arrive), et `nombre_seances_total`, figé à la création du
// contrat (faux après une prolongation, une reprise ou un renouvellement). L'onglet Contrats, lui,
// comptait l'agenda : deux chiffres différents pour la même chose. L'agenda fait désormais foi partout.
//
// Le compteur stocké est gardé en lecture seule comme HISTORIQUE : des contrats repris d'avant Horizon
// peuvent y porter des séances faites hors de l'agenda. On retient le plus grand des deux, comme
// l'onglet Contrats le faisait déjà, pour ne jamais faire reculer un chiffre déjà affiché.

import type { Contrat, Seance, StatutSeance } from '../types';

export interface ProgressionContrat {
  /** Séances réalisées : agenda, ou historique repris s'il est plus grand. */
  realisees: number;
  /** Séances encore planifiées dans l'agenda. */
  aVenir: number;
  /** Réalisées + à venir : ce que le contrat représente à date. */
  total: number;
}

export function progressionContrat(
  contrat: Pick<Contrat, 'id' | 'seancesRealiseesHistorique'>,
  seances: readonly Pick<Seance, 'contratId' | 'statut'>[],
): ProgressionContrat {
  let realiseesAgenda = 0;
  let aVenir = 0;
  for (const s of seances) {
    if (s.contratId !== contrat.id) continue;
    if (s.statut === 'realisee') realiseesAgenda++;
    else if (s.statut === 'planifiee') aVenir++;
  }
  const realisees = Math.max(realiseesAgenda, contrat.seancesRealiseesHistorique);
  return { realisees, aVenir, total: realisees + aVenir };
}

/** « 6 séances réalisées, 8 planifiées ». Pas de « 6 / 14 » : le total n'est que ce qui est déjà placé. */
export function libelleProgression(p: ProgressionContrat): string {
  const faites = `${p.realisees} ${p.realisees > 1 ? 'séances réalisées' : 'séance réalisée'}`;
  return p.aVenir > 0 ? `${faites}, ${p.aVenir} planifiée${p.aVenir > 1 ? 's' : ''}` : faites;
}

/** Lignes `seances (contrat_id, statut)` lues en base → forme attendue par progressionContrat. */
export function versStatutsSeances(lignes: readonly { contrat_id: string | null; statut: StatutSeance }[]): Pick<Seance, 'contratId' | 'statut'>[] {
  return lignes.map(l => ({ contratId: l.contrat_id ?? undefined, statut: l.statut }));
}
