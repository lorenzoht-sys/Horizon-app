import { ajouterJoursCalendaires } from '../utils/horaires';

export type EtapeDebut = 'bilan' | 'contrat' | 'programme';

/** Au-delà, la fiche n'est plus « nouvelle » : certains suivis n'ont ni contrat ni programme, et c'est leur choix. */
const JOURS_NOUVELLE_FICHE = 30;

/**
 * Par où commencer avec une nouvelle personne : bilan initial, contrat (jours, heures, tarif), programme.
 *
 * Pourquoi (2026-12-22) : après la création, la fiche montrait quatre rubriques vides avec chacune son bouton, sans
 * dire laquelle vient d'abord. Rien n'est à cocher : une étape est faite quand la donnée existe. `null` : il n'y a
 * rien à proposer (tout est fait, fiche archivée, ou suivi déjà installé).
 */
export function etapesDebutSuivi(p: {
  dateCreation: string | undefined;
  aujourdhui: string;
  archive?: boolean;
  bilans: number;
  contrats: number;
  programmes: number;
}): { etapes: { id: EtapeDebut; faite: boolean }[]; prochaine: EtapeDebut } | null {
  if (p.archive || !p.dateCreation) return null;
  if (p.dateCreation.slice(0, 10) < ajouterJoursCalendaires(p.aujourdhui, -JOURS_NOUVELLE_FICHE)) return null;
  const etapes = [
    { id: 'bilan' as const, faite: p.bilans > 0 },
    { id: 'contrat' as const, faite: p.contrats > 0 },
    { id: 'programme' as const, faite: p.programmes > 0 },
  ];
  const prochaine = etapes.find(e => !e.faite);
  return prochaine ? { etapes, prochaine: prochaine.id } : null;
}
