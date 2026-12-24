import { useState, useEffect, type ReactNode } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Plus, Trash2, Activity, LayoutTemplate, ChevronUp, ChevronDown, Copy, ArrowLeftRight } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant, Exercice } from '../../../types';
import { loadExercicesPraticien, saveExercicePersonnalise } from '../../../lib/bibliothequeExercices';
import {
  categorieDbDepuisLibelle, patchMajSeance, patchAjouterSeance, patchSupprimerSeance, patchAjouterExercice,
  patchMajExercice, patchSupprimerExercice, patchDeplacerExercice, patchDupliquerExercice, patchRemplacerExercice,
  patchDeplacerSeance, patchDupliquerSeance, patchAjouterModele, type FormExercice, type FormSeance, type WizardData,
} from '../../../lib/programmeWizard';
import AjouterDepuisModele from './AjouterDepuisModele';
import ExerciceForm from './ExerciceForm';
import ExercicePickerModal from './ExercicePickerModal';
import { inputStyle, btnPrimary, btnSecondary, btnDeleteSmall } from './communs';

// Boutons plutôt que glisser-déposer : utilisables au doigt et au clavier.
function BoutonIcone({ nom, titre, icone: Icone, onClick, inactif = false }: {
  nom: string; titre: string; icone: typeof Copy; onClick: () => void; inactif?: boolean;
}) {
  return (
    <button type="button" disabled={inactif} onClick={onClick} aria-label={nom} title={titre}
      style={{ width: 40, height: 36, flexShrink: 0, display: 'grid', placeItems: 'center', background: 'white', border: '1px solid #E0EEEE', borderRadius: 8, color: '#0D2B2B', cursor: inactif ? 'default' : 'pointer', opacity: inactif ? 0.35 : 1 }}>
      <Icone size={16} aria-hidden="true" />
    </button>
  );
}

export default function EtapeSeances({ data, onChange, participant, memo }: {
  data: WizardData;
  onChange: (d: Partial<WizardData>) => void;
  participant?: Participant;
  /** À savoir sur le bénéficiaire, gardé à côté du choix d'exercices. */
  memo?: ReactNode;
}) {
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [aRemplacer, setARemplacer] = useState<{ seance: number; ex: number } | null>(null);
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

  function fermerPicker() {
    setPickerFor(null);
    setARemplacer(null);
  }

  function placerExercice(ex: FormExercice) {
    if (aRemplacer) {
      onChange(patchRemplacerExercice(data, aRemplacer.seance, aRemplacer.ex, ex));
      fermerPicker();
    } else if (pickerFor !== null) {
      onChange(patchAjouterExercice(data, pickerFor, ex));
    }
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
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 12 }}>
            <input
              value={seance.nom}
              onChange={e => updateSeance(sIdx, { nom: e.target.value })}
              placeholder="Nom du bloc (ex: Séance A)"
              style={{ ...inputStyle, flex: '1 1 240px', width: 'auto', fontWeight: 600 }}
            />
            {data.seances.length > 1 && (<>
              <BoutonIcone nom={`Monter le bloc ${seance.nom}`} titre="Monter ce bloc" icone={ChevronUp} inactif={sIdx === 0} onClick={() => onChange(patchDeplacerSeance(data, sIdx, -1))} />
              <BoutonIcone nom={`Descendre le bloc ${seance.nom}`} titre="Descendre ce bloc" icone={ChevronDown} inactif={sIdx === data.seances.length - 1} onClick={() => onChange(patchDeplacerSeance(data, sIdx, 1))} />
            </>)}
            <BoutonIcone nom={`Dupliquer le bloc ${seance.nom}`} titre="Dupliquer ce bloc" icone={Copy} onClick={() => onChange(patchDupliquerSeance(data, sIdx))} />
            <button onClick={() => deleteSeance(sIdx)} style={btnDeleteSmall} title="Supprimer ce bloc">
              <Trash2 size={13} />
            </button>
          </div>
          {seance.exercices.map((ex, exIdx) => (
            <div key={ex.tempId}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 12, color: '#64748B', flex: 1 }}>Exercice {exIdx + 1}</span>
                <BoutonIcone nom={`Monter ${ex.nom || 'cet exercice'}`} titre={exIdx === 0 && sIdx > 0 ? 'Passer dans le bloc précédent' : 'Monter'} icone={ChevronUp}
                  inactif={exIdx === 0 && sIdx === 0} onClick={() => onChange(patchDeplacerExercice(data, sIdx, exIdx, -1))} />
                <BoutonIcone nom={`Descendre ${ex.nom || 'cet exercice'}`} titre={exIdx === seance.exercices.length - 1 && sIdx < data.seances.length - 1 ? 'Passer dans le bloc suivant' : 'Descendre'} icone={ChevronDown}
                  inactif={exIdx === seance.exercices.length - 1 && sIdx === data.seances.length - 1} onClick={() => onChange(patchDeplacerExercice(data, sIdx, exIdx, 1))} />
                <BoutonIcone nom={`Remplacer ${ex.nom || 'cet exercice'}`} titre="Remplacer par un autre exercice" icone={ArrowLeftRight} onClick={() => setARemplacer({ seance: sIdx, ex: exIdx })} />
                <BoutonIcone nom={`Dupliquer ${ex.nom || 'cet exercice'}`} titre="Dupliquer" icone={Copy} onClick={() => onChange(patchDupliquerExercice(data, sIdx, exIdx))} />
              </div>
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

      {(pickerFor !== null || aRemplacer) && (
        <ExercicePickerModal
          participant={participant}
          memo={memo}
          remplace={aRemplacer ? data.seances[aRemplacer.seance]?.exercices[aRemplacer.ex]?.nom || 'cet exercice' : undefined}
          onAdd={placerExercice}
          onAddManual={async (ex, toLib) => {
            if (toLib) await sauverDansBibliotheque(ex);
            placerExercice({ ...ex, tempId: uuidv4() });
            fermerPicker();
          }}
          onClose={fermerPicker}
        />
      )}
    </div>
  );
}

async function sauverDansBibliotheque(ex: FormExercice) {
  const created = await saveExercicePersonnalise({
    nom: ex.nom,
    categorie: categorieDbDepuisLibelle(ex.categorie),
    description: ex.description,
    consigneSecurite: ex.conseilSecurite || undefined,
    niveaux: { debutant: '', intermediaire: ex.description, avance: '' },
    dureeEstimeeMinutes: 5,
  });
  if (created) toast.success('Exercice sauvegardé dans la bibliothèque !');
  else toast.error('Erreur lors de la sauvegarde dans la bibliothèque');
}
