import { dePrenom } from '../../lib/elision';
import { useState, useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import type { Bilan, Participant, TestKey } from '../../types';
import { generateClientMessage } from '../../utils/generateClientMessage';
import {
  sauvegarderBrouillon, getBrouillon, brouillonSupprimeDepuis,
  syncBrouillonToSupabase, oublierBrouillon,
  type BrouillonBilan,
} from '../../hooks/useBrouillonBilan';
import { utilisateurCourant } from '../../lib/session';
import Step1_Identity from './steps/Step1_Identity';
import ChoixDesTests from './ChoixDesTests';
import { testsAuDepart, testsRenseignes } from '../../lib/testsDuBilan';
import Step2_Physical from './steps/Step2_Physical';
import Step3_EnduranceMemory from './steps/Step3_EnduranceMemory';
import Step4_Notes from './steps/Step4_Notes';
import Step_ResultsIA from './steps/Step_ResultsIA';
import FormulaireBilanInitial, { type FormulaireFlat } from './FormulaireBilanInitial';
import { ALL_TESTS } from '../../data/profiles';
import { Check } from 'lucide-react';
import { EtapesFormulaire } from '../ui/EtapesFormulaire';
import { BTN_PRINCIPAL, BTN_SECONDAIRE } from '../ui/boutonsFormulaire';
import { remonterEnHaut } from '../../utils/remonterEnHaut';
import { libelleAge } from '../../lib/age';
import { aujourdhui } from '../../lib/dates';

type BilanForm = Omit<Bilan, 'id'>;

function emptyBilan(trimestre: number, date: string): BilanForm {
  return {
    date,
    type: trimestre === 0 ? 'initial' : 'trimestriel',
    trimestre,
    equilibre: { droite: null, gauche: null },
    chairStand30: null,
    handGrip: { droite: null, gauche: null },
    tug3m: null,
    souplesse: { methode: 'assis', valeur: null },
    tm6: {
      distanceMetres: null, fcAvant: null, fcApres: null, fc2min: null,
      spo2Avant: null, spo2Apres: null, spo22min: null, borgRPE: null,
      dureeMode: 'fixe', dureeCibleSecondes: 360, dureeReelleSecondes: null,
      nbPauses: 0, dureePausesSecondes: 0, notesPauses: '',
    },
    memoire: { scoreImmediat: null, scoreDiffere: null },
    douleurEva: null,
    notesProfessionnelles: '', objectifsSuivants: '', pointsVigilance: '', messageClient: '',
    notesBilan: undefined,
    interpretationIA: null,
    ...(trimestre === 0 ? { bilanInitialData: {} } : {}),
  };
}

function mergerBrouillon(empty: BilanForm, data: Partial<BilanForm>): BilanForm {
  return {
    ...empty,
    ...data,
    equilibre: { ...empty.equilibre, ...data.equilibre },
    handGrip:  { ...empty.handGrip,  ...data.handGrip  },
    tm6:       { ...empty.tm6,       ...data.tm6       },
    souplesse: { ...empty.souplesse, ...data.souplesse },
    memoire:   { ...empty.memoire,   ...data.memoire   },
  };
}

const STEPS_INITIAL      = ['Bilan initial', 'Tests', 'Résultats & IA', 'Finalisation'];
// Quatre étapes comme le premier bilan depuis le 22/12/2026 : les tests tenaient sur deux.
const STEPS_SUIVI        = ['Identification', 'Tests', 'Résultats & IA', 'Finalisation'];

interface Props {
  participant: Participant;
  onSave: (bilan: BilanForm) => Promise<void>;
  onCancel: () => void;
  brouillon?: BrouillonBilan | null;
  /** Modification d'un bilan enregistré : aucun brouillon, il écraserait celui d'un bilan en cours (24/12/2026). */
  edition?: boolean;
  /** Jour de la séance dont on saisit les résultats ; aujourd'hui sinon. */
  dateInitiale?: string | null;
  /** Enregistre la sélection habituelle du bénéficiaire (« Reproposer ces tests aux prochains bilans »). */
  onTestsHabituels: (tests: TestKey[]) => Promise<void>;
}

export default function BilanStepper({ participant, onSave, onCancel, brouillon, edition = false, dateInitiale, onTestsHabituels }: Props) {
  const nextTrimestre = participant.bilans.length;
  const isInitial     = nextTrimestre === 0;

  const [step, setStep] = useState<number>(() =>
    // Un brouillon d'avant le 22/12/2026 pouvait s'arrêter à une cinquième étape, qui n'existe plus.
    Math.min(brouillon?.etapeActuelle ?? 0, STEPS_SUIVI.length - 1));
  // Retour en haut à chaque changement d'étape (même correction que le
  // formulaire bénéficiaire, 25/11/2026 : « Suivant » laissait la page en bas).
  const hautRef = useRef<HTMLDivElement>(null);
  const etapeInitiale = useRef(true);
  useEffect(() => {
    if (etapeInitiale.current) { etapeInitiale.current = false; return; }
    remonterEnHaut(hautRef.current);
  }, [step]);
  const [form, setForm] = useState<BilanForm>(() => {
    const empty = emptyBilan(nextTrimestre, dateInitiale || aujourdhui());
    return brouillon?.data ? mergerBrouillon(empty, brouillon.data) : empty;
  });

  const STEPS = isInitial ? STEPS_INITIAL : STEPS_SUIVI;
  const LAST  = STEPS.length - 1;
  const previous = participant.bilans.at(-1) ?? null;

  // Tests de CE bilan. Les changer ne touche pas ce qui est saisi : un test rempli ne se retire plus.
  const [testsDuBilan, setTestsDuBilan] = useState<TestKey[]>(() => testsAuDepart(participant.testsActifs, form as Bilan, previous));
  function choisirTests(tests: TestKey[], garder: boolean) {
    setTestsDuBilan(ALL_TESTS.filter(t => tests.includes(t)));
    if (garder) {
      onTestsHabituels(tests).catch(err => {
        console.error('Sélection habituelle des tests non enregistrée :', err);
        toast.error('La sélection vaut pour ce bilan, mais n’a pas pu être gardée pour les suivants.');
      });
    }
  }

  // ── États de sauvegarde ───────────────────────────────────────────────────
  type SaveStatus = 'idle' | 'saving' | 'saved_local' | 'saved_cloud' | 'error';
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(brouillon && !edition ? 'saved_cloud' : 'idle');
  const [lastSaveTime, setLastSaveTime] = useState<Date | null>(
    brouillon ? new Date(brouillon.dateDerniereModif) : null
  );
  const [finalSaveError, setFinalSaveError] = useState<string | null>(null);
  const [isFinalSaving, setIsFinalSaving] = useState(false);
  const [praticienId, setPraticienId] = useState<string | null>(null);

  // Récupérer l'ID du praticien une seule fois
  useEffect(() => {
    utilisateurCourant().then((user) => {
      if (user) setPraticienId(user.id);
    });
  }, []);

  // Autosave localStorage — debounce 800ms, skip first render
  const debounceRef   = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isFirstRender = useRef(true);
  const enAttenteRef  = useRef(false);

  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    if (edition) return;
    clearTimeout(debounceRef.current);
    enAttenteRef.current = true;
    debounceRef.current = setTimeout(() => {
      enAttenteRef.current = false;
      sauvegarderBrouillon(participant.id, step, form);
      if (!getBrouillon(participant.id)) return;   // rien de saisi, rien de gardé
      setLastSaveTime(new Date());
      setSaveStatus('saved_local');
    }, 800);
    return () => clearTimeout(debounceRef.current);
  }, [form, step, participant.id, edition]);

  // Sync Supabase toutes les 30 secondes
  useEffect(() => {
    if (!praticienId || edition) return;
    const interval = setInterval(async () => {
      const current = getBrouillon(participant.id);
      if (!current) return;
      setSaveStatus('saving');
      const ok = await syncBrouillonToSupabase(participant.id, current, praticienId);
      setSaveStatus(ok ? 'saved_cloud' : 'saved_local');
      if (ok) setLastSaveTime(new Date());
    }, 30_000);
    return () => clearInterval(interval);
  }, [praticienId, participant.id, edition]);

  // Sauvegarde synchrone avant fermeture de page (localStorage)
  const stepRef = useRef(step);
  const formRef = useRef(form);
  useEffect(() => { stepRef.current = step; }, [step]);
  useEffect(() => { formRef.current = form; }, [form]);
  useEffect(() => {
    if (edition) return;
    const handler = () => sauvegarderBrouillon(participant.id, stepRef.current, formRef.current);
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [participant.id, edition]);

  // Démontage SANS fermeture de page — rotation du téléphone, qui remplace
  // l'interface mobile par la desktop (App.tsx). `beforeunload` ne se
  // déclenche pas, et le nettoyage du debounce annulait la sauvegarde en
  // attente : les dernières 800 ms de saisie étaient perdues. On l'écrit, sauf
  // si le brouillon a été supprimé volontairement depuis l'ouverture.
  useEffect(() => {
    if (edition) return;
    const ouverture = Date.now();
    const enAttente = enAttenteRef;
    const derniereEtape = stepRef;
    const dernierForm = formRef;
    return () => {
      if (enAttente.current && !brouillonSupprimeDepuis(participant.id, ouverture)) {
        sauvegarderBrouillon(participant.id, derniereEtape.current, dernierForm.current);
      }
    };
  }, [participant.id, edition]);

  function update(patch: Partial<BilanForm>) {
    setForm(f => ({ ...f, ...patch }));
  }

  const handleFlat = useCallback((flat: FormulaireFlat) => {
    setForm(f => ({
      ...f,
      bilanInitialData: { ...f.bilanInitialData, formulaireFlat: flat },
    }));
  }, []);

  function autoGenerateMessage() {
    update({ messageClient: generateClientMessage(participant.prenom, form as Bilan, previous, []) });
  }

  async function handleSave() {
    clearTimeout(debounceRef.current);
    setIsFinalSaving(true);
    setFinalSaveError(null);
    try {
      await onSave(form);
      // Le brouillon n'est nettoyé qu'APRÈS confirmation que la sauvegarde a réussi —
      // sinon une erreur d'enregistrement entraînerait aussi la perte du brouillon.
      if (!edition) void oublierBrouillon(participant.id);
    } catch (err) {
      console.error('Erreur enregistrement bilan:', err);
      setFinalSaveError(edition
        ? 'Les modifications n’ont pas pu être enregistrées. Gardez cette page ouverte et réessayez.'
        : 'Erreur lors de l\'enregistrement, réessayez — vos données sont conservées en brouillon.');
    } finally {
      setIsFinalSaving(false);
    }
  }

  // Sync immédiate à chaque changement d'étape
  async function handleNextStep() {
    if (edition) { setStep(s => s + 1); return; }
    sauvegarderBrouillon(participant.id, step + 1, form);
    if (praticienId) {
      setSaveStatus('saving');
      const current = getBrouillon(participant.id);
      if (current) {
        const ok = await syncBrouillonToSupabase(participant.id, { ...current, etapeActuelle: step + 1 }, praticienId);
        setSaveStatus(ok ? 'saved_cloud' : 'saved_local');
        if (ok) setLastSaveTime(new Date());
      }
    }
    setStep(s => s + 1);
  }

  // ── Rendu étapes ──────────────────────────────────────────────────────────

  function etapeTests() {
    return (
      <div className="space-y-8">
        <ChoixDesTests participant={participant} selection={testsDuBilan} remplis={testsRenseignes(form as Bilan)} onChoisir={choisirTests} />
        <Step2_Physical form={form} update={update} previous={previous} testsActifs={testsDuBilan} profilHandicap={participant.profilHandicap} beneficiaireNom={`${participant.prenom} ${participant.nom}`} dateNaissance={participant.dateNaissance} />
        <div className="border-t border-gray-100 pt-6">
          <Step3_EnduranceMemory form={form} update={update} previous={previous} testsActifs={testsDuBilan} profilHandicap={participant.profilHandicap} />
        </div>
      </div>
    );
  }

  function renderInitialStep() {
    switch (step) {
      case 0: return (
        <div className="space-y-4">
          {/* Date du bilan */}
          <div className="bg-white rounded-2xl border border-gray-100 p-4">
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Date du bilan</label>
            <input
              type="date"
              value={form.date}
              max={aujourdhui()}
              onChange={e => update({ date: e.target.value })}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
            <p className="text-xs text-gray-400 mt-1.5">Par défaut : aujourd'hui. Modifiable pour dater un bilan antérieur.</p>
          </div>
          {/* Résumé patient lecture seule */}
          <div className="bg-primary/8 border border-primary/20 rounded-xl px-4 py-3 flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
              style={{ background: '#1A5F9E' }}
            >
              {participant.prenom[0]}{participant.nom[0]}
            </div>
            <div>
              <p className="text-sm font-semibold text-dark">
                Bilan {dePrenom(participant.prenom)} {participant.nom}
              </p>
              <p className="text-xs text-gray-500">
                {libelleAge(participant.dateNaissance)}
                {participant.contexteClinic ? ` · ${participant.contexteClinic}` : ''}
              </p>
            </div>
          </div>
          <FormulaireBilanInitial
            onFlat={handleFlat}
            initialFlat={form.bilanInitialData?.formulaireFlat}
          />
        </div>
      );
      case 1: return etapeTests();
      case 2: return <Step_ResultsIA form={form} update={update} participant={participant} previous={previous} />;
      case 3: return <Step4_Notes form={form} update={update} onGenerateMessage={autoGenerateMessage} />;
    }
  }

  function renderTrimestrielStep() {
    switch (step) {
      case 0: return <Step1_Identity form={form} update={update} nextTrimestre={edition ? form.trimestre : nextTrimestre} />;
      case 1: return etapeTests();
      case 2: return <Step_ResultsIA form={form} update={update} participant={participant} previous={previous} />;
      case 3: return <Step4_Notes form={form} update={update} onGenerateMessage={autoGenerateMessage} />;
    }
  }

  return (
    <div ref={hautRef} className="max-w-2xl mx-auto charte-formulaire">
      <EtapesFormulaire etapes={STEPS} courante={step} />

      {/* Contenu */}
      <div className={`mb-6 ${isInitial && step === 0 ? '' : 'bg-white rounded-[20px] border border-[color:var(--trait)] p-5 sm:p-6'}`}>
        {isInitial ? renderInitialStep() : renderTrimestrielStep()}
      </div>

      {/* Navigation + indicateur sauvegarde */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={step === 0 ? onCancel : () => setStep(s => s - 1)}
          className={BTN_SECONDAIRE}
        >
          {step === 0 ? 'Annuler' : '← Retour'}
        </button>

        {/* Indicateur sauvegarde */}
        <div className="flex items-center gap-1.5 text-xs flex-1 justify-center">
          {saveStatus === 'saving' && (
            <><span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            <span className="text-amber-500">Sauvegarde...</span></>
          )}
          {saveStatus === 'saved_cloud' && lastSaveTime && (
            <><span className="inline-block w-1.5 h-1.5 rounded-full bg-green-400" />
            <span className="text-gray-400">☁️ Sauvegardé {lastSaveTime.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span></>
          )}
          {saveStatus === 'saved_local' && lastSaveTime && (
            <><span className="inline-block w-1.5 h-1.5 rounded-full bg-green-300" />
            <span className="text-gray-400">💾 Sauvegardé {lastSaveTime.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span></>
          )}
          {saveStatus === 'error' && (
            <><span className="inline-block w-1.5 h-1.5 rounded-full bg-orange-400" />
            <span className="text-orange-500">⚠️ Sauvegarde locale</span></>
          )}
        </div>

        {step < LAST ? (
          <button
            onClick={handleNextStep}
            className={BTN_PRINCIPAL}
          >
            Suivant →
          </button>
        ) : (
          <button
            onClick={handleSave}
            disabled={isFinalSaving}
            className={BTN_PRINCIPAL}
          >
            <Check size={16} />
            {isFinalSaving ? 'Enregistrement...' : 'Enregistrer le bilan'}
          </button>
        )}
      </div>

      {finalSaveError && (
        <p className="mt-3 text-sm text-red-600 text-right">{finalSaveError}</p>
      )}
    </div>
  );
}
