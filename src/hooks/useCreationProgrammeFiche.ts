import { toast } from 'sonner';
import { useProgrammeWizard } from './useProgrammeWizard';
import type { useProgrammeV2 } from './useProgrammeV2';
import { payloadCreationProgramme } from '../lib/creationProgramme';

// Création d'un programme depuis la fiche bénéficiaire, en MOBILE seulement
// la page Programme n'a pas d'équivalent mobile.
// Sorti de ParticipantProfile.tsx lors de son découpage (lots Q-11 / Q-71, 2026-12).
// Rendu : pages/fiche-beneficiaire/ModalesCreationProgramme.tsx.
export function useCreationProgrammeFiche(
  createProgramme: ReturnType<typeof useProgrammeV2>['createProgramme'],
) {
  const wizard = useProgrammeWizard();

  // Sauvegarde du wizard ouvert depuis le mobile (voir handleAction, case
  // 'programme', dans ParticipantProfile.tsx) — même construction de payload que
  // ProgrammePage.tsx (handleSave), CREATION seulement : pas d'édition mobile pour
  // l'instant, l'entrée mobile ne s'ouvre que quand il n'y a pas encore de programme
  // actif (voir CarteProgramme.tsx).
  async function handleSaveWizardCreation() {
    const payload = payloadCreationProgramme(wizard.wizardData);

    await wizard.handleSave(async () => {
      const created = await createProgramme(payload);
      toast[created ? 'success' : 'error'](created ? 'Programme créé et partagé avec le bénéficiaire !' : 'Erreur lors de la création du programme');
      return created;
    });
  }

  return { wizard, handleSaveWizardCreation };
}
