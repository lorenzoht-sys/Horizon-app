import { useState, useEffect, useMemo } from 'react';
import { chargerSettingsPraticien } from '../lib/settingsPraticien';
import { useParams, Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import { ArrowLeft } from 'lucide-react';
import { useParticipants } from '../hooks/useParticipants';
import { useProgramme } from '../hooks/useProgramme';
import { useProgrammeV2 } from '../hooks/useProgrammeV2';
import { useProgrammeWizard } from '../hooks/useProgrammeWizard';
import { useProgrammeIA } from '../hooks/useProgrammeIA';
import { useDevice } from '../hooks/useDevice';
import { ProgrammeWizardModal } from '../components/programme/ProgrammeWizard';
import { ConfigIAModal, PreviewIAModal, OBJECTIFS_IA } from '../components/programme/ProgrammeIA';
import { genererProgrammeStructure, versPayloadCreateProgramme, type ProgrammeIA } from '../utils/genererProgrammeIA';
import { loadExercicesPraticien } from '../lib/bibliothequeExercices';
import { useContrats } from '../hooks/useContrats';
import { useStructures } from '../hooks/useStructures';
import { useAgenda } from '../hooks/useAgenda';
import { useContextesBilans } from '../hooks/useContextesBilans';
import ModalArchiverBeneficiaire from '../components/participant/ModalArchiverBeneficiaire';
import { messageArchivage } from '../lib/archivage';
import SectionBilansAuto from '../components/participant/SectionBilansAuto';
import SectionSuiviBilans from '../components/participant/SectionSuiviBilans';
import { useCompteRenduSeance } from '../hooks/useCompteRenduSeance';
import { getBrouillon } from '../hooks/useBrouillonBilan';
import PageWrapper from '../components/layout/PageWrapper';
import ContratsTab from '../components/participant/ContratsTab';
import CoursCollectifsTab from '../components/participant/CoursCollectifsTab';
import DocumentsTab from '../components/participant/DocumentsTab';
import { useCoursCollectifs } from '../hooks/useCoursCollectifs';
import { entreesCoursDuParticipant } from '../lib/coursCollectifs';
import DicteePostSeance from '../components/DicteePostSeance';
import ModalEspacePatient from '../components/participant/ModalEspacePatient';
import AppliquerModeleModal from '../components/programme/AppliquerModeleModal';
import { exportDossierPraticien } from '../utils/pdfALaDemande';
import { toast } from 'sonner';
import { getAuthHeader } from '../lib/supabase';
import { chargerRetoursSeance, chargerSeancesStats, ressentisPreoccupants, type RetourSeance, type SeancePatientStat } from '../lib/suiviBeneficiaire';
import { patientAccesPraticien } from '../lib/patientApi';
import { getContreIndications } from '../lib/anamnese';
import { libelleAge } from '../lib/age';
import { CarteDisponibilites } from './fiche-beneficiaire/CarteDisponibilites';
import { CarteJournalFusion } from './fiche-beneficiaire/CarteJournalFusion';
import { CarteProfilFonctionnel } from './fiche-beneficiaire/CarteProfilFonctionnel';
import { CarteSante } from './fiche-beneficiaire/CarteSante';
import { CarteAutonomieObjectifs } from './fiche-beneficiaire/CarteAutonomieObjectifs';
import { CarteStats } from './fiche-beneficiaire/CarteStats';
import { SectionRappelsPatient } from './fiche-beneficiaire/SectionRappelsPatient';
import { TabsSection } from './fiche-beneficiaire/TabsSection';
import { type TabId } from './fiche-beneficiaire/communs';
import { progressionContrat } from '../lib/progressionContrat';
import { ongletFicheInitial, couleurAvatar, calculerImc, prochaineSeanceDe } from '../lib/ficheBeneficiaire';
import { OngletAssiduite } from './fiche-beneficiaire/OngletAssiduite';
import { OngletBilans } from './fiche-beneficiaire/OngletBilans';
import { CarteProgramme } from './fiche-beneficiaire/CarteProgramme';
import { ModalSupprimerProgramme, ModalSupprimerBeneficiaire } from './fiche-beneficiaire/ModalesSuppression';
import { payloadCreationProgramme, dernierBilanDe, libelleObjectifIA, texteReponsesIA } from '../lib/creationProgramme';
import { IdentiteBeneficiaire } from './fiche-beneficiaire/IdentiteBeneficiaire';
import { MenusFiche } from './fiche-beneficiaire/MenusFiche';
import { BarreActionsFiche } from './fiche-beneficiaire/BarreActionsFiche';

export default function ParticipantProfile() {
  const { id } = useParams<{ id: string }>();
  const { participants, loading: chargementParticipants, updateParticipant, deleteParticipant, deleteBilan, geocodeParticipant, archiverParticipant } = useParticipants();
  const { programmeActif, deleteProgramme, reload: reloadProgrammeActif } = useProgramme(id ?? '');
  const { programmes: programmesV2, seancesAutonomesStats, loading: chargementProgrammesV2, reload: reloadProgrammesV2, createProgramme } = useProgrammeV2(id ?? '');
  const { isMobile } = useDevice();
  const {
    showWizard: showWizardCreation, step: stepWizardCreation, setStep: setStepWizardCreation,
    wizardData: wizardDataCreation, saving: savingWizardCreation,
    updateWizard: updateWizardCreation, openWizard: openWizardCreation,
    closeWizard: closeWizardCreation, handleSave: handleSaveWizardCreationBase,
  } = useProgrammeWizard();
  const {
    showConfigIA, configIA, generatingIA, errorIA, savingIA,
    questionsIA, reponsesIA, chargementQuestionsIA, precisionsLibresIA,
    showPreviewIA, programmePreview, setProgrammePreview,
    updateConfigIA, updateReponseIA, setPrecisionsLibresIA, setErrorIA,
    ouvrirConfigIA: ouvrirConfigIABase, fermerConfigIA, genererProgramme,
    fermerPreviewIA, modifierConfigDepuisPreview, regenererIA: regenererIABase,
    handleValiderEtCreerIA: handleValiderEtCreerIABase,
  } = useProgrammeIA();
  const { contrats } = useContrats();
  const { structures } = useStructures();
  const { seances } = useAgenda();
  const { coursCollectifs, participations: participationsCours, loading: chargementCours } = useCoursCollectifs();
  const navigate = useNavigate();
  const settings = chargerSettingsPraticien();

  const [menuOuvert, setMenuOuvert]         = useState(false);
  const [confirmDelete, setConfirmDelete]   = useState(false);
  const [confirmArchivage, setConfirmArchivage] = useState(false);
  const [archivageEnCours, setArchivageEnCours] = useState(false);
  const [confirmDeleteProg, setConfirmDeleteProg] = useState(false);
  // « Dicter une séance » depuis le tableau de bord (23/11/2026) : la fiche s'ouvre avec la dictée.
  // L'état de navigation est vidé aussitôt, pour qu'un retour arrière ne la rouvre pas.
  const location = useLocation();
  const [showDictee, setShowDictee]         = useState(() => (location.state as { ouvrir?: string } | null)?.ouvrir === 'dictee');
  useEffect(() => {
    if ((location.state as { ouvrir?: string } | null)?.ouvrir === 'dictee') navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);
  const [exportingDossier, setExportingDossier] = useState(false);
  const [showEspacePatient, setShowEspacePatient] = useState(false);
  const [ouvertureEspacePatient, setOuvertureEspacePatient] = useState(false);
  const [showModeleModal, setShowModeleModal] = useState(false);
  // ?onglet=contrats : accès direct depuis le contrôle de la facturation (2026-11-19).
  const [params] = useSearchParams();
  const ongletDemande = params.get('onglet');
  const [activeTab, setActiveTab]           = useState<TabId>(ongletFicheInitial(ongletDemande));
  const [seancesStats, setSeancesStats]     = useState<SeancePatientStat[]>([]);
  const [retours, setRetours]               = useState<RetourSeance[]>([]);

  useEffect(() => {
    if (!id) return;
    void chargerRetoursSeance(id).then(data => { if (data) setRetours(data); });
  }, [id]);

  useEffect(() => {
    if (!id) return;
    // Toujours remplacer l'état, même par une liste vide : sinon, en passant
    // d'une fiche à une autre sans démontage, les séances du bénéficiaire
    // précédent resteraient affichées (2026-11-10).
    void chargerSeancesStats(id).then(setSeancesStats);
  }, [id]);

  const alerteRessentis = useMemo(() => ressentisPreoccupants(retours), [retours]);

  const participant = participants.find(p => p.id === id);
  const { compteRendus, ajouterCompteRendu } = useCompteRenduSeance(participant?.id ?? '');
  // Avant le retour anticipé ci-dessous : un hook ne peut pas être appelé après un `return`.
  const entreesCours = useMemo(
    () => entreesCoursDuParticipant(coursCollectifs, participationsCours, id ?? ''),
    [coursCollectifs, participationsCours, id],
  );
  // Échéance du prochain bilan : même règle que l'accueil (fréquence de la fiche, bilan planifié,
  // archivage), calculée avant le retour anticipé (règle des hooks).
  const seulBeneficiaire = useMemo(() => (participant ? [participant] : []), [participant]);
  const [versionSuiviBilans, setVersionSuiviBilans] = useState(0);
  const contextesBilans = useContextesBilans(seulBeneficiaire, seances, new Date().toISOString().slice(0, 10), versionSuiviBilans);

  // Fiche UNIQUE depuis le 2026-09-13 : servie telle quelle sous 768 px
  // (App.tsx, estRouteInterfaceUnique). ParticipantProfileMobile, montée ici
  // sous `md:hidden`, n'était jamais visible — cette page n'était jamais
  // affichée sous 768 px — mais chargeait ses données en double.
  if (!participant) return (
    <PageWrapper>
      <div className="text-center py-20 text-gray-400">
        {chargementParticipants ? 'Chargement…' : 'Participant introuvable'}
      </div>
    </PageWrapper>
  );

  const sortedBilans   = [...participant.bilans].sort((a, b) => a.date.localeCompare(b.date));
  const bilanInitial   = participant.bilans.find(b => b.type === 'initial') ?? null;
  const contreIndicationsTexte: string | null = getContreIndications(participant, bilanInitial).detail;
  const latestBilan    = sortedBilans[sortedBilans.length - 1] ?? null;
  const contratActif   = contrats.find(c => c.participantId === participant.id && c.statut === 'actif') ?? null;
  const contratsCount  = contrats.filter(c => c.participantId === participant.id).length;
  const color          = couleurAvatar(participant.id);
  const age            = libelleAge(participant.dateNaissance);
  const today          = new Date().toISOString().slice(0, 10);
  const imc            = calculerImc(participant.taille, participant.poids);
  const prochaineSeance = prochaineSeanceDe(seances, participant.id, today);
  const hasAddress     = Boolean(participant.adresseRue?.trim() && participant.adresseVille?.trim());
  const brouillon      = getBrouillon(participant.id);

  function handleAction(action: string) {
    setMenuOuvert(false);
    if (!participant) return;
    switch (action) {
      case 'modifier':        navigate(`/participants/${id}/modifier`); break;
      case 'evolution':       navigate(`/participant/${id}/comparaison`); break;
      case 'export':          handleExport(); break;
      case 'supprimer':       setConfirmDelete(true); break;
      case 'archiver':
        // Confirmation d'abord (30/11/2026) : l'archivage retire aussi le bilan commencé, les bilans
        // automatiques et, au choix, les rendez-vous à venir.
        setConfirmArchivage(true);
        break;
      case 'desarchiver':
        archiverParticipant(participant.id, false)
          .then(() => toast.success(`${participant.prenom} ${participant.nom} est de nouveau parmi les bénéficiaires actifs.`))
          .catch(err => { console.error('Erreur désarchivage:', err); toast.error('Erreur lors du désarchivage'); });
        break;
      case 'programme':
        // Desktop : inchangé, on navigue vers la page dédiée (ProgrammePage.tsx).
        // Mobile : cette route n'a pas d'équivalent mobile (routesMobile.ts la
        // fait retomber sur l'invitation "tournez votre téléphone") — ouvre le
        // wizard directement ici, sur la fiche déjà affichée sous 768 px.
        if (isMobile) openWizardCreation();
        else navigate(`/participant/${id}/programme`);
        break;
      case 'nouveau_bilan':   navigate(`/participant/${id}/bilan/new`); break;
      case 'nouveau_contrat': navigate(`/participant/${id}/contrat/nouveau`); break;
      case 'rgpd':            navigate(`/participants/${id}/modifier`); break;
    }
  }

  // Sauvegarde du wizard ouvert depuis le mobile (voir handleAction, case
  // 'programme') — même construction de payload que ProgrammePage.tsx
  // (handleSave), CREATION seulement : pas d'édition mobile pour l'instant,
  // l'entrée mobile ne s'ouvre que quand il n'y a pas encore de programme
  // actif (voir la carte "Programme" plus bas dans ce fichier).
  async function handleSaveWizardCreation() {
    const payload = payloadCreationProgramme(wizardDataCreation);

    const ok = await handleSaveWizardCreationBase(async () => {
      const created = await createProgramme(payload);
      toast[created ? 'success' : 'error'](created ? 'Programme créé et partagé avec le bénéficiaire !' : 'Erreur lors de la création du programme');
      return created;
    });
    if (ok) await Promise.all([reloadProgrammeActif(), reloadProgrammesV2()]);
  }

  // Génération IA — mobile uniquement (voir handleAction, case 'programme_ia'
  // ci-dessous), même construction que ProgrammePage.tsx (genererProgrammeIA
  // sans réponses de clarification préexistantes puisqu'on repart d'un état
  // vierge à chaque ouverture, comme sur desktop).
  function ouvrirConfigIA() {
    if (participant) ouvrirConfigIABase(participant);
  }

  async function construireProgrammeIA(): Promise<ProgrammeIA> {
    if (!participant) throw new Error('Participant introuvable');

    const dernierBilan = dernierBilanDe(participant.bilans ?? []);
    const objectifLabel = libelleObjectifIA(configIA, OBJECTIFS_IA);
    const reponsesTexte = texteReponsesIA(questionsIA, reponsesIA);

    const catalogue = await loadExercicesPraticien();

    return genererProgrammeStructure(
      participant,
      { objectif: objectifLabel, frequence: configIA.frequence, duree: configIA.duree, niveau: configIA.niveau },
      reponsesTexte,
      catalogue,
      dernierBilan,
      programmesV2,
      precisionsLibresIA,
    );
  }

  function genererProgrammeIA() {
    // Vérifié ici, AVANT genererProgramme() (qui passe generatingIA à true) :
    // une validation qui échoue doit rester instantanée, sans faire
    // apparaître même brièvement l'écran "L'IA génère le programme…".
    if (configIA.objectif === 'personnalise' && !configIA.objectifPersonnalise.trim()) {
      setErrorIA("Précisez l'objectif personnalisé.");
      return;
    }
    genererProgramme(construireProgrammeIA);
  }

  function regenererIA() {
    regenererIABase(construireProgrammeIA);
  }

  async function handleValiderEtCreerIA() {
    const ok = await handleValiderEtCreerIABase(async () => {
      if (!programmePreview) return false;
      const payload = versPayloadCreateProgramme(programmePreview, 'domicile', uuidv4);
      const created = await createProgramme(payload);
      toast[created ? 'success' : 'error'](created ? 'Programme généré et créé avec succès 🎉' : 'Erreur lors de la création du programme');
      return created;
    });
    if (ok) await Promise.all([reloadProgrammeActif(), reloadProgrammesV2()]);
  }

  async function handleExportDossier() {
    setExportingDossier(true);
    try {
      await exportDossierPraticien(
        {
          participant: participant!,
          bilans: sortedBilans,
          contratActif,
          programmeActif,
          // Corrige le compte d'exercices pour un programme créé via V2 —
          // voir lib/programmeActifV2.ts.
          programmesV2,
          compteRendus,
          // Cours RÉALISÉS de ce bénéficiaire, avec présence constatée, effort, bien-être et note.
          coursRealises: entreesCours.filter(e => e.cours.statut === 'realise'),
          progression: contratActif ? progressionContrat(contratActif, seances) : undefined,
          settings,
        },
        `Dossier_${participant!.nom}_${participant!.prenom}.pdf`
      );
    } finally { setExportingDossier(false); }
  }

  async function handleVoirEspacePatient() {
    setOuvertureEspacePatient(true);
    try {
      const authHeader = await getAuthHeader();
      const result = await patientAccesPraticien(authHeader, participant!.id);
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      window.open(`/patient/${result.participantId}?ptoken=${encodeURIComponent(result.token)}`, '_blank');
    } finally {
      setOuvertureEspacePatient(false);
    }
  }

  function handleExport() {
    const blob = new Blob([JSON.stringify(participant, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `donnees_${participant!.prenom}_${participant!.nom}_${today}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Export téléchargé');
  }

  const TABS: { id: TabId; label: string; count?: number }[] = [
    { id: 'bilans',    label: 'Historique bilans',   count: participant.bilans.length },
    { id: 'contrats',  label: 'Contrats de suivi',   count: contratsCount },
    { id: 'cours',     label: 'Cours collectifs',  count: entreesCours.length > 0 ? entreesCours.length : undefined },
    { id: 'assiduite', label: alerteRessentis ? 'Assiduité ⚠' : 'Assiduité', count: seancesStats.length > 0 ? seancesStats.length : undefined },
    { id: 'documents', label: 'Documents' },
    { id: 'rappels',   label: 'Rappels' },
  ];

  return (
    <PageWrapper>
      <Link to="/" className="inline-flex items-center gap-1.5 text-[13px] text-gray-400 hover:text-gray-700 mb-4 transition-colors">
        <ArrowLeft size={14} /> Tableau de bord
      </Link>

      <div className="bg-white rounded-[20px] shadow-sm mb-4" style={{ border: '1px solid #E2EEEE' }}>
        <div className="px-4 sm:px-5 pt-5 pb-4">

          <div className="flex items-start gap-3.5">
            <div
              className="w-[52px] h-[52px] rounded-full flex items-center justify-center text-white font-bold text-[18px] flex-shrink-0"
              style={{ background: color }}
            >
              {participant.prenom[0]}{participant.nom[0]}
            </div>

            <IdentiteBeneficiaire
              participant={participant}
              age={age}
              imc={imc}
              hasAddress={hasAddress}
              contreIndicationsTexte={contreIndicationsTexte}
              structures={structures}
              today={today}
              contexteBilan={contextesBilans.get(participant.id)}
              brouillon={brouillon}
              latestBilan={latestBilan}
              geocodeParticipant={geocodeParticipant}
              onRgpd={() => handleAction('rgpd')}
              onNouveauBilan={() => handleAction('nouveau_bilan')}
            />
            <MenusFiche
              participant={participant}
              updateParticipant={updateParticipant}
              menuOuvert={menuOuvert}
              setMenuOuvert={setMenuOuvert}
              onAction={handleAction}
            />
          </div>
        </div>

        <BarreActionsFiche
          participant={participant}
          hasAddress={hasAddress}
          exportingDossier={exportingDossier}
          chargementCours={chargementCours}
          ouvertureEspacePatient={ouvertureEspacePatient}
          onAction={handleAction}
          onDicter={() => setShowDictee(true)}
          onExportDossier={() => { void handleExportDossier(); }}
          onEspacePatient={() => setShowEspacePatient(true)}
          onVoirEspacePatient={() => { void handleVoirEspacePatient(); }}
        />
      </div>

      {/* ── GRILLE 2 COLONNES ──────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-4 mb-4">
        {/* Colonne gauche */}
        <div className="flex flex-col gap-3">
          <CarteSante participant={participant} bilanInitial={bilanInitial} onModifier={() => navigate(`/participants/${id}/modifier`)} />
          <CarteAutonomieObjectifs participant={participant} onModifier={() => navigate(`/participants/${id}/modifier`)} />
          <CarteDisponibilites
            participant={participant}
            onSave={data => updateParticipant(id!, data)}
          />
          <CarteStats participant={participant} contratActif={contratActif} prochaineSeance={prochaineSeance} seances={seances} />
          <SectionSuiviBilans participant={participant} onChange={() => setVersionSuiviBilans(v => v + 1)} />
          {/* Pose automatique dans l'agenda : bilans réguliers seulement. Remontée (key) après un
              changement de suivi, pour relire la fréquence enregistrée. */}
          {(contextesBilans.get(participant.id)?.suivi ?? 'regulier') === 'regulier' && (
            <SectionBilansAuto key={versionSuiviBilans} participant={participant} />
          )}
        </div>
        {/* Colonne droite */}
        <div className="flex flex-col gap-3">
          {latestBilan && <CarteProfilFonctionnel participant={participant} bilans={participant.bilans} />}
          <CarteJournalFusion
            compteRendus={compteRendus}
            coursRealises={entreesCours.filter(e => e.cours.statut === 'realise')}
            onDicter={() => setShowDictee(true)}
          />
        </div>
      </div>

      <CarteProgramme
        participant={participant}
        programmeActif={programmeActif}
        programmesV2={programmesV2}
        seancesAutonomesStats={seancesAutonomesStats}
        chargementProgrammesV2={chargementProgrammesV2}
        isMobile={isMobile}
        onSupprimer={() => setConfirmDeleteProg(true)}
        onCreer={() => handleAction('programme')}
        onUtiliserModele={() => setShowModeleModal(true)}
        onGenererIA={ouvrirConfigIA}
      />

      {/* ── TABS ───────────────────────────────────────────────── */}
      <TabsSection activeTab={activeTab} setActiveTab={setActiveTab} tabs={TABS}>
        {activeTab === 'bilans' && (
          <OngletBilans
            participant={participant}
            sortedBilans={sortedBilans}
            latestBilan={latestBilan}
            onSupprimerBilan={(bilanId) => deleteBilan(participant.id, bilanId)}
          />
        )}
        {activeTab === 'contrats' && (
          <ContratsTab participantId={participant.id} />
        )}
        {activeTab === 'cours' && (
          <CoursCollectifsTab entrees={entreesCours} aujourdhui={new Date().toLocaleDateString('sv-SE')} />
        )}
        {activeTab === 'documents' && (
          <DocumentsTab participantId={participant.id} />
        )}
        {activeTab === 'assiduite' && <OngletAssiduite seancesStats={seancesStats} retours={retours} />}
        {activeTab === 'rappels' && (
          <SectionRappelsPatient participantId={participant.id} />
        )}
      </TabsSection>

      {confirmDeleteProg && programmeActif && (
        <ModalSupprimerProgramme
          programme={programmeActif}
          supprimer={deleteProgramme}
          onFermer={() => setConfirmDeleteProg(false)}
        />
      )}

      {confirmArchivage && (
        <ModalArchiverBeneficiaire
          participantId={participant.id}
          nom={`${participant.prenom} ${participant.nom}`}
          enCours={archivageEnCours}
          onAnnuler={() => setConfirmArchivage(false)}
          onConfirmer={async retirerRendezVous => {
            setArchivageEnCours(true);
            try {
              // Le message n'est affiché qu'une fois l'enregistrement confirmé.
              const r = await archiverParticipant(participant.id, true, { retirerRendezVous });
              toast.success(messageArchivage(`${participant.prenom} ${participant.nom}`, r));
              setConfirmArchivage(false);
            } catch (err) {
              console.error('Erreur archivage:', err);
              toast.error('Erreur lors de l\'archivage');
            } finally {
              setArchivageEnCours(false);
            }
          }}
        />
      )}
      {confirmDelete && (
        <ModalSupprimerBeneficiaire
          participant={participant}
          supprimer={deleteParticipant}
          onFermer={() => setConfirmDelete(false)}
          onSupprime={() => navigate('/')}
        />
      )}

      {showEspacePatient && (
        <ModalEspacePatient
          participant={participant}
          onClose={() => setShowEspacePatient(false)}
          onUpdate={data => updateParticipant(participant.id, data)}
        />
      )}

      {showDictee && (
        <DicteePostSeance
          participant={participant}
          onClose={() => setShowDictee(false)}
          onSave={async (data) => { await ajouterCompteRendu(data); }}
        />
      )}

      {showModeleModal && (
        <AppliquerModeleModal
          participantId={id!}
          onClose={() => setShowModeleModal(false)}
          onApplied={async () => {
            // Recharge en place plutôt que de naviguer vers /programme
            // (desktop-only : sur mobile, hors route fusionnée, retombe
            // sur l'invitation "tournez votre téléphone" — la fiche ne
            // reflétait donc jamais le nouveau programme sans que le
            // praticien y revienne manuellement). ParticipantProfile.tsx
            // est la MÊME fiche fusionnée des deux côtés : ce comportement
            // change aussi pour le desktop, qui reste désormais sur place
            // au lieu d'être redirigé — AppliquerModeleModal n'est appelé
            // que d'ici, ProgrammePage.tsx ne l'utilise pas.
            //
            // Les deux rechargements sont nécessaires : la carte "Programme
            // en cours" bascule sur programmeActif (V1, useProgramme) —
            // resté périmé sans son propre reload — puis lit les exercices
            // via programmesV2 (V2, useProgrammeV2) quand il existe (voir
            // lib/programmeActifV2.ts).
            setShowModeleModal(false);
            await Promise.all([reloadProgrammeActif(), reloadProgrammesV2()]);
          }}
        />
      )}

      {/* Wizard de création — mobile uniquement (voir handleAction, case
          'programme'). Desktop garde ProgrammePage.tsx inchangée. */}
      {showWizardCreation && (
        <ProgrammeWizardModal
          step={stepWizardCreation}
          onStepChange={setStepWizardCreation}
          data={wizardDataCreation}
          onChange={updateWizardCreation}
          onClose={closeWizardCreation}
          onSave={handleSaveWizardCreation}
          saving={savingWizardCreation}
          isEditing={false}
          participant={participant}
        />
      )}

      {/* Génération IA — mobile uniquement (bouton ci-dessus, gate isMobile
          au rendu). Desktop garde ProgrammePage.tsx inchangée. */}
      {showConfigIA && participant && (
        <ConfigIAModal
          participant={participant}
          config={configIA}
          onChange={updateConfigIA}
          onGenerer={genererProgrammeIA}
          onClose={fermerConfigIA}
          generating={generatingIA}
          error={errorIA}
          questions={questionsIA}
          chargementQuestions={chargementQuestionsIA}
          reponses={reponsesIA}
          onReponseChange={updateReponseIA}
          precisionsLibres={precisionsLibresIA}
          onPrecisionsLibresChange={setPrecisionsLibresIA}
        />
      )}

      {showPreviewIA && programmePreview && (
        <PreviewIAModal
          programme={programmePreview}
          onChange={setProgrammePreview}
          onValider={handleValiderEtCreerIA}
          onRegenerer={regenererIA}
          onModifierConfig={modifierConfigDepuisPreview}
          onClose={fermerPreviewIA}
          saving={savingIA}
        />
      )}

    </PageWrapper>
  );
}
