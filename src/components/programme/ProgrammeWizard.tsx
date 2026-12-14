import { ChevronRight, ChevronLeft, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant } from '../../types';
import { erreurEtape, type WizardData } from '../../lib/programmeWizard';
import EtapeInfos from './wizard/EtapeInfos';
import EtapeSeances from './wizard/EtapeSeances';
import EtapePlanning from './wizard/EtapePlanning';
import EtapeRecapitulatif from './wizard/EtapeRecapitulatif';
import { btnPrimary, btnSecondary } from './wizard/communs';

// Wizard 4 étapes partagé entre la création/édition d'un programme réel
// (ProgrammePage.tsx, rattaché à un bénéficiaire) et d'un modèle réutilisable
// (ModelesProgrammePage.tsx, sans bénéficiaire). La prop estModele n'ajuste
// que les libellés — la structure de données (WizardData) et la logique du
// formulaire sont strictement identiques dans les deux cas.
//
// Découpé en décembre 2026 (lots Q-11/Q-71) : logique pure et types dans
// lib/programmeWizard.ts, étapes, formulaires et styles partagés dans ./wizard/.

const STEP_LABELS = ['Informations', 'Séances', 'Planning', 'Récapitulatif'];

interface ProgrammeWizardModalProps {
  step: number;
  onStepChange: (step: number) => void;
  data: WizardData;
  onChange: (patch: Partial<WizardData>) => void;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
  isEditing: boolean;
  participant?: Participant;
  estModele?: boolean;
}

export function ProgrammeWizardModal({
  step, onStepChange, data, onChange, onClose, onSave, saving, isEditing, participant, estModele,
}: ProgrammeWizardModalProps) {
  function handleNext() {
    const erreur = erreurEtape(step, data, estModele);
    if (erreur) {
      toast.error(erreur);
      return;
    }
    if (step < 4) onStepChange(step + 1);
  }

  const titre = estModele
    ? (isEditing ? 'Modifier le modèle' : 'Nouveau modèle')
    : (isEditing ? 'Modifier le programme' : 'Nouveau programme');

  const labelSauvegarder = estModele
    ? (isEditing ? '✅ Enregistrer les modifications' : '✅ Enregistrer le modèle')
    : (isEditing ? '✅ Enregistrer les modifications' : '✅ Sauvegarder et partager');

  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: 'rgba(0,0,0,0.45)',
      backdropFilter: 'blur(4px)',
      zIndex: 1100,
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '24px 16px',
      overflowY: 'auto',
    }}>
      <div style={{
        background: 'white',
        borderRadius: 20,
        width: '100%',
        maxWidth: 640,
        boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
        overflow: 'hidden',
      }}>
        {/* Header wizard */}
        <div style={{ background: 'var(--color-ink)', padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'white' }}>
              {titre} — Étape {step}/{STEP_LABELS.length}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
              {STEP_LABELS[step - 1]}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: 8, padding: 8, cursor: 'pointer', color: 'white' }}>
            <X size={16} />
          </button>
        </div>

        {/* Progress bar */}
        <div style={{ height: 3, background: '#E0EEEE' }}>
          <div style={{ height: '100%', background: 'var(--color-teal)', width: `${(step / STEP_LABELS.length) * 100}%`, transition: 'width 0.3s ease' }} />
        </div>

        {/* Contenu de l'étape */}
        <div style={{ padding: '24px', maxHeight: '60vh', overflowY: 'auto' }}>
          {step === 1 && <EtapeInfos data={data} onChange={onChange} estModele={estModele} participant={participant} />}
          {step === 2 && <EtapeSeances data={data} onChange={onChange} participant={participant} />}
          {step === 3 && <EtapePlanning data={data} onChange={onChange} />}
          {step === 4 && <EtapeRecapitulatif data={data} />}
        </div>

        {/* Navigation */}
        <div style={{
          padding: '16px 24px',
          borderTop: '1px solid #E5E7EB',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <button
            onClick={() => step > 1 ? onStepChange(step - 1) : onClose()}
            style={btnSecondary}
          >
            <ChevronLeft size={14} />
            {step > 1 ? 'Retour' : 'Annuler'}
          </button>

          {step < 4 ? (
            <button onClick={handleNext} style={btnPrimary}>
              Suivant <ChevronRight size={14} />
            </button>
          ) : (
            <button onClick={onSave} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>
              {saving ? 'Sauvegarde…' : labelSauvegarder}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
