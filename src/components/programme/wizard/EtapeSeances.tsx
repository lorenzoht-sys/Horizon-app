import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Plus, Trash2, Activity, LayoutTemplate, ChevronUp, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant, Exercice } from '../../../types';
import { loadExercicesPraticien, saveExercicePersonnalise } from '../../../lib/bibliothequeExercices';
import {
  categorieDbDepuisLibelle, patchMajSeance, patchAjouterSeance, patchSupprimerSeance, patchAjouterExercice,
  patchMajExercice, patchSupprimerExercice, patchDeplacerExercice, patchAjouterModele, type FormExercice, type FormSeance, type WizardData,
} from '../../../lib/programmeWizard';
import AjouterDepuisModele from './AjouterDepuisModele';
import ExerciceForm from './ExerciceForm';
import ExercicePickerModal from './ExercicePickerModal';
import { inputStyle, btnPrimary, btnSecondary, btnDeleteSmall } from './communs';

export default function EtapeSeances({ data, onChange, participant }: {
  data: WizardData;
  onChange: (d: Partial<WizardData>) => void;
  participant?: Participant;
}) {
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [choixModele, setChoixModele] = useState(false);
  const [allExercices, setAllExercices] = useState<Exercice[]>([]);
  useEffect(() => { loadExercicesPraticien().then(setAllExercices); }, []);

  function updateSeance(idx: number, patch: Partial<FormSeance>) {
    onChange(patchMajSeance(data, idx, patch));
  }

  function addSeance() {
    onChange(patchAjouterSeance(data));
  }

  function deleteSeance(idx: number) {
    onChange(patchSupprimerSeance(data, idx));
  }

  function addExerciceToSeance(seanceIdx: number, ex: FormExercice) {
    onChange(patchAjouterExercice(data, seanceIdx, ex));
  }

  function updateExercice(seanceIdx: number, exIdx: number, patch: Partial<FormExercice>) {
    onChange(patchMajExercice(data, seanceIdx, exIdx, patch));
  }

  function deleteExercice(seanceIdx: number, exIdx: number) {
    onChange(patchSupprimerExercice(data, seanceIdx, exIdx));
  }

  return (
    <div>
      {data.seances.length === 0 && (
        <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94A3B8' }}>
          <Activity size={36} style={{ margin: '0 auto 12px', display: 'block', opacity: 0.3 }} />
          <p style={{ fontSize: 14 }}>Ajoutez un bloc de séance pour commencer</p>
        </div>
      )}
      {data.seances.map((seance, sIdx) => (
        <div key={seance.tempId} style={{ background: 'white', border: '1px solid #E0EEEE', borderRadius: 14, padding: '16px', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <input
              value={seance.nom}
              onChange={e => updateSeance(sIdx, { nom: e.target.value })}
              placeholder="Nom du bloc (ex: Séance A)"
              style={{ ...inputStyle, flex: 1, fontWeight: 600 }}
            />
            <button onClick={() => deleteSeance(sIdx)} style={btnDeleteSmall} title="Supprimer ce bloc">
              <Trash2 size={13} />
            </button>
          </div>
          {seance.exercices.map((ex, exIdx) => (
            <div key={ex.tempId}>
              {/* Flèches plutôt que glisser-déposer : utilisables au doigt et au clavier. */}
              {seance.exercices.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: '#64748B', flex: 1 }}>Exercice {exIdx + 1}</span>
                  {([[-1, 'Monter', ChevronUp, exIdx === 0], [1, 'Descendre', ChevronDown, exIdx === seance.exercices.length - 1]] as const).map(([sens, verbe, Icone, bord]) => (
                    <button key={verbe} type="button" disabled={bord} onClick={() => onChange(patchDeplacerExercice(data, sIdx, exIdx, sens))}
                      aria-label={`${verbe} ${ex.nom || 'cet exercice'}`} title={verbe}
                      style={{ width: 40, height: 36, display: 'grid', placeItems: 'center', background: 'white', border: '1px solid #E0EEEE', borderRadius: 8, color: '#0D2B2B', cursor: bord ? 'default' : 'pointer', opacity: bord ? 0.35 : 1 }}>
                      <Icone size={16} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
              <ExerciceForm
                ex={ex}
                onChange={patch => updateExercice(sIdx, exIdx, patch)}
                onDelete={() => deleteExercice(sIdx, exIdx)}
                libExercice={ex.exerciceId ? allExercices.find(e => e.id === ex.exerciceId) : undefined}
              />
            </div>
          ))}
          <button onClick={() => setPickerFor(sIdx)} style={btnSecondary}>
            <Plus size={13} /> Ajouter un exercice
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button onClick={addSeance} style={btnPrimary}>
          <Plus size={15} /> Ajouter un bloc de séance
        </button>
        <button onClick={() => setChoixModele(true)} style={btnSecondary}>
          <LayoutTemplate size={14} /> Ajouter depuis un modèle
        </button>
      </div>
      {choixModele && <AjouterDepuisModele onAjouter={m => onChange(patchAjouterModele(data, m))} onClose={() => setChoixModele(false)} />}

      {pickerFor !== null && (
        <ExercicePickerModal
          participant={participant}
          onAdd={ex => addExerciceToSeance(pickerFor, ex)}
          onAddManual={async (ex, toLib) => {
            if (toLib) {
              const created = await saveExercicePersonnalise({
                nom: ex.nom,
                categorie: categorieDbDepuisLibelle(ex.categorie),
                description: ex.description,
                consigneSecurite: ex.conseilSecurite || undefined,
                niveaux: { debutant: '', intermediaire: ex.description, avance: '' },
                dureeEstimeeMinutes: 5,
              });
              if (created) {
                toast.success('Exercice sauvegardé dans la bibliothèque !');
              } else {
                toast.error('Erreur lors de la sauvegarde dans la bibliothèque');
              }
            }
            addExerciceToSeance(pickerFor, { ...ex, tempId: uuidv4() });
            setPickerFor(null);
          }}
          onClose={() => setPickerFor(null)}
        />
      )}
    </div>
  );
}
