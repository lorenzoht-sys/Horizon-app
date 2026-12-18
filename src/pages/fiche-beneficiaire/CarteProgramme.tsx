import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Download, Trash2, Dumbbell, LayoutTemplate, Bot, ChevronDown } from 'lucide-react';
import type { Participant, Programme, ProgrammeV2 } from '../../types';
import { chargerSettingsPraticien } from '../../lib/settingsPraticien';
import { loadExercicesPraticien } from '../../lib/bibliothequeExercices';
import { exportProgrammePDF } from '../../components/export/pdfALaDemande';
import { exercicesAffichesProgramme, detailExercice, pourcentageObjectif } from '../../lib/ficheBeneficiaire';
import { nomFichierProgramme } from '../../lib/nomFichierProgramme';

// Carte « Programme en cours » (ou « Programme » vide) de la fiche.
export function CarteProgramme({
  participant, programmeActif, programmesV2, seancesAutonomesStats, chargementProgrammesV2, isMobile,
  onSupprimer, onCreer, onUtiliserModele, onGenererIA,
}: {
  participant: Participant;
  programmeActif: Programme | null;
  programmesV2: ProgrammeV2[];
  seancesAutonomesStats: Record<string, { count: number }>;
  chargementProgrammesV2: boolean;
  isMobile: boolean;
  onSupprimer: () => void;
  onCreer: () => void;
  onUtiliserModele: () => void;
  onGenererIA: () => void;
}) {
  const navigate = useNavigate();
  const [pdfProgrammeEnCours, setPdfProgrammeEnCours] = useState(false);
  const [voirTousExercices, setVoirTousExercices] = useState(false);
  // Exercices re-sourcés depuis la V2 quand elle existe : voir lib/ficheBeneficiaire.ts.
  const activeProgV2 = programmesV2.find(p => p.actif) ?? null;
  const exercicesAffiches = exercicesAffichesProgramme(activeProgV2, programmeActif?.exercices ?? []);

  // PDF du programme en cours, sans passer par la page Programme. Même export que
  // ProgrammePage / EspacePatient (exportProgrammePDF normalise V1 et V2). La version V2
  // est préférée quand elle existe : une ligne V2 relue via useProgramme (forme V1) n'a
  // pas ses séances, d'où le bouton désactivé tant que useProgrammeV2 charge.
  async function handleTelechargerProgrammePDF() {
    if (!programmeActif || pdfProgrammeEnCours) return;
    setPdfProgrammeEnCours(true);
    try {
      const programme = programmesV2.find(p => p.id === programmeActif.id) ?? programmeActif;
      const nomProgramme = 'seances' in programme ? programme.nom : programme.titre;
      await exportProgrammePDF(
        { programme, exercices: await loadExercicesPraticien(), participant, settings: chargerSettingsPraticien() },
        nomFichierProgramme(participant.prenom, nomProgramme),
      );
    } catch (err) {
      console.error('Erreur export PDF programme:', err);
      toast.error('Impossible de générer le PDF du programme. Réessayez, ou ouvrez la page Programme.');
    } finally {
      setPdfProgrammeEnCours(false);
    }
  }

  return programmeActif ? (
      <div className="carte-fiche bg-white rounded-xl border border-gray-200/50 shadow-sm mb-4 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
          <div>
            <div className="titre-fiche text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 mb-1">Programme en cours</div>
            <div className="font-heading font-semibold text-dark text-[15px]">{programmeActif.titre}</div>
            <div className="text-[12px] text-gray-400 mt-0.5">
              Généré le {new Date(programmeActif.dateCreation).toLocaleDateString('fr-FR')}
              {exercicesAffiches.length > 0 && ` · ${exercicesAffiches.length} exercice${exercicesAffiches.length > 1 ? 's' : ''}`}
            </div>
            {(() => {
              const objectif = activeProgV2?.objectifSeancesAutonomes;
              if (!objectif) return null;
              const nb = seancesAutonomesStats[activeProgV2!.id]?.count ?? 0;
              const pct = pourcentageObjectif(nb, objectif);
              return (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] font-medium text-gray-500 whitespace-nowrap"><span className="emoji-fiche">🏃 </span>Séances autonomes : {nb}/{objectif}</span>
                  <div className="h-1.5 w-20 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleTelechargerProgrammePDF}
              disabled={pdfProgrammeEnCours || chargementProgrammesV2}
              aria-label="Télécharger le programme en PDF"
              className="text-xs font-medium text-primary border border-primary/30 hover:bg-primary/5 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Download size={12} /> {pdfProgrammeEnCours ? 'Génération…' : 'PDF'}
            </button>
            {/* Pas sur téléphone : la page Programme n'y existe pas (« Bientôt en version mobile ») ;
                « Voir tout » déplie les exercices ici (15/12/2026). */}
            {!isMobile && (
              <button
                onClick={() => navigate(`/participant/${participant.id}/programme`)}
                className="text-xs font-medium text-primary border border-primary/30 hover:bg-primary/5 px-3 py-1.5 rounded-lg transition-colors"
              >
                Voir complet →
              </button>
            )}
            <button
              onClick={onSupprimer}
              className="text-xs text-red-400 hover:text-red-600 border border-red-200 hover:border-red-400 px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1"
            >
              <Trash2 size={12} /> Supprimer
            </button>
          </div>
        </div>
        {exercicesAffiches.length > 0 && (() => {
          const APERCU = 4;
          const liste = voirTousExercices ? exercicesAffiches : exercicesAffiches.slice(0, APERCU);
          let derniereSeance: string | undefined;
          return (
            <div className="flex flex-col gap-2">
              {liste.map(ex => {
                const enteteSeance = ex.seanceNom && ex.seanceNom !== derniereSeance;
                if (enteteSeance) derniereSeance = ex.seanceNom;
                const detail = detailExercice(ex);
                return (
                  <div key={ex.id}>
                    {enteteSeance && (
                      <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-gray-400 mt-1.5 mb-1">{ex.seanceNom}</div>
                    )}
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
              {exercicesAffiches.length > APERCU && (
                <button
                  onClick={() => setVoirTousExercices(v => !v)}
                  className="flex items-center gap-1 text-[12px] font-medium text-primary pl-3.5 mt-0.5 self-start"
                >
                  <ChevronDown size={13} className={voirTousExercices ? 'rotate-180 transition-transform' : 'transition-transform'} />
                  {voirTousExercices ? 'Réduire' : `Voir tout (${exercicesAffiches.length})`}
                </button>
              )}
            </div>
          );
        })()}
        {programmeActif.objectif && (
          <div className="mt-2 text-[12px] italic" style={{ color: 'var(--color-ink-2)' }}>Objectif : {programmeActif.objectif}</div>
        )}
      </div>
    ) : (
      <div className="carte-fiche bg-white rounded-xl border border-gray-200/50 shadow-sm mb-4 p-5">
        <div className="titre-fiche text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 mb-1">Programme</div>
        <div className="text-[13px] text-gray-500 mb-3">Aucun programme en cours pour ce bénéficiaire.</div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onCreer}
            className="flex items-center gap-1.5 bg-primary text-white text-[13px] font-medium px-3.5 py-[7px] rounded-lg hover:bg-dark transition-colors"
          >
            <Dumbbell size={13} /> Créer un programme
          </button>
          <button
            onClick={onUtiliserModele}
            className="flex items-center gap-1.5 bg-white border border-gray-200 text-gray-600 text-[13px] font-medium px-3.5 py-[7px] rounded-lg hover:bg-gray-50 transition-colors"
          >
            <LayoutTemplate size={13} /> Utiliser un modèle
          </button>
          {/* Mobile uniquement : sur desktop, "Générer avec l'IA" vit déjà
              dans le header de ProgrammePage.tsx (bouton toujours visible,
              pas seulement à l'état vide) — ajouter ce bouton ici aussi
              changerait le rendu desktop de cette carte, hors périmètre de
              ce chantier. isMobile gate le RENDU du bouton, pas seulement
              son clic, pour qu'aucune différence n'existe côté desktop. */}
          {isMobile && (
            <button
              onClick={onGenererIA}
              className="flex items-center gap-1.5 bg-white border border-gray-200 text-gray-600 text-[13px] font-medium px-3.5 py-[7px] rounded-lg hover:bg-gray-50 transition-colors"
            >
              <Bot size={13} /> Générer avec l'IA
            </button>
          )}
        </div>
      </div>
  );
}
