import { useState, useMemo } from 'react';
import { X, Upload, Download, AlertTriangle, FileSignature } from 'lucide-react';
import { toast } from 'sonner';
import { programmesEnCours } from '../../lib/ficheBeneficiaire';
import type { Participant, Structure } from '../../types';
import { useContrats } from '../../hooks/useContrats';
import { useProgrammeV2 } from '../../hooks/useProgrammeV2';
import { detecterTypeTemplate, type DetectionTemplate } from '../../utils/detecterTypeTemplate';
import { resumeDossier, valeursDeDepart } from '../../utils/formulaireStructure';
import { remplirEtTelechargerPdf } from '../../utils/remplirFormulairePdf';
import { useProgressionContrat } from '../../hooks/useProgressionContrat';
import { aujourdhui } from '../../lib/dates';

interface Props {
  patient: Participant;
  structure: Structure;
  onClose: () => void;
}

type Step = 1 | 2;

// Modèles sauvegardés (table templates_structure) retirés le 02/12/2026, lot 3 du nettoyage : la
// base ne gardait que les noms de champs, jamais le PDF, si bien qu'un modèle sauvegardé ne pouvait
// pas être rempli et exigeait de toute façon de recharger le fichier. Aucun n'existait en production.

export default function GenererCompteRenduModal({ patient, structure, onClose }: Props) {
  const { contrats } = useContrats();
  const { programmes: programmesV2 } = useProgrammeV2(patient.id);

  const contratActif = useMemo(
    () => contrats.find(c => c.participantId === patient.id && c.statut === 'actif') ?? null,
    [contrats, patient.id],
  );
  const programmes = useMemo(() => programmesEnCours(programmesV2), [programmesV2]);
  const progression = useProgressionContrat(contratActif);

  const [step, setStep] = useState<Step>(1);

  // Étape 1 — fichier de la structure
  const [templateDetection, setTemplateDetection] = useState<DetectionTemplate | null>(null);
  const [extracting, setExtracting] = useState(false);

  // Étape 2 — valeurs saisies, par nom de champ
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [exportEnCours, setExportEnCours] = useState(false);

  const resume = useMemo(
    () => resumeDossier(patient, contratActif, programmes, progression),
    [patient, contratActif, programmes, progression],
  );

  async function handleFileUpload(file: File) {
    setExtracting(true);
    try {
      const detection = await detecterTypeTemplate(file);
      setTemplateDetection(detection);
      setValeurs(detection.type === 'acroform' ? valeursDeDepart(detection.champs, patient) : {});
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

  function nomFichier(ext: string): string {
    const date = aujourdhui();
    return `CR-${structure.nom}_${patient.nom}-${patient.prenom}_${date}.${ext}`.replace(/\s+/g, '-');
  }

  async function telechargerPdfRempli() {
    if (templateDetection?.type !== 'acroform') return;
    setExportEnCours(true);
    try {
      // Une liste laissée vide n'est pas « choisie » : on n'envoie que ce qui est rempli.
      const remplies = Object.fromEntries(Object.entries(valeurs).filter(([, v]) => v.trim() !== ''));
      await remplirEtTelechargerPdf({ pdfBytes: templateDetection.pdfBytes, valeurs: remplies, filename: nomFichier('pdf') });
    } catch {
      toast.error('Le PDF n’a pas pu être créé. Vérifiez le formulaire de la structure.');
    } finally {
      setExportEnCours(false);
    }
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
            <div className="text-base font-bold text-dark">Remplir le formulaire de la structure</div>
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
              <p className="text-sm font-semibold text-gray-700">1. Choisir le formulaire de la structure</p>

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

          {/* Étape 2 — Remplissage */}
          {step === 2 && templateDetection?.type === 'acroform' && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-gray-700">2. Remplir les champs</p>
              <details className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5">
                <summary className="cursor-pointer text-sm font-semibold text-primary">Voir le résumé du dossier</summary>
                <p className="mt-2 text-[13px] leading-relaxed text-gray-700 whitespace-pre-line break-words select-text">{resume}</p>
              </details>
              <div className="space-y-2.5">
                {/* « autre » : boutons et signatures, que l'on ne peut pas remplir ici. */}
                {templateDetection.champs.filter(c => c.type !== 'autre').map((champ, i) => {
                  const id = `champ-structure-${i}`;
                  const choix = champ.type === 'checkbox' ? ['Oui', 'Non'] : champ.type === 'radio' || champ.type === 'dropdown' ? champ.options ?? [] : null;
                  const props = {
                    id, value: valeurs[champ.nom] ?? '',
                    onChange: (e: { target: { value: string } }) => setValeurs(prev => ({ ...prev, [champ.nom]: e.target.value })),
                    className: 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-primary',
                  };
                  return (
                    <div key={champ.nom}>
                      <label htmlFor={id} className="text-xs text-gray-500">{champ.nom}</label>
                      {choix && choix.length > 0
                        ? <select {...props}><option value="">Non renseigné</option>{choix.map(c => <option key={c} value={c}>{c}</option>)}</select>
                        : <textarea {...props} rows={1} />}
                    </div>
                  );
                })}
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
              <button type="button" onClick={() => void telechargerPdfRempli()} disabled={exportEnCours}
                className="flex items-center gap-1.5 bg-primary text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-40">
                <Download size={14} /> Télécharger le PDF rempli
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
