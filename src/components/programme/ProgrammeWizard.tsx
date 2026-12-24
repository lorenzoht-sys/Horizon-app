import { useState } from 'react';
import { ChevronRight, ChevronLeft, UserRound, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant } from '../../types';
import { erreurEtape, premiereErreur, type WizardData } from '../../lib/programmeWizard';
import EtapeInfos from './wizard/EtapeInfos';
import EtapeSeances from './wizard/EtapeSeances';
import EtapePlanning from './wizard/EtapePlanning';
import EtapeRecapitulatif from './wizard/EtapeRecapitulatif';
import MemoBeneficiaire from './wizard/MemoBeneficiaire';
import { useMemoProgramme } from '../../hooks/useMemoProgramme';
import { btnPrimary, btnSecondary } from './wizard/communs';

// Wizard 4 étapes partagé entre la création/édition d'un programme réel
// (ProgrammePage.tsx, rattaché à un bénéficiaire) et d'un modèle réutilisable
// (ModelesProgrammePage.tsx, sans bénéficiaire). La prop estModele n'ajuste
// que les libellés — la structure de données (WizardData) et la logique du
// formulaire sont strictement identiques dans les deux cas.
//
// Découpé en décembre 2026 (lots Q-11/Q-71) : logique pure et types dans
// lib/programmeWizard.ts, étapes, formulaires et styles partagés dans ./wizard/.

//
// 24/12/2026 (retour de Pierre) : ce qu'il faut savoir du bénéficiaire reste à côté du programme ; en modification,
// les étapes sont des onglets et « Enregistrer » est toujours là, au lieu de quatre écrans à traverser.

const STEP_LABELS = ['Informations', 'Séances', 'Planning', 'Récapitulatif'];
const HAUTEUR_CONTENU = 'max(320px, calc(100dvh - 290px))';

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
  const memoDonnees = useMemoProgramme(estModele ? undefined : participant);
  const memo = memoDonnees && participant ? <MemoBeneficiaire memo={memoDonnees} prenom={participant.prenom} /> : null;
  // Écran étroit : le mémo prend la place du formulaire, qui reste monté (rien n'est perdu).
  const [memoOuvert, setMemoOuvert] = useState(false);
  const [depart] = useState(data);
  const [confirmeSortie, setConfirmeSortie] = useState(false);

  function fermer() {
    if (data !== depart && !confirmeSortie) { setConfirmeSortie(true); return; }
    onClose();
  }

  function enregistrer() {
    const erreur = premiereErreur(data, estModele);
    if (erreur) {
      toast.error(erreur.message);
      onStepChange(erreur.step);
      return;
    }
    onSave();
  }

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
      <div role="dialog" aria-modal="true" aria-label={titre} style={{
        background: 'white',
        borderRadius: 20,
        width: '100%',
        maxWidth: memo ? 1060 : 640,
        boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
        overflow: 'hidden',
      }}>
        {/* Header wizard */}
        <div style={{ background: 'var(--color-ink)', padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'white' }}>
              {isEditing ? titre : `${titre} — Étape ${step}/${STEP_LABELS.length}`}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
              {isEditing ? data.nom : STEP_LABELS[step - 1]}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            {memo && (
              <button type="button" onClick={() => setMemoOuvert(o => !o)} aria-pressed={memoOuvert} className="lg:hidden"
                style={{ minHeight: 40, padding: '0 12px', background: memoOuvert ? 'white' : 'rgba(255,255,255,0.1)', color: memoOuvert ? '#0D2B2B' : 'white', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                <UserRound size={14} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />{memoOuvert ? 'Programme' : 'À savoir'}
              </button>
            )}
            <button type="button" onClick={fermer} aria-label="Fermer" style={{ minWidth: 40, display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: 8, padding: 8, cursor: 'pointer', color: 'white' }}>
              <X size={16} />
            </button>
          </div>
        </div>

        {isEditing ? (
          <div style={{ display: 'flex', borderBottom: '1px solid #E0EEEE' }}>
            {STEP_LABELS.map((label, i) => (
              <button key={label} type="button" aria-current={step === i + 1 ? 'step' : undefined} onClick={() => { setMemoOuvert(false); onStepChange(i + 1); }}
                style={{ flex: '1 1 auto', minHeight: 44, padding: '10px 4px', background: 'none', border: 'none', borderBottom: `3px solid ${step === i + 1 ? 'var(--color-teal)' : 'transparent'}`, fontSize: 13, fontWeight: step === i + 1 ? 800 : 600, color: step === i + 1 ? '#0D2B2B' : '#5B6B79', cursor: 'pointer' }}>
                {label}
              </button>
            ))}
          </div>
        ) : (
          <div style={{ height: 3, background: '#E0EEEE' }}>
            <div style={{ height: '100%', background: 'var(--color-teal)', width: `${(step / STEP_LABELS.length) * 100}%`, transition: 'width 0.3s ease' }} />
          </div>
        )}

        {/* Contenu de l'étape, et le mémo à droite sur grand écran */}
        <div style={{ display: 'flex' }}>
          <div className={memoOuvert ? 'hidden lg:block' : undefined} style={{ flex: 1, minWidth: 0, padding: '24px', maxHeight: HAUTEUR_CONTENU, overflowY: 'auto' }}>
            {step === 1 && <EtapeInfos data={data} onChange={onChange} estModele={estModele} participant={participant} />}
            {step === 2 && <EtapeSeances data={data} onChange={onChange} participant={participant} memo={memo} />}
            {step === 3 && <EtapePlanning data={data} onChange={onChange} />}
            {step === 4 && <EtapeRecapitulatif data={data} />}
          </div>
          {memo && (
            <aside className={`${memoOuvert ? 'block w-full' : 'hidden'} lg:block lg:w-[340px] flex-shrink-0`}
              style={{ background: '#F8FBFB', borderLeft: '1px solid #E0EEEE', maxHeight: HAUTEUR_CONTENU, overflowY: 'auto' }}>
              {memo}
            </aside>
          )}
        </div>

        {/* Navigation */}
        <div style={{
          padding: '16px 24px',
          borderTop: '1px solid #E5E7EB',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          {confirmeSortie ? (
            <div role="alert" style={{ width: '100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: '#0D2B2B' }}>Quitter sans enregistrer vos modifications ?</span>
              <span style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setConfirmeSortie(false)} style={btnSecondary}>Continuer</button>
                <button onClick={onClose} style={{ ...btnSecondary, color: '#B42318' }}>Quitter</button>
              </span>
            </div>
          ) : (<>
          <button
            onClick={() => !isEditing && step > 1 ? onStepChange(step - 1) : fermer()}
            style={btnSecondary}
          >
            {!isEditing && <ChevronLeft size={14} />}
            {!isEditing && step > 1 ? 'Retour' : 'Annuler'}
          </button>

          {!isEditing && step < 4 ? (
            <button onClick={handleNext} style={btnPrimary}>
              Suivant <ChevronRight size={14} />
            </button>
          ) : (
            <button onClick={enregistrer} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>
              {saving ? 'Sauvegarde…' : labelSauvegarder}
            </button>
          )}
          </>)}
        </div>
      </div>
    </div>
  );
}
