import { useState, useMemo } from 'react';
import { X, Upload, Download, RefreshCw, AlertTriangle, Loader2, FileSignature } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant, Structure } from '../../types';
import { useContrats } from '../../hooks/useContrats';
import { useProgramme } from '../../hooks/useProgramme';
import { useProgrammeV2 } from '../../hooks/useProgrammeV2';
import { detecterTypeTemplate, type DetectionTemplate } from '../../utils/detecterTypeTemplate';
import { analyserDonneesDisponibles, buildChampsAcroFormPrompt } from '../../utils/buildCompteRenduStructureContext';
import { identiteDe, reinsererIdentiteDans } from '../../utils/pseudonymiserIA';
import { remplirEtTelechargerPdf } from '../../utils/remplirFormulairePdf';
import { getAuthHeader } from '../../lib/supabase';
import { useProgressionContrat } from '../../hooks/useProgressionContrat';

interface Props {
  patient: Participant;
  structure: Structure;
  onClose: () => void;
}

type Step = 1 | 2 | 3 | 4;

// Modèles sauvegardés (table templates_structure) retirés le 02/12/2026, lot 3 du nettoyage : la
// base ne gardait que les noms de champs, jamais le PDF, si bien qu'un modèle sauvegardé ne pouvait
// pas être rempli et exigeait de toute façon de recharger le fichier. Aucun n'existait en production.

export default function GenererCompteRenduModal({ patient, structure, onClose }: Props) {
  const { contrats } = useContrats();
  const { programmes } = useProgramme(patient.id);
  // Corrige la lecture du programme actif pour un compte-rendu : un
  // programme créé via V2 laisse vide la colonne V1 `exercices` que lit
  // buildProgrammeText — voir lib/programmeActifV2.ts.
  const { programmes: programmesV2 } = useProgrammeV2(patient.id);

  const contratActif = useMemo(
    () => contrats.find(c => c.participantId === patient.id && c.statut === 'actif') ?? null,
    [contrats, patient.id],
  );
  const programmeActif = useMemo(() => programmes.find(p => p.actif) ?? null, [programmes]);
  const progression = useProgressionContrat(contratActif);

  const [step, setStep] = useState<Step>(1);

  // Étape 1 — fichier de la structure
  const [templateDetection, setTemplateDetection] = useState<DetectionTemplate | null>(null);
  const [extracting, setExtracting] = useState(false);

  // Étape 3/4 — génération
  const [generating, setGenerating] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [resultatChamps, setResultatChamps] = useState<Record<string, string> | null>(null);

  const apercu = useMemo(
    () => analyserDonneesDisponibles(patient, contratActif, programmeActif, progression),
    [patient, contratActif, programmeActif, progression],
  );

  async function handleFileUpload(file: File) {
    setExtracting(true);
    setErreur(null);
    try {
      const detection = await detecterTypeTemplate(file);
      setTemplateDetection(detection);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur lors de la lecture du fichier');
    } finally {
      setExtracting(false);
    }
  }

  function passerEtape2() {
    if (templateDetection?.type !== 'acroform') return;
    setStep(2);
  }

  async function lancerGeneration() {
    if (templateDetection?.type !== 'acroform') return;
    setStep(3);
    setGenerating(true);
    setErreur(null);
    try {
      const prompt = buildChampsAcroFormPrompt({ champs: templateDetection.champs, patient, structure, contratActif, programmeActif, programmesV2, progression });
      const res = await fetch('/api/claude', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
        body: JSON.stringify({ prompt, model: 'claude-sonnet-4-6' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur lors de la génération');
      let valeurs: Record<string, string>;
      try {
        // L'IA a écrit {{NOM}}, {{PRENOM}}, {{DATE_NAISSANCE}}… dans les champs
        // d'identité : l'identité réelle n'est inscrite qu'ici, dans le navigateur.
        valeurs = reinsererIdentiteDans(JSON.parse(data.text ?? '{}') as Record<string, string>, identiteDe(patient));
      } catch {
        throw new Error('Réponse de l\'IA invalide — réessayez.');
      }
      setResultatChamps(valeurs);
      setStep(4);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur inconnue lors de la génération');
    } finally {
      setGenerating(false);
    }
  }

  function nomFichier(ext: string): string {
    const date = new Date().toISOString().split('T')[0];
    return `CR-${structure.nom}_${patient.nom}-${patient.prenom}_${date}.${ext}`.replace(/\s+/g, '-');
  }

  async function telechargerPdfRempli() {
    if (templateDetection?.type !== 'acroform' || !resultatChamps) return;
    await remplirEtTelechargerPdf({ pdfBytes: templateDetection.pdfBytes, valeurs: resultatChamps, filename: nomFichier('pdf') });
  }

  return (
    // z-[1100], pas z-50 : même anti-motif que les modales du chantier
    // Bibliothèque, sous BarreNavigationMobile (z-index 100, App.tsx).
    // Correctif préventif — pas reproduit ici par un test qui échoue sans
    // lui : à l'étape 1 (aucun template), la modale reste courte (~374px à
    // 390×844) et n'atteint jamais la barre du bas dans ce flux. Gardé
    // cohérent avec le reste de l'app (même valeur que
    // ProgrammeWizardModal) plutôt que de laisser le même défaut connu.
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-[1100] p-4"
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-2xl w-full flex flex-col" style={{ maxWidth: 640, maxHeight: '90vh' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <div className="text-base font-bold text-dark">Générer un compte rendu structure</div>
            <div className="text-xs text-gray-400 mt-0.5">{patient.prenom} {patient.nom} · {structure.nom}</div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" type="button">
            <X size={20} />
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto flex-1">
          {/* Étape 1 — Choix du template */}
          {step === 1 && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-gray-700">1. Choisir le template de la structure</p>

              <div>
                <p className="text-xs text-gray-500 mb-1">Formulaire PDF de {structure.nom} :</p>
                <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-gray-200 rounded-xl py-6 cursor-pointer hover:border-primary/50 transition-colors">
                  <Upload size={20} className="text-gray-400" />
                  <span className="text-xs text-gray-500">{extracting ? 'Analyse en cours...' : 'Cliquer pour choisir un fichier'}</span>
                  <input type="file" accept=".pdf,.docx" className="hidden" disabled={extracting}
                    onChange={e => { const f = e.target.files?.[0]; if (f) void handleFileUpload(f); }} />
                </label>
                <p className="text-xs text-gray-400 mt-1.5">Formats supportés : PDF avec champs de formulaire (AcroForm)</p>
              </div>

              {templateDetection?.type === 'acroform' && (
                <div className="flex items-start gap-2 bg-primary/5 border border-primary/20 rounded-lg px-3 py-2 text-xs text-primary">
                  <FileSignature size={14} className="flex-shrink-0 mt-0.5" />
                  Formulaire PDF détecté — {templateDetection.champs.length} champ{templateDetection.champs.length > 1 ? 's' : ''} à remplir. Le PDF original sera rempli directement.
                </div>
              )}

              {templateDetection?.type === 'non_supporte' && (
                <div className="space-y-1.5">
                  <div className="flex items-start gap-2 bg-orange-50 border border-orange-100 rounded-lg px-3 py-2 text-xs text-orange-700">
                    <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                    {templateDetection.raison}
                  </div>
                  <p className="text-xs text-gray-400">
                    Votre structure ne fournit pas ce format ? Demandez-leur un PDF interactif (formulaire avec champs).
                  </p>
                </div>
              )}

            </div>
          )}

          {/* Étape 2 — Aperçu des données */}
          {step === 2 && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-gray-700">2. Données qui seront utilisées</p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="bg-gray-50 rounded-xl px-3 py-2.5">
                  <div className="text-gray-400 text-xs">Bilans</div>
                  <div className="font-semibold text-gray-800">{apercu.nbBilans} {apercu.dernierBilanDate ? `(dernier : ${apercu.dernierBilanDate})` : ''}</div>
                </div>
                <div className="bg-gray-50 rounded-xl px-3 py-2.5">
                  <div className="text-gray-400 text-xs">Progression</div>
                  <div className="font-semibold text-gray-800">{apercu.aProgression ? 'Disponible' : 'Non disponible'}</div>
                </div>
                <div className="bg-gray-50 rounded-xl px-3 py-2.5">
                  <div className="text-gray-400 text-xs">Séances</div>
                  <div className="font-semibold text-gray-800">
                    {apercu.nbSeancesRealisees != null ? `${apercu.nbSeancesRealisees} réalisées` : 'Non renseigné'}
                  </div>
                </div>
                <div className="bg-gray-50 rounded-xl px-3 py-2.5">
                  <div className="text-gray-400 text-xs">Programme actif</div>
                  <div className="font-semibold text-gray-800">{apercu.aProgrammeActif ? 'Oui' : 'Non'}</div>
                </div>
              </div>

              {apercu.avertissements.length > 0 && (
                <div className="space-y-1.5">
                  {apercu.avertissements.map((a, i) => (
                    <div key={i} className="flex items-start gap-2 bg-orange-50 border border-orange-100 rounded-lg px-3 py-2 text-xs text-orange-700">
                      <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                      {a}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Étape 3 — Génération en cours */}
          {step === 3 && (
            <div className="flex flex-col items-center justify-center gap-3 py-10">
              {generating ? (
                <>
                  <Loader2 size={28} className="animate-spin text-primary" />
                  <p className="text-sm text-gray-500">Génération du compte rendu en cours...</p>
                </>
              ) : erreur && (
                <>
                  <div className="flex items-start gap-2 bg-red-light border border-red-100 rounded-lg px-3 py-2 text-xs text-red-700">
                    <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                    {erreur}
                  </div>
                  <button type="button" onClick={lancerGeneration}
                    className="text-sm font-semibold text-primary border border-primary/30 hover:bg-primary/5 rounded-lg px-4 py-2 transition-colors">
                    Réessayer
                  </button>
                </>
              )}
            </div>
          )}

          {/* Étape 4 — Résultat */}
          {step === 4 && templateDetection?.type === 'acroform' && resultatChamps && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-gray-700">4. Champs du formulaire — modifiables avant export</p>
              <div className="space-y-2.5">
                {templateDetection.champs.map(champ => (
                  <div key={champ.nom}>
                    <label className="text-xs text-gray-500">{champ.nom}</label>
                    <input
                      type="text"
                      value={resultatChamps[champ.nom] ?? ''}
                      onChange={e => setResultatChamps(prev => ({ ...(prev ?? {}), [champ.nom]: e.target.value }))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between gap-2">
          {step === 1 && (
            <>
              <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-700">Annuler</button>
              <button type="button" disabled={templateDetection?.type !== 'acroform'} onClick={passerEtape2}
                className="bg-primary text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-40">
                Suivant
              </button>
            </>
          )}
          {step === 2 && (
            <>
              <button type="button" onClick={() => setStep(1)} className="text-sm text-gray-500 hover:text-gray-700">Retour</button>
              <button type="button" onClick={lancerGeneration}
                className="bg-primary text-white text-sm font-semibold px-4 py-2 rounded-xl">
                Générer le compte rendu
              </button>
            </>
          )}
          {step === 3 && (
            <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-700">Fermer</button>
          )}
          {step === 4 && (
            <>
              <button type="button" onClick={lancerGeneration}
                className="flex items-center gap-1.5 text-sm font-semibold text-gray-600 border border-gray-200 hover:bg-gray-50 rounded-xl px-3 py-2">
                <RefreshCw size={14} /> Régénérer
              </button>
              <button type="button" onClick={() => void telechargerPdfRempli()}
                className="flex items-center gap-1.5 text-sm font-semibold text-gray-700 border border-gray-200 hover:bg-gray-50 rounded-xl px-3 py-2">
                <Download size={14} /> PDF rempli
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
