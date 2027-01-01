import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { X, CheckCircle, NotebookPen, Plus, Trash2 } from 'lucide-react';
import type { Participant } from '../types';
import type { CompteRenduSeanceInsert, HumeurPatient, ProgressionSeance } from '../types/seance';
import { ecrireEtatSession, effacerEtatSession, lireEtatSession } from '../lib/etatSession';
import { toast } from 'sonner';
import { aujourdhui } from '../lib/dates';
import { rangerDictee } from '../lib/rangerDictee';
import DicteeCompteRendu from './DicteeCompteRendu';

// Compte rendu d'une séance, saisi ou dicté. Jusqu'au 30/12/2026, la voix partait au service de reconnaissance du
// navigateur, puis le texte à une IA, tous deux hors de l'hébergement HDS. Elle va désormais à notre propre moteur, et des
// règles rangent le texte dans les champs (src/lib/rangerDictee.ts). La saisie à la main reste toujours possible.

interface Props {
  participant: Participant;
  /** Noms des exercices de ses programmes : la dictée reprend leur orthographe exacte. */
  exercicesConnus: readonly string[];
  onClose: () => void;
  onSave: (data: CompteRenduSeanceInsert) => Promise<void>;
}

interface FormExercice {
  nom: string;
  series: string;
  repetitions: string;
  dureeSecondes: string;
  commentaire: string;
}

interface FormCR {
  dateSeance: string;
  dureeMinutes: string;
  exercicesRealises: FormExercice[];
  observations: string;
  douleursSignalees: string;
  humeurPatient: string;
  progression: string;
  pointsAttention: string;
  prochaineSeanceNotes: string;
  /** Texte de la dictée tel qu'entendu, gardé avec le compte rendu pour pouvoir vérifier. */
  dictee: string;
}

function emptyForm(): FormCR {
  return {
    dateSeance: aujourdhui(),
    dureeMinutes: '',
    exercicesRealises: [],
    observations: '',
    douleursSignalees: '',
    humeurPatient: '',
    progression: '',
    pointsAttention: '',
    prochaineSeanceNotes: '',
    dictee: '',
  };
}

const ajouter = (avant: string, apres: string) => [avant.trim(), apres.trim()].filter(Boolean).join('\n');
const enTexte = (n: number | null) => (n === null ? '' : String(n));

/** Une dictée complète le formulaire : elle ne remplace jamais ce qui est déjà écrit. */
function completer(f: FormCR, texte: string, exercicesConnus: readonly string[]): FormCR {
  const r = rangerDictee(texte, exercicesConnus);
  return {
    ...f,
    dureeMinutes: f.dureeMinutes || enTexte(r.dureeMinutes),
    exercicesRealises: [...f.exercicesRealises.filter(e => e.nom.trim()), ...r.exercices.map(e => ({
      nom: e.nom, series: enTexte(e.series), repetitions: enTexte(e.repetitions), dureeSecondes: enTexte(e.dureeSecondes), commentaire: e.commentaire,
    }))],
    observations: ajouter(f.observations, r.observations),
    douleursSignalees: ajouter(f.douleursSignalees, r.douleurs),
    humeurPatient: f.humeurPatient || (r.humeur ?? ''),
    progression: f.progression || (r.progression ?? ''),
    pointsAttention: ajouter(f.pointsAttention, r.attention),
    prochaineSeanceNotes: ajouter(f.prochaineSeanceNotes, r.prochaineFois),
    dictee: ajouter(f.dictee, texte),
  };
}

function Libelle({ children }: { children: ReactNode }) {
  return <span className="block mb-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wide">{children}</span>;
}

const inputCls = "w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary transition-colors";
const areaCls  = `${inputCls} resize-none`;
const selCls   = `${inputCls} bg-white`;

export default function CompteRenduPostSeance({ participant, exercicesConnus, onClose: fermerParent, onSave }: Props) {
  // Conservé si l'interface est remplacée (rotation du téléphone), voir src/lib/etatSession.ts.
  const cleSession = `compte_rendu_${participant.id}`;
  const [formData, setFormData] = useState<FormCR>(() => lireEtatSession<FormCR>(cleSession) ?? emptyForm());
  const [enCours, setEnCours] = useState(false);
  const [dicteeOccupee, setDicteeOccupee] = useState(false);
  const recevoirDictee = useCallback((texte: string) => setFormData(f => completer(f, texte, exercicesConnus)), [exercicesConnus]);

  useEffect(() => { ecrireEtatSession(cleSession, formData); }, [formData, cleSession]);

  // Fermeture explicite ou compte rendu enregistré : rien à reprendre.
  function onClose() {
    effacerEtatSession(cleSession);
    fermerParent();
  }

  // Un compte rendu sans contenu effacerait le rappel « prochaine séance » du précédent (src/lib/memoSeance.ts).
  const vide = formData.exercicesRealises.every(e => !e.nom.trim())
    && ![formData.observations, formData.douleursSignalees, formData.humeurPatient, formData.progression, formData.pointsAttention, formData.prochaineSeanceNotes].some(t => t.trim());

  async function handleValider() {
    setEnCours(true);
    try {
      await onSave({
        participantId: participant.id,
        dateSeance: formData.dateSeance,
        dureeMinutes: formData.dureeMinutes ? parseInt(formData.dureeMinutes) : null,
        transcriptionBrute: formData.dictee,
        exercicesRealises: formData.exercicesRealises.filter(e => e.nom.trim()).map(e => ({
          nom: e.nom,
          series: e.series ? parseInt(e.series) : null,
          repetitions: e.repetitions ? parseInt(e.repetitions) : null,
          dureeSecondes: e.dureeSecondes ? parseInt(e.dureeSecondes) : null,
          commentaire: e.commentaire || null,
        })),
        observations: formData.observations,
        douleursSignalees: formData.douleursSignalees || null,
        humeurPatient: (formData.humeurPatient as HumeurPatient) || null,
        progression: (formData.progression as ProgressionSeance) || null,
        pointsAttention: formData.pointsAttention || null,
        prochaineSeanceNotes: formData.prochaineSeanceNotes || null,
      });
      toast.success('Compte rendu enregistré');
      onClose();
    } catch (err) {
      console.error('Erreur sauvegarde:', err);
      toast.error('Le compte rendu n’a pas pu être enregistré. Votre saisie est gardée, réessayez.');
      setEnCours(false);
    }
  }

  function updateExercice(index: number, field: keyof FormExercice, value: string) {
    setFormData(prev => {
      const updated = [...prev.exercicesRealises];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, exercicesRealises: updated };
    });
  }

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[1300] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="titre-compte-rendu" className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl max-h-[95vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div>
            <h2 id="titre-compte-rendu" className="font-heading font-bold text-dark text-base inline-flex items-center gap-2"><NotebookPen size={17} aria-hidden="true" /> Compte rendu de séance</h2>
            <p className="text-xs text-gray-400 mt-0.5">{participant.prenom} {participant.nom}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="text-gray-400 hover:text-dark p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <DicteeCompteRendu onTexte={recevoirDictee} onOccupe={setDicteeOccupee} />
            {formData.dictee && (
              <details className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5">
                <summary className="cursor-pointer text-sm font-semibold text-primary">Voir ce qui a été entendu</summary>
                <p className="mt-2 text-[13px] leading-relaxed text-gray-700 whitespace-pre-line break-words">{formData.dictee}</p>
              </details>
            )}

            {/* Date + Durée */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Libelle>Date de la séance</Libelle>
                <input
                  type="date"
                  value={formData.dateSeance}
                  onChange={e => setFormData(p => ({ ...p, dateSeance: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <Libelle>Durée (min)</Libelle>
                <input
                  type="number" min="0"
                  value={formData.dureeMinutes}
                  onChange={e => setFormData(p => ({ ...p, dureeMinutes: e.target.value }))}
                  placeholder="ex: 45"
                  className={inputCls}
                />
              </div>
            </div>

            {/* Exercices */}
            <div>
              <Libelle>Exercices réalisés</Libelle>
              <div className="space-y-2">
                {formData.exercicesRealises.map((ex, i) => (
                  <div key={i} className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={ex.nom}
                        onChange={e => updateExercice(i, 'nom', e.target.value)}
                        placeholder="Nom de l'exercice"
                        className="flex-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-primary transition-colors"
                      />
                      <button type="button" aria-label={`Retirer ${ex.nom || "l'exercice"}`} onClick={() => setFormData(p => ({ ...p, exercicesRealises: p.exercicesRealises.filter((_, idx) => idx !== i) }))} className="text-gray-400 hover:text-red-500 transition-colors p-1">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { field: 'series' as const,        placeholder: 'Séries' },
                        { field: 'repetitions' as const,   placeholder: 'Rép.' },
                        { field: 'dureeSecondes' as const, placeholder: 'Durée (s)' },
                      ]).map(({ field, placeholder }) => (
                        <input
                          key={field}
                          type="number" min="0"
                          value={ex[field]}
                          onChange={e => updateExercice(i, field, e.target.value)}
                          placeholder={placeholder}
                          className="border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-primary text-center transition-colors"
                        />
                      ))}
                    </div>
                    <input
                      type="text"
                      value={ex.commentaire}
                      onChange={e => updateExercice(i, 'commentaire', e.target.value)}
                      placeholder="Commentaire (optionnel)"
                      className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-primary transition-colors"
                    />
                  </div>
                ))}
                <button
                  onClick={() => setFormData(p => ({ ...p, exercicesRealises: [...p.exercicesRealises, { nom: '', series: '', repetitions: '', dureeSecondes: '', commentaire: '' }] }))}
                  className="flex items-center gap-1.5 text-xs text-primary font-semibold border border-primary/30 px-3 py-2 rounded-xl hover:bg-primary/5 transition-colors w-full justify-center"
                >
                  <Plus size={12} /> Ajouter un exercice
                </button>
              </div>
            </div>

            {/* Observations */}
            <div>
              <Libelle>Observations générales</Libelle>
              <textarea rows={3} value={formData.observations} onChange={e => setFormData(p => ({ ...p, observations: e.target.value }))} placeholder="Observations sur la séance…" className={areaCls} />
            </div>

            {/* Humeur + Progression */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Libelle>Humeur</Libelle>
                <select value={formData.humeurPatient} onChange={e => setFormData(p => ({ ...p, humeurPatient: e.target.value }))} className={selCls}>
                  <option value="">— Non précisé —</option>
                  <option value="très bien">😊 Très bien</option>
                  <option value="bien">🙂 Bien</option>
                  <option value="moyen">😐 Moyen</option>
                  <option value="fatigué">😓 Fatigué</option>
                </select>
              </div>
              <div>
                <Libelle>Progression</Libelle>
                <select value={formData.progression} onChange={e => setFormData(p => ({ ...p, progression: e.target.value }))} className={selCls}>
                  <option value="">— Non précisé —</option>
                  <option value="en progrès">📈 En progrès</option>
                  <option value="stable">➡️ Stable</option>
                  <option value="régression">📉 Régression</option>
                </select>
              </div>
            </div>

            {/* Douleurs */}
            <div>
              <Libelle>Douleurs signalées</Libelle>
              <textarea rows={formData.douleursSignalees.length > 60 ? 3 : 1} value={formData.douleursSignalees} onChange={e => setFormData(p => ({ ...p, douleursSignalees: e.target.value }))} placeholder="Aucune douleur signalée" className={areaCls} />
            </div>

            {/* Points d'attention */}
            <div>
              <Libelle>Points d'attention</Libelle>
              <textarea rows={2} value={formData.pointsAttention} onChange={e => setFormData(p => ({ ...p, pointsAttention: e.target.value }))} placeholder="Alertes ou points à surveiller…" className={areaCls} />
            </div>

            {/* Notes prochaine séance */}
            <div>
              <Libelle>À prévoir la prochaine fois</Libelle>
              <textarea rows={2} value={formData.prochaineSeanceNotes} onChange={e => setFormData(p => ({ ...p, prochaineSeanceNotes: e.target.value }))} placeholder="Rappelé sur la fiche et à l’accueil avant la prochaine séance" className={areaCls} />
            </div>
        </div>

        <div className="flex-shrink-0 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-100 bg-white rounded-b-3xl sm:rounded-b-2xl flex gap-3">
          <button type="button" onClick={onClose} disabled={enCours} className="border border-gray-200 text-gray-600 px-4 py-3 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-50">
            Annuler
          </button>
          <button type="button" onClick={() => void handleValider()} disabled={enCours || dicteeOccupee || vide || !formData.dateSeance}
            className="flex-1 flex items-center justify-center gap-2 bg-primary text-white py-3 rounded-xl text-sm font-semibold hover:bg-dark transition-colors disabled:opacity-50">
            <CheckCircle size={16} /> {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  );
}
