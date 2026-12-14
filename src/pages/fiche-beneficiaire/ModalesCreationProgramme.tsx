import type { Participant } from '../../types';
import { ProgrammeWizardModal } from '../../components/programme/ProgrammeWizard';
import { ConfigIAModal, PreviewIAModal } from '../../components/programme/ProgrammeIA';
import type { useCreationProgrammeFiche } from '../../hooks/useCreationProgrammeFiche';

// Wizard et génération IA ouverts depuis la fiche en mobile. Desktop garde
// ProgrammePage.tsx inchangée.
export function ModalesCreationProgramme({ participant, creation }: {
  participant: Participant;
  creation: ReturnType<typeof useCreationProgrammeFiche>;
}) {
  const { wizard, ia } = creation;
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

      {ia.showConfigIA && participant && (
        <ConfigIAModal
          participant={participant}
          config={ia.configIA}
          onChange={ia.updateConfigIA}
          onGenerer={creation.genererProgrammeIA}
          onClose={ia.fermerConfigIA}
          generating={ia.generatingIA}
          error={ia.errorIA}
          questions={ia.questionsIA}
          chargementQuestions={ia.chargementQuestionsIA}
          reponses={ia.reponsesIA}
          onReponseChange={ia.updateReponseIA}
          precisionsLibres={ia.precisionsLibresIA}
          onPrecisionsLibresChange={ia.setPrecisionsLibresIA}
        />
      )}

      {ia.showPreviewIA && ia.programmePreview && (
        <PreviewIAModal
          programme={ia.programmePreview}
          onChange={ia.setProgrammePreview}
          onValider={creation.handleValiderEtCreerIA}
          onRegenerer={creation.regenererIA}
          onModifierConfig={ia.modifierConfigDepuisPreview}
          onClose={ia.fermerPreviewIA}
          saving={ia.savingIA}
        />
      )}
    </>
  );
}
