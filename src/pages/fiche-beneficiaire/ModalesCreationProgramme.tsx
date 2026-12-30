import type { Participant } from '../../types';
import { ProgrammeWizardModal } from '../../components/programme/ProgrammeWizard';
import type { useCreationProgrammeFiche } from '../../hooks/useCreationProgrammeFiche';

// Wizard ouvert depuis la fiche en mobile. Desktop garde
// ProgrammePage.tsx inchangée.
export function ModalesCreationProgramme({ participant, creation }: {
  participant: Participant;
  creation: ReturnType<typeof useCreationProgrammeFiche>;
}) {
  const { wizard } = creation;
  return (
    <>
      {wizard.showWizard && (
        <ProgrammeWizardModal
          step={wizard.step}
          onStepChange={wizard.setStep}
          data={wizard.wizardData}
          onChange={wizard.updateWizard}
          onClose={wizard.closeWizard}
          onSave={creation.handleSaveWizardCreation}
          saving={wizard.saving}
          isEditing={false}
          participant={participant}
        />
      )}

    </>
  );
}
