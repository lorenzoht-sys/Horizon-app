import { useState, useMemo, useEffect } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Plus, X, Search } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant, Exercice } from '../../../types';
import { loadExercicesPraticien } from '../../../lib/bibliothequeExercices';
import { calculerAge } from '../../../lib/age';
import {
  CAT_DB_TO_LABEL, defaultsFromLibrary, defaultNiveauForPatient, filtrerExercices, newExercice, type FormExercice,
} from '../../../lib/programmeWizard';
import ExerciceForm from './ExerciceForm';
import { inputStyle, btnPrimary, btnSecondary } from './communs';

const PROFILE_CHIPS = [
  { value: 'tous',            label: 'Tous' },
  { value: 'fauteuil_roulant', label: '♿ Fauteuil' },
  { value: 'avc_hemiplegie',  label: 'AVC' },
  { value: 'parkinson',       label: 'Parkinson' },
  { value: 'sep',             label: 'SEP' },
];

const CAT_CHIPS = ['Tous', 'Équilibre', 'Force', 'Endurance', 'Souplesse', 'Coordination'];

export default function ExercicePickerModal({
  onAdd,
  onAddManual,
  onClose,
  participant,
  remplace,
  memo,
}: {
  onAdd: (ex: FormExercice) => void;
  onAddManual: (ex: FormExercice, saveToLib: boolean) => void;
  onClose: () => void;
  participant?: Participant;
  /** Nom de l'exercice remplacé : un seul choix, puis la fenêtre se ferme. */
  remplace?: string;
  memo?: ReactNode;
}) {
  const [tab, setTab] = useState<'biblio' | 'manual'>('biblio');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('Tous');
  const [profileFilter, setProfileFilter] = useState(
    participant?.profilHandicap ?? 'tous'
  );
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [manualEx, setManualEx] = useState<FormExercice>(newExercice());
  const [saveToLib, setSaveToLib] = useState(false);

  const [allExercices, setAllExercices] = useState<Exercice[]>([]);
  useEffect(() => { loadExercicesPraticien().then(setAllExercices); }, []);

  const materielBeneficiaire = (participant?.anamnese?.activitePhysique?.materielDisponible ?? []).filter(m => m.trim() !== '');
  const patientAge = participant?.dateNaissance ? calculerAge(participant.dateNaissance) : null;
  const isSenior = patientAge != null && patientAge >= 65;
  const suggestLabel =
    participant && (participant.profilHandicap || isSenior)
      ? `Filtré pour ${participant.prenom} ${participant.nom}${patientAge ? ` (${patientAge} ans)` : ''}`
      : null;

  const filtered = useMemo(
    () => filtrerExercices(allExercices, search, catFilter, profileFilter),
    [allExercices, search, catFilter, profileFilter],
  );

  const chipBtn = (active: boolean, dark?: boolean): CSSProperties => ({
    padding: '4px 10px', fontSize: 12, fontWeight: 600, borderRadius: 20,
    cursor: 'pointer', border: 'none',
    background: active ? (dark ? '#0D2B2B' : 'var(--color-teal)') : '#F1F5F9',
    color: active ? 'white' : '#374151',
  });

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1200, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: 16, padding: '24px 16px', overflowY: 'auto' }}>
      <div style={{ background: 'white', borderRadius: 20, width: '100%', maxWidth: 560, boxShadow: '0 24px 60px rgba(0,0,0,0.25)', display: 'flex', flexDirection: 'column', maxHeight: '88vh' }}>

        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #E0EEEE', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#0D2B2B' }}>{remplace ? `Remplacer « ${remplace} »` : 'Ajouter un exercice'}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <X size={18} color="#94A3B8" />
          </button>
        </div>

        {/* Matériel du bénéficiaire (compte rendu de Pierre, 25/11/2026) :
            le retrouver ici évite de le lui redemander. Simple rappel, sans
            filtrer les exercices (vocabulaires différents, voir
            src/lib/libellesBibliotheque.ts). */}
        {materielBeneficiaire.length > 0 && (
          <div data-testid="materiel-beneficiaire" style={{ padding: '8px 20px', background: '#F6FAFA', borderBottom: '1px solid #E0EEEE', fontSize: 12, color: '#3D4C5A', flexShrink: 0 }}>
            <span style={{ fontWeight: 700 }}>Matériel à disposition :</span> {materielBeneficiaire.join(', ')}
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid #E0EEEE', flexShrink: 0 }}>
          {(['biblio', 'manual'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} style={{
              flex: 1, padding: '11px', fontSize: 13, fontWeight: 600, background: 'none', border: 'none',
              cursor: 'pointer',
              color: tab === t ? 'var(--color-teal)' : '#94A3B8',
              borderBottom: tab === t ? '2px solid var(--color-teal)' : '2px solid transparent',
            }}>
              {t === 'biblio' ? '📚 Bibliothèque' : '✏️ Créer manuellement'}
            </button>
          ))}
        </div>

        {tab === 'biblio' ? (
          <>
            {/* Filtres */}
            <div style={{ padding: '12px 18px', borderBottom: '1px solid #E0EEEE', flexShrink: 0 }}>
              <div style={{ position: 'relative', marginBottom: 10 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8', pointerEvents: 'none' }} />
                <input
                  autoFocus
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Rechercher un exercice..."
                  style={{ ...inputStyle, paddingLeft: 32 }}
                />
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 10, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>Catégorie</div>
                <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 5 }}>
                  {CAT_CHIPS.map(c => (
                    <button key={c} onClick={() => setCatFilter(c)} style={chipBtn(catFilter === c)}>{c}</button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 10, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>Profil bénéficiaire</div>
                <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 5 }}>
                  {PROFILE_CHIPS.map(p => (
                    <button key={p.value} onClick={() => setProfileFilter(p.value)} style={chipBtn(profileFilter === p.value, true)}>{p.label}</button>
                  ))}
                </div>
              </div>
            </div>

            {/* Suggestion */}
            {suggestLabel && (
              <div style={{ padding: '7px 18px', background: '#F0F9F9', borderBottom: '1px solid #E0EEEE', fontSize: 12, color: 'var(--color-teal)', fontWeight: 600, flexShrink: 0 }}>
                ⭐ {suggestLabel} — {filtered.length} exercice{filtered.length > 1 ? 's' : ''}
              </div>
            )}

            {/* Liste */}
            <div style={{ overflowY: 'auto', flex: 1, padding: '10px 18px' }}>
              {filtered.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94A3B8', fontSize: 14 }}>
                  Aucun exercice correspondant
                </div>
              ) : filtered.map(ex => {
                const wasAdded = addedIds.has(ex.id);
                return (
                  <div key={ex.id} style={{
                    background: wasAdded ? '#F0F9F9' : 'white',
                    border: `1px solid ${wasAdded ? 'rgba(43,191,191,0.3)' : '#E0EEEE'}`,
                    borderRadius: 12, padding: '11px 14px', marginBottom: 8,
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#0D2B2B', marginBottom: 2 }}>{ex.nom}</div>
                      <div style={{ fontSize: 11, color: 'var(--color-teal)', fontWeight: 600, marginBottom: ex.niveaux?.intermediaire ? 3 : 0 }}>
                        {CAT_DB_TO_LABEL[ex.categorie] ?? ex.categorie}
                        {ex.profilsCompatibles && ex.profilsCompatibles.length > 0 && (
                          <span style={{ color: '#94A3B8', fontWeight: 400, marginLeft: 6 }}>
                            · {ex.profilsCompatibles.slice(0, 2).join(', ')}
                          </span>
                        )}
                      </div>
                      {ex.niveaux?.intermediaire && (
                        <div style={{ fontSize: 11, color: '#6B7280', lineHeight: 1.4 }}>{ex.niveaux.intermediaire}</div>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        const defaultNiveau = defaultNiveauForPatient(participant);
                        const formEx: FormExercice = { tempId: uuidv4(), ...defaultsFromLibrary(ex, defaultNiveau) };
                        onAdd(formEx);
                        setAddedIds(prev => new Set(prev).add(ex.id));
                      }}
                      style={{
                        flexShrink: 0, padding: '6px 12px', fontSize: 12, fontWeight: 700, borderRadius: 8,
                        cursor: 'pointer', border: 'none', whiteSpace: 'nowrap' as const,
                        background: wasAdded ? '#DCFCE7' : 'var(--color-teal)',
                        color: wasAdded ? '#166534' : 'white',
                      }}
                    >
                      {remplace ? 'Choisir' : wasAdded ? '✓ Ajouté' : '+ Ajouter'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{ padding: '12px 18px', borderTop: '1px solid #E0EEEE', flexShrink: 0 }}>
              <button onClick={onClose} style={{ ...btnSecondary, width: '100%', justifyContent: 'center' }}>
                Fermer {addedIds.size > 0 ? `(${addedIds.size} ajouté${addedIds.size > 1 ? 's' : ''})` : ''}
              </button>
            </div>
          </>
        ) : (
          /* Onglet manuel */
          <div style={{ padding: '18px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <ExerciceForm
              ex={manualEx}
              onChange={patch => setManualEx(prev => ({ ...prev, ...patch }))}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', color: '#374151' }}>
              <input
                type="checkbox"
                checked={saveToLib}
                onChange={e => setSaveToLib(e.target.checked)}
                style={{ accentColor: 'var(--color-teal)', width: 16, height: 16 }}
              />
              Sauvegarder aussi dans ma bibliothèque
            </label>
            <button
              onClick={() => {
                if (!manualEx.nom.trim()) { toast.error("Donnez un nom à l'exercice"); return; }
                onAddManual(manualEx, saveToLib);
              }}
              style={{ ...btnPrimary, justifyContent: 'center' }}
            >
              <Plus size={14} /> {remplace ? 'Mettre à la place' : 'Ajouter au bloc'}
            </button>
          </div>
        )}
      </div>
      {memo && <aside className="hidden lg:block" style={{ width: 340, flexShrink: 0, background: 'white', borderRadius: 20, maxHeight: '88vh', overflowY: 'auto' }}>{memo}</aside>}
    </div>
  );
}
