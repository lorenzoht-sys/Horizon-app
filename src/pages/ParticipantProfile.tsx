import { useState, useEffect, useMemo } from 'react';
import { noterConsultation } from '../lib/acces/dossier';
import { chargerSettingsPraticien } from '../lib/settingsPraticien';
import { useParams, Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useDossier } from '../hooks/useParticipants';
import { useProgrammeV2 } from '../hooks/useProgrammeV2';
import { useDevice } from '../hooks/useDevice';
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
import { brouillonDejaEnregistre } from '../lib/brouillonBilan';
import { prochaineSeance as prochaineSeanceDe } from '../lib/tableauDeBord';
import { aujourdhui, heureActuelle } from '../lib/dates';
import PageWrapper from '../components/layout/PageWrapper';
import ContratsTab from '../components/participant/ContratsTab';
import CoursCollectifsTab from '../components/participant/CoursCollectifsTab';
import DocumentsTab from '../components/participant/DocumentsTab';
import { useCoursCollectifs } from '../hooks/useCoursCollectifs';
import { entreesCoursDuParticipant } from '../lib/coursCollectifs';
import DicteePostSeance from '../components/DicteePostSeance';
import ModalEspacePatient from '../components/participant/ModalEspacePatient';
import AppliquerModeleModal from '../components/programme/AppliquerModeleModal';
import { exportDossierPraticien } from '../components/export/pdfALaDemande';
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
import { contratAPoursuivre } from '../lib/prolongationContrat';
import { programmesEnCours, ongletFicheInitial, vueFicheInitiale, type VueFiche, couleurAvatar, calculerImc } from '../lib/ficheBeneficiaire';
import { OngletAssiduite } from './fiche-beneficiaire/OngletAssiduite';
import { OngletBilans } from './fiche-beneficiaire/OngletBilans';
import { CarteProgramme } from './fiche-beneficiaire/CarteProgramme';
import { ModalSupprimerBeneficiaire } from './fiche-beneficiaire/ModalesSuppression';
import { IdentiteBeneficiaire } from './fiche-beneficiaire/IdentiteBeneficiaire';
import { MenusFiche } from './fiche-beneficiaire/MenusFiche';
import { BarreActionsFiche } from './fiche-beneficiaire/BarreActionsFiche';
import { FicheMobile } from './fiche-beneficiaire/mobile/FicheMobile';
import { EnTeteFicheMobile } from './fiche-beneficiaire/mobile/EnTeteFicheMobile';
import { FeuilleActions } from './fiche-beneficiaire/mobile/FeuilleActions';
import { CarteCoordonnees, CarteReperes } from './fiche-beneficiaire/mobile/CartesMobile';
import { CarteDebutSuivi } from './fiche-beneficiaire/CarteDebutSuivi';
import { CarteMemo } from './fiche-beneficiaire/CarteMemo';
import { CartePartage } from './fiche-beneficiaire/CartePartage';
import { etapesDebutSuivi } from '../lib/etapesDebutSuivi';
import { ModalesCreationProgramme } from './fiche-beneficiaire/ModalesCreationProgramme';
import { useCreationProgrammeFiche } from '../hooks/useCreationProgrammeFiche';

export default function ParticipantProfile() {
  const { id } = useParams<{ id: string }>();
  const { participant, loading: chargementParticipants, updateParticipant, deleteParticipant, updateBilan, deleteBilan, geocodeParticipant, archiverParticipant } = useDossier(id);
  const { programmes: programmesV2, seancesAutonomesStats, loading: chargementProgrammesV2, erreurLecture: erreurProgrammes, reload: reloadProgrammesV2, createProgramme } = useProgrammeV2(id ?? '');
  const { isMobile } = useDevice();
  const contratsFiche = useContrats();
  const { contrats, contratsCharges } = contratsFiche;
  const { structures } = useStructures();
  const agenda = useAgenda();
  const { seances } = agenda;
  const { coursCollectifs, participations: participationsCours, loading: chargementCours } = useCoursCollectifs();
  const navigate = useNavigate();
  const settings = chargerSettingsPraticien();

  const [menuOuvert, setMenuOuvert]         = useState(false);
  const [confirmDelete, setConfirmDelete]   = useState(false);
  const [confirmArchivage, setConfirmArchivage] = useState(false);
  const [archivageEnCours, setArchivageEnCours] = useState(false);
  // « Dicter une séance » depuis le tableau de bord (23/11/2026) : la fiche s'ouvre avec la dictée.
  // L'état de navigation est vidé aussitôt, pour qu'un retour arrière ne la rouvre pas.
  const location = useLocation();
  const [showDictee, setShowDictee]         = useState(() => (location.state as { ouvrir?: string } | null)?.ouvrir === 'dictee');
  useEffect(() => {
    if ((location.state as { ouvrir?: string } | null)?.ouvrir === 'dictee') navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);
  const [exportingDossier, setExportingDossier] = useState(false);
  const [espacePatient, setEspacePatient] = useState<'partage' | 'code' | null>(null);
  const [ouvertureEspacePatient, setOuvertureEspacePatient] = useState(false);
  const [showModeleModal, setShowModeleModal] = useState(false);
  // ?onglet=contrats : accès direct depuis le contrôle de la facturation (2026-11-19).
  const [params, setParams] = useSearchParams();
  const ongletDemande = params.get('onglet');
  const [activeTab, setActiveTab]           = useState<TabId>(ongletFicheInitial(ongletDemande));
  const [vueMobile, setVueMobile]           = useState<VueFiche>(vueFicheInitiale(ongletDemande));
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

  // Une fois la fiche trouvée : une adresse fausse n'est pas une consultation.
  const dossierOuvert = participant?.id;
  useEffect(() => { if (dossierOuvert) void noterConsultation(dossierOuvert); }, [dossierOuvert]);

  const alerteRessentis = useMemo(() => ressentisPreoccupants(retours), [retours]);

  const creationProgramme = useCreationProgrammeFiche(
    participant, programmesV2, createProgramme,
  );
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
  const contextesBilans = useContextesBilans(seulBeneficiaire, seances, aujourdhui(), versionSuiviBilans);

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
  const today          = aujourdhui();
  const imc            = calculerImc(participant.taille, participant.poids);
  const prochaineSeance = prochaineSeanceDe(seances, participant.id, today, heureActuelle());
  const hasAddress     = Boolean(participant.adresseRue?.trim() && participant.adresseVille?.trim());
  const brouillonLu    = getBrouillon(participant.id);
  const brouillon      = brouillonLu && !brouillonDejaEnregistre(brouillonLu.data, participant.bilans) ? brouillonLu : null;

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
        // Même page sur ordinateur et téléphone depuis le 22/12/2026 (routesMobile.ts).
        navigate(`/participant/${id}/programme`);
        break;
      case 'nouveau_bilan':   navigate(`/participant/${id}/bilan/new`); break;
      case 'nouveau_contrat': navigate(`/participant/${id}/contrat/nouveau`); break;
      case 'rgpd':            navigate(`/participants/${id}/modifier`); break;
    }
  }

  async function handleExportDossier() {
    setExportingDossier(true);
    try {
      await exportDossierPraticien(
        {
          participant: participant!,
          bilans: sortedBilans,
          contratActif,
          programmes: programmesEnCours(programmesV2),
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

  // Nouvelle personne : par où commencer (22/12/2026). Attend les lectures, pour ne pas proposer une étape déjà faite.
  const debut = contratsCharges && !chargementProgrammesV2 && !erreurProgrammes ? etapesDebutSuivi({
    dateCreation: participant.dateCreation, aujourdhui: today, archive: participant.archive,
    bilans: participant.bilans.length, contrats: contratsCount, programmes: programmesV2.length,
  }) : null;
  const carteDebut = debut && (
    <CarteDebutSuivi debut={debut} prenom={participant.prenom}
      onEtape={e => handleAction(e === 'bilan' ? 'nouveau_bilan' : e === 'contrat' ? 'nouveau_contrat' : 'programme')} />
  );

  // Cartes communes aux deux mises en page.
  const carteMemo = (
    <CarteMemo key={participant.id} participant={participant} seances={seances} compteRendus={compteRendus} today={today} heure={heureActuelle()}
      modifierSeance={agenda.modifierSeance} />
  );
  const carteSante = (
    <CarteSante participant={participant} bilanInitial={bilanInitial} onModifier={() => navigate(`/participants/${id}/modifier`)} />
  );
  const carteAutonomie = (
    <CarteAutonomieObjectifs participant={participant} onModifier={() => navigate(`/participants/${id}/modifier`)} />
  );
  const carteDisponibilites = (
    <CarteDisponibilites
      participant={participant}
      onSave={data => updateParticipant(id!, data)}
    />
  );
  const carteStats = (
    <CarteStats participant={participant} contratActif={contratActif} prochaineSeance={prochaineSeance} seances={seances}
      dernierContrat={contratAPoursuivre(contratsFiche.contrats, participant.id)}
      onPoursuivre={c => { setActiveTab('contrats'); setVueMobile(vueFicheInitiale('contrats')); setParams({ onglet: 'contrats', poursuivre: c.id }, { replace: true }); }} />
  );
  const carteSuiviBilans = (
    <SectionSuiviBilans participant={participant} onChange={() => setVersionSuiviBilans(v => v + 1)} />
  );
  const carteProfil = latestBilan && <CarteProfilFonctionnel participant={participant} bilans={participant.bilans} />;
  const carteJournal = (
    <CarteJournalFusion
      compteRendus={compteRendus}
      coursRealises={entreesCours.filter(e => e.cours.statut === 'realise')}
      onDicter={() => setShowDictee(true)}
    />
  );
  const carteProgramme = (
    <CarteProgramme
      participant={participant}
      programmes={programmesV2}
      seancesAutonomesStats={seancesAutonomesStats}
      chargement={chargementProgrammesV2}
      erreurLecture={erreurProgrammes}
      onReessayer={() => void reloadProgrammesV2()}
      isMobile={isMobile}
      // Téléphone : l'assistant s'ouvre ici, sans détour par la page (même parcours que « Utiliser un modèle »).
      onCreer={() => { if (isMobile) creationProgramme.wizard.openWizard(); else handleAction('programme'); }}
      onUtiliserModele={() => setShowModeleModal(true)}
      onGenererIA={creationProgramme.ouvrirConfigIA}
    />
  );
  // Pose automatique dans l'agenda : bilans réguliers seulement. Remontée (key) après un
  // changement de suivi, pour relire la fréquence enregistrée.
  const carteBilansAuto = (contextesBilans.get(participant.id)?.suivi ?? 'regulier') === 'regulier' && (
    <SectionBilansAuto key={versionSuiviBilans} participant={participant} />
  );
  const ongletBilans = (
    <OngletBilans
      participant={participant}
      sortedBilans={sortedBilans}
      latestBilan={latestBilan}
      onSupprimerBilan={(bilanId) => {
        deleteBilan(participant.id, bilanId).catch(() => toast.error('Le bilan n’a pas pu être supprimé. Réessayez.'));
      }}
    />
  );
  const contenuSuivi = (onglet: TabId) => (
    <>
      {onglet === 'contrats' && (
        <ContratsTab participant={participant} contratsFiche={contratsFiche} agenda={agenda} />
      )}
      {onglet === 'cours' && (
        <CoursCollectifsTab entrees={entreesCours} aujourdhui={new Date().toLocaleDateString('sv-SE')} />
      )}
      {onglet === 'documents' && (
        <DocumentsTab participantId={participant.id} />
      )}
      {onglet === 'assiduite' && <OngletAssiduite seancesStats={seancesStats} retours={retours} lienProgramme={`/participant/${participant.id}/programme`} />}
      {onglet === 'rappels' && (
        <SectionRappelsPatient participantId={participant.id} />
      )}
    </>
  );

  // Téléphone : les mêmes cartes, réparties en quatre vues (15/12/2026). L'état (onglet, modales,
  // données) reste dans cette page : il survit au passage d'une mise en page à l'autre.
  const cartePartage = <CartePartage participant={participant} onGerer={() => setEspacePatient('partage')} onVoir={() => { void handleVoirEspacePatient(); }} />;
  const ongletSuivi: TabId = activeTab === 'bilans' ? 'contrats' : activeTab;
  const ficheMobile = (
    <FicheMobile
      vue={vueMobile}
      onChangerVue={setVueMobile}
      enTete={
        <EnTeteFicheMobile
          participant={participant}
          age={age}
          structures={structures}
          today={today}
          bilanInitial={bilanInitial}
          contexteBilan={contextesBilans.get(participant.id)}
          brouillon={brouillon}
          prochaineSeance={prochaineSeance}
          onAction={handleAction}
          onDicter={() => setShowDictee(true)}
          onOuvrirActions={() => setMenuOuvert(true)}
          onVoirBilans={() => {
            setVueMobile('bilans');
            // Les rubriques sont sous l'en-tête : sans défilement, le changement passerait inaperçu.
            document.getElementById('fiche-rubriques')?.scrollIntoView();
          }}
        />
      }
    >
      {vueMobile === 'resume' && (
        <>
          {carteDebut}
          {carteMemo}
          {carteStats}
          {carteProgramme}
          {cartePartage}
          {carteJournal}
          <CarteCoordonnees participant={participant} geocodeParticipant={geocodeParticipant} />
        </>
      )}
      {vueMobile === 'sante' && (
        <>
          {carteSante}
          {carteAutonomie}
          <CarteReperes participant={participant} imc={imc} />
          <button type="button" onClick={() => handleAction('modifier')} className="h-12 rounded-[12px] bg-white text-sm font-bold"
            style={{ border: '1.5px solid #B5DDD2', color: 'var(--encre)' }}>
            Compléter ou modifier la fiche
          </button>
        </>
      )}
      {vueMobile === 'bilans' && (
        <>
          {carteProfil}
          <section className="carte-fiche bg-white" aria-labelledby="f-historique">
            <h2 id="f-historique" className="titre-fiche mb-3">Historique des bilans</h2>
            {ongletBilans}
          </section>
          {carteSuiviBilans}
          {carteBilansAuto}
        </>
      )}
      {vueMobile === 'suivi' && (
        <>
          <TabsSection activeTab={ongletSuivi} setActiveTab={setActiveTab} tabs={TABS.filter(t => t.id !== 'bilans')}>
            {contenuSuivi(ongletSuivi)}
          </TabsSection>
          {carteDisponibilites}
        </>
      )}
      {menuOuvert && (
        <FeuilleActions
          participant={participant}
          updateParticipant={updateParticipant}
          exportingDossier={exportingDossier}
          chargementCours={chargementCours}
          ouvertureEspacePatient={ouvertureEspacePatient}
          onFermer={() => setMenuOuvert(false)}
          onAction={handleAction}
          onExportDossier={() => { void handleExportDossier(); }}
          onEspacePatient={() => setEspacePatient('code')}
          onVoirEspacePatient={() => { void handleVoirEspacePatient(); }}
        />
      )}
    </FicheMobile>
  );

  const ficheOrdinateur = (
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
          onEspacePatient={() => setEspacePatient('code')}
          onVoirEspacePatient={() => { void handleVoirEspacePatient(); }}
        />
      </div>

      {carteDebut && <div className="mb-4">{carteDebut}</div>}
      <div className="mb-4 empty:hidden">{carteMemo}</div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-4 mb-4">
        <div className="flex flex-col gap-3">
          {carteSante}
          {carteAutonomie}
          {carteDisponibilites}
          {cartePartage}
          {carteStats}
          {carteSuiviBilans}
          {carteBilansAuto}
        </div>
        <div className="flex flex-col gap-3">
          {carteProfil}
          {carteJournal}
        </div>
      </div>

      {carteProgramme}

      <TabsSection activeTab={activeTab} setActiveTab={setActiveTab} tabs={TABS}>
        {activeTab === 'bilans' && ongletBilans}
        {contenuSuivi(activeTab)}
      </TabsSection>
    </PageWrapper>
  );

  return (
    <>
      {isMobile ? ficheMobile : ficheOrdinateur}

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

      {espacePatient && (
        <ModalEspacePatient
          participant={participant}
          vue={espacePatient}
          onVue={setEspacePatient}
          onClose={() => setEspacePatient(null)}
          onUpdate={data => updateParticipant(participant.id, data)}
          onUpdateBilan={(bilanId, data) => updateBilan(participant.id, bilanId, data)}
          onVoirEspace={() => { void handleVoirEspacePatient(); }}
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
            // La fiche se recharge en place, sur ordinateur comme sur téléphone.
            setShowModeleModal(false);
            await reloadProgrammesV2();
          }}
        />
      )}

      <ModalesCreationProgramme participant={participant} creation={creationProgramme} />
    </>
  );
}
