import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Download, Dumbbell, LayoutTemplate, Bot, ChevronDown } from 'lucide-react';
import type { Participant, ProgrammeV2 } from '../../types';
import { chargerSettingsPraticien } from '../../lib/settingsPraticien';
import { loadExercicesPraticien } from '../../lib/bibliothequeExercices';
import { exportProgrammePDF } from '../../components/export/pdfALaDemande';
import { exercicesAffichesProgramme, detailExercice, joursDuProgramme, pourcentageObjectif, programmesEnCours } from '../../lib/ficheBeneficiaire';
import { nomFichierProgramme } from '../../lib/nomFichierProgramme';

const CARTE = 'carte-fiche bg-white rounded-xl border border-gray-200/50 shadow-sm mb-4 p-5';
const TITRE = 'titre-fiche text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400';
const BOUTON = 'text-xs font-medium text-primary border border-primary/30 hover:bg-primary/5 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed';

/** Exercices montrés d'emblée selon le nombre de programmes : à trois ou plus, la fiche deviendrait une longue liste. */
const APERCU: Record<number, number> = { 1: 4, 2: 2 };

/** Un programme en cours. `apercu` : exercices montrés avant « Voir tout ». */
function ProgrammeEnCours({ programme, participant, nbFaites, apercu }: {
  programme: ProgrammeV2; participant: Participant; nbFaites: number; apercu: number;
}) {
  const [pdfEnCours, setPdfEnCours] = useState(false);
  const [voirTout, setVoirTout] = useState(false);
  const exercices = exercicesAffichesProgramme(programme);
  const objectifSeances = programme.objectifSeancesAutonomes;

  async function telechargerPDF() {
    setPdfEnCours(true);
    try {
      await exportProgrammePDF(
        { programme, exercices: await loadExercicesPraticien(), participant, settings: chargerSettingsPraticien() },
        nomFichierProgramme(participant.prenom, programme.nom),
      );
    } catch (err) {
      console.error('Erreur export PDF programme:', err);
      toast.error('Impossible de générer le PDF du programme. Réessayez, ou ouvrez la page Programme.');
    } finally {
      setPdfEnCours(false);
    }
  }

  return (
    <div data-testid="programme-en-cours" className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0">
          <div className="font-heading font-semibold text-dark text-[15px]">{programme.nom}</div>
          <div className="text-[12px] text-gray-500 mt-0.5">
            {joursDuProgramme(programme)}
            {exercices.length > 0 && ` · ${exercices.length} exercice${exercices.length > 1 ? 's' : ''}`}
          </div>
          {programme.objectif && <div className="text-[12px] italic mt-0.5" style={{ color: 'var(--color-ink-2)' }}>Objectif : {programme.objectif}</div>}
          {objectifSeances && (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-[11px] font-medium text-gray-500 whitespace-nowrap"><span className="emoji-fiche">🏃 </span>Séances autonomes : {nbFaites}/{objectifSeances}</span>
              <div className="h-1.5 w-20 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pourcentageObjectif(nbFaites, objectifSeances)}%` }} />
              </div>
            </div>
          )}
        </div>
        <button onClick={() => void telechargerPDF()} disabled={pdfEnCours} aria-label={`Télécharger « ${programme.nom} » en PDF`} className={BOUTON}>
          <Download size={12} /> {pdfEnCours ? 'Génération…' : 'PDF'}
        </button>
      </div>
      <div className="flex flex-col gap-2">
        {(voirTout ? exercices : exercices.slice(0, apercu)).map((ex, i) => {
          const enteteSeance = ex.seanceNom && ex.seanceNom !== exercices[i - 1]?.seanceNom;
          const detail = detailExercice(ex);
          return (
            <div key={ex.id}>
              {enteteSeance && <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-gray-400 mt-1.5 mb-1">{ex.seanceNom}</div>}
              <div className="flex items-start gap-2 text-[13px] text-gray-600">
                <span className="w-1.5 h-1.5 rounded-full bg-primary/50 flex-shrink-0 mt-1.5" />
                <div>
                  <span>{ex.nom}</span>
                  {detail && <span className="text-gray-400"> · {detail}</span>}
                  {ex.notes && <div className="text-[12px] text-gray-400 italic mt-0.5">{ex.notes}</div>}
                </div>
              </div>
            </div>
          );
        })}
        {exercices.length > apercu && (
          <button onClick={() => setVoirTout(v => !v)} aria-expanded={voirTout} className="flex items-center gap-1 text-[12px] font-medium text-primary mt-0.5 self-start">
            <ChevronDown size={13} className={voirTout ? 'rotate-180 transition-transform' : 'transition-transform'} />
            {voirTout ? 'Réduire' : `Voir tout (${exercices.length})`}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Les programmes que le bénéficiaire voit dans son espace : tous les actifs (23/12/2026 ; la carte n'en montrait qu'un,
 * sans dire qu'il y en avait d'autres). Modifier, désactiver et supprimer se font sur la page Programme, seul endroit
 * qui dit ce qu'une suppression efface.
 */
export function CarteProgramme({
  participant, programmes, seancesAutonomesStats, chargement, erreurLecture, onReessayer, isMobile, onCreer, onUtiliserModele, onGenererIA,
}: {
  participant: Participant;
  programmes: ProgrammeV2[];
  seancesAutonomesStats: Record<string, { count: number }>;
  chargement: boolean;
  /** Lecture ratée : on le dit, au lieu d'annoncer « aucun programme » et de proposer d'en créer un. */
  erreurLecture: boolean;
  onReessayer: () => void;
  isMobile: boolean;
  onCreer: () => void;
  onUtiliserModele: () => void;
  onGenererIA: () => void;
}) {
  const navigate = useNavigate();
  const enCours = programmesEnCours(programmes);
  const nbDesactives = programmes.length - enCours.length;
  const gerer = () => navigate(`/participant/${participant.id}/programme`);

  if (enCours.length === 0 && chargement) return <div className={`${CARTE} text-sm text-gray-400`}>Chargement du programme…</div>;

  if (enCours.length === 0 && erreurLecture) {
    return (
      <div className={CARTE}>
        <div className="text-[13px] text-gray-500 mb-3">Le programme n’a pas pu être chargé.</div>
        <button onClick={onReessayer} className="border border-gray-200 text-gray-600 text-[13px] font-medium px-3.5 py-[7px] rounded-lg hover:bg-gray-50 transition-colors">Réessayer</button>
      </div>
    );
  }

  if (enCours.length > 0) {
    return (
      <div className={CARTE}>
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className={TITRE}>{enCours.length > 1 ? `${enCours.length} programmes en cours` : 'Programme en cours'}</div>
          <button onClick={gerer} className={BOUTON}>{enCours.length > 1 ? 'Gérer les programmes →' : 'Gérer le programme →'}</button>
        </div>
        <div className="divide-y divide-gray-100">
          {enCours.map(p => (
            <ProgrammeEnCours key={p.id} programme={p} participant={participant} nbFaites={seancesAutonomesStats[p.id]?.count ?? 0} apercu={APERCU[enCours.length] ?? 0} />
          ))}
        </div>
      </div>
    );
  }

  const secondaire = 'flex items-center gap-1.5 bg-white border border-gray-200 text-gray-600 text-[13px] font-medium px-3.5 py-[7px] rounded-lg hover:bg-gray-50 transition-colors';
  return (
    <div className={CARTE}>
      <div className={`${TITRE} mb-1`}>Programme</div>
      <div className="text-[13px] text-gray-500 mb-3">
        Aucun programme en cours pour ce bénéficiaire.
        {nbDesactives > 0 && (
          <> <button onClick={gerer} className="text-primary underline">{nbDesactives > 1 ? `Voir les ${nbDesactives} programmes désactivés` : 'Voir le programme désactivé'}</button></>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onCreer} className="flex items-center gap-1.5 bg-primary text-white text-[13px] font-medium px-3.5 py-[7px] rounded-lg hover:bg-dark transition-colors">
          <Dumbbell size={13} /> Créer un programme
        </button>
        <button onClick={onUtiliserModele} className={secondaire}><LayoutTemplate size={13} /> Utiliser un modèle</button>
        {/* Téléphone seulement : sur ordinateur, l'IA est dans l'en-tête de la page Programme. */}
        {isMobile && <button onClick={onGenererIA} className={secondaire}><Bot size={13} /> Générer avec l'IA</button>}
      </div>
    </div>
  );
}
