import { v4 as uuidv4 } from 'uuid';
import { toast } from 'sonner';
import { useProgrammeWizard } from './useProgrammeWizard';
import { useProgrammeIA } from './useProgrammeIA';
import type { useProgrammeV2 } from './useProgrammeV2';
import { OBJECTIFS_IA } from '../components/programme/ProgrammeIA';
import { genererProgrammeStructure, versPayloadCreateProgramme, type ProgrammeIA } from '../utils/genererProgrammeIA';
import { loadExercicesPraticien } from '../lib/bibliothequeExercices';
import { payloadCreationProgramme, dernierBilanDe, libelleObjectifIA, texteReponsesIA } from '../lib/creationProgramme';
import type { Participant, ProgrammeV2 } from '../types';

// Création d'un programme depuis la fiche bénéficiaire, en MOBILE seulement
// (wizard et génération IA) : la page Programme n'a pas d'équivalent mobile.
// Sorti de ParticipantProfile.tsx lors de son découpage (lots Q-11 / Q-71, 2026-12).
// Rendu : pages/fiche-beneficiaire/ModalesCreationProgramme.tsx.
export function useCreationProgrammeFiche(
  participant: Participant | undefined,
  programmesV2: ProgrammeV2[],
  createProgramme: ReturnType<typeof useProgrammeV2>['createProgramme'],
  /** Relit le programme actif (V1 et V2) après une création réussie. */
  recharger: () => Promise<unknown>,
) {
  const wizard = useProgrammeWizard();
  const ia = useProgrammeIA();

  // Sauvegarde du wizard ouvert depuis le mobile (voir handleAction, case
  // 'programme', dans ParticipantProfile.tsx) — même construction de payload que
  // ProgrammePage.tsx (handleSave), CREATION seulement : pas d'édition mobile pour
  // l'instant, l'entrée mobile ne s'ouvre que quand il n'y a pas encore de programme
  // actif (voir CarteProgramme.tsx).
  async function handleSaveWizardCreation() {
    const payload = payloadCreationProgramme(wizard.wizardData);

    const ok = await wizard.handleSave(async () => {
      const created = await createProgramme(payload);
      toast[created ? 'success' : 'error'](created ? 'Programme créé et partagé avec le bénéficiaire !' : 'Erreur lors de la création du programme');
      return created;
    });
    if (ok) await recharger();
  }

  // Génération IA — mobile uniquement (bouton de CarteProgramme.tsx), même
  // construction que ProgrammePage.tsx (genererProgrammeIA sans réponses de
  // clarification préexistantes puisqu'on repart d'un état vierge à chaque
  // ouverture, comme sur desktop).
  function ouvrirConfigIA() {
    if (participant) ia.ouvrirConfigIA(participant);
  }

  async function construireProgrammeIA(): Promise<ProgrammeIA> {
    if (!participant) throw new Error('Participant introuvable');

    const dernierBilan = dernierBilanDe(participant.bilans ?? []);
    const objectifLabel = libelleObjectifIA(ia.configIA, OBJECTIFS_IA);
    const reponsesTexte = texteReponsesIA(ia.questionsIA, ia.reponsesIA);

    const catalogue = await loadExercicesPraticien();

    return genererProgrammeStructure(
      participant,
      { objectif: objectifLabel, frequence: ia.configIA.frequence, duree: ia.configIA.duree, niveau: ia.configIA.niveau },
      reponsesTexte,
      catalogue,
      dernierBilan,
      programmesV2,
      ia.precisionsLibresIA,
    );
  }

  function genererProgrammeIA() {
    // Vérifié ici, AVANT genererProgramme() (qui passe generatingIA à true) :
    // une validation qui échoue doit rester instantanée, sans faire
    // apparaître même brièvement l'écran "L'IA génère le programme…".
    if (ia.configIA.objectif === 'personnalise' && !ia.configIA.objectifPersonnalise.trim()) {
      ia.setErrorIA("Précisez l'objectif personnalisé.");
      return;
    }
    ia.genererProgramme(construireProgrammeIA);
  }

  function regenererIA() {
    ia.regenererIA(construireProgrammeIA);
  }

  async function handleValiderEtCreerIA() {
    const ok = await ia.handleValiderEtCreerIA(async () => {
      if (!ia.programmePreview) return false;
      const payload = versPayloadCreateProgramme(ia.programmePreview, 'domicile', uuidv4);
      const created = await createProgramme(payload);
      toast[created ? 'success' : 'error'](created ? 'Programme généré et créé avec succès 🎉' : 'Erreur lors de la création du programme');
      return created;
    });
    if (ok) await recharger();
  }

  return {
    wizard, ia,
    ouvrirConfigIA, handleSaveWizardCreation, genererProgrammeIA, regenererIA, handleValiderEtCreerIA,
  };
}
