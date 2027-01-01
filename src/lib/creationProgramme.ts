// Construction des données d'une création de programme (wizard)
// depuis la fiche bénéficiaire en mobile. Sorti de ParticipantProfile.tsx lors
// de son découpage (lots Q-11 / Q-71, 2026-12). ProgrammePage.tsx en gardait une
// copie, avec en plus l'identifiant des exercices existants ; fusionnées le
// 2026-12-15, la création comme la modification passent par payloadCreationProgramme.
import type { TypeProgramme } from '../types';
import type { PlanningSemaine } from './planningSemaine';

// Forme structurelle du WizardData de src/lib/programmeWizard.ts (le wizard est un composant) :
// lib/ ne dépend pas des composants.
interface DonneesWizard {
  nom: string;
  type: TypeProgramme;
  objectif: string;
  objectifSeancesAutonomes: string;
  messageMotivation: string;
  seances: {
    tempId: string;
    nom: string;
    exercices: {
      /** Identifiant en base d'un exercice existant (progV2ToWizard), absent pour un ajout. */
      tempId?: string;
      nom: string;
      categorie: string;
      description: string;
      conseilSecurite: string;
      mode: 'reps' | 'duree' | 'total';
      series: number;
      repetitions: number;
      dureeSecondes: number;
      charge?: string;
      recuperationSecondes?: number;
      exerciceId?: string;
      niveau?: '1' | '2' | '3';
    }[];
  }[];
  planning: PlanningSemaine;
}

/**
 * Payload de useProgrammeV2.createProgramme et updateProgramme : champs vides omis,
 * séries/répétitions/durée selon le mode. Le tempId d'un exercice existant permet à la
 * modification de le mettre à jour en place (lot Q-84b) ; la création l'ignore.
 */
export function payloadCreationProgramme(donnees: DonneesWizard) {
  const objectifSeancesAutonomes = donnees.objectifSeancesAutonomes.trim()
    ? Number(donnees.objectifSeancesAutonomes)
    : undefined;
  return {
    nom: donnees.nom,
    objectif: donnees.objectif || undefined,
    objectifSeancesAutonomes: objectifSeancesAutonomes != null && objectifSeancesAutonomes > 0 ? objectifSeancesAutonomes : undefined,
    messageMotivation: donnees.messageMotivation || undefined,
    type: donnees.type,
    seances: donnees.seances.map(s => ({
      tempId: s.tempId,
      nom: s.nom,
      exercices: s.exercices.map(ex => ({
        tempId: ex.tempId,
        nom: ex.nom,
        categorie: ex.categorie || undefined,
        description: ex.description || undefined,
        conseilSecurite: ex.conseilSecurite || undefined,
        series: ex.mode !== 'total' ? ex.series : undefined,
        repetitions: ex.mode === 'reps' ? ex.repetitions : undefined,
        dureeSecondes: (ex.mode === 'duree' || ex.mode === 'total') ? ex.dureeSecondes : undefined,
        charge: ex.charge?.trim() || undefined,
        recuperationSecondes: ex.recuperationSecondes || undefined,
        exerciceId: ex.exerciceId || undefined,
        niveau: ex.niveau || undefined,
      })),
    })),
    planning: donnees.planning,
  };
}
