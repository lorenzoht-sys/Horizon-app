import { Suspense, useState, useEffect, useRef } from 'react';
import { Routes, Route, Navigate, useLocation, Link } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { PageTransition } from '../components/ui/PageTransition';
import { useDevice } from '../hooks/useDevice';
import BarreNavigationMobile from '../components/layout/BarreNavigationMobile';
import { CompagnonEtape } from '../components/demarrage/CompagnonEtape';
import { estRouteInterfaceUnique } from '../lib/routesMobile';
import { ecranALaDemande } from '../lib/ecranALaDemande';
import Sidebar from '../components/layout/Sidebar';

// Tout l'espace praticien, séparé d'App.tsx le 2026-12-22 : un bénéficiaire qui ouvrait son espace
// téléchargeait aussi le tableau de bord, l'agenda, les graphiques et la bibliothèque du praticien.

// Ordinateur et téléphone ont chacun leur accueil : seul celui de l'appareil est téléchargé.
const AppMobile          = ecranALaDemande(() => import('./mobile/AppMobile'));
const Dashboard          = ecranALaDemande(() => import('./Dashboard'));
const ParticipantProfile = ecranALaDemande(() => import('./ParticipantProfile'));
const SettingsPage       = ecranALaDemande(() => import('./SettingsPage'));
const AssistantPage      = ecranALaDemande(() => import('./AssistantPage'));
const EditBilan          = ecranALaDemande(() => import('./EditBilan'));
const MapPage            = ecranALaDemande(() => import('./MapPage'));
const ArchivesPage        = ecranALaDemande(() => import('./ArchivesPage'));
const AgendaV2Page       = ecranALaDemande(() => import('./AgendaV2Page'));
const ZonesPage          = ecranALaDemande(() => import('./ZonesPage'));
const BibliothequePage   = ecranALaDemande(() => import('./BibliothequePage'));
const StatsPage          = ecranALaDemande(() => import('./StatsPage'));
const StructuresPage    = ecranALaDemande(() => import('./StructuresPage'));
const StructureDetail    = ecranALaDemande(() => import('./StructureDetail'));
const FacturesAValiderPage = ecranALaDemande(() => import('./FacturesAValiderPage'));
const FacturesPage       = ecranALaDemande(() => import('./FacturesPage'));
const ChiffreAffairesPage = ecranALaDemande(() => import('./ChiffreAffairesPage'));
const SuiviSeancesPage = ecranALaDemande(() => import('./SuiviSeancesPage'));
const ProfilFacturationPage = ecranALaDemande(() => import('./ProfilFacturationPage'));
const FacturationPage    = ecranALaDemande(() => import('./FacturationPage'));
const ComparaisonPage    = ecranALaDemande(() => import('./ComparaisonPage'));
const ContratNouveauPage = ecranALaDemande(() => import('./ContratNouveauPage'));
const BilanDetail        = ecranALaDemande(() => import('./BilanDetail'));
const NewBilan           = ecranALaDemande(() => import('./NewBilan'));
const ProgrammePage      = ecranALaDemande(() => import('./ProgrammePage'));
const ParticipantFormPage = ecranALaDemande(() => import('./ParticipantFormPage'));
const AdminComptesPage   = ecranALaDemande(() => import('./AdminComptesPage'));

function DesktopContent({ onLogout }: { onLogout: () => void }) {
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setScrolled(el.scrollTop > 8);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // Cadre commun. À partir de 768 px (même seuil que useDevice) : barre
  // latérale. En dessous — écrans fusionnés servis au téléphone — la même
  // barre du bas que l'interface mobile. CSS seulement : l'arbre React ne
  // change pas avec la largeur, une rotation ne démonte donc rien.
  return (
    <div className="flex min-h-screen" style={{ background: 'var(--color-bg)' }}>
      <div className="hidden md:block">
        <Sidebar onLogout={onLogout} />
      </div>
      <div
        ref={scrollRef}
        className="flex-1 md:ml-[220px] pb-[calc(76px+env(safe-area-inset-bottom))] md:pb-0"
        style={{ height: '100vh', overflowY: 'auto', background: 'var(--color-bg)', position: 'relative' }}
      >
        {/* Topbar scroll effect */}
        <div
          className="sticky top-0 z-40 transition-all duration-200 pointer-events-none"
          style={{
            height: 56,
            background: scrolled ? 'rgba(255,255,255,0.80)' : 'transparent',
            backdropFilter: scrolled ? 'blur(16px) saturate(180%)' : 'none',
            WebkitBackdropFilter: scrolled ? 'blur(16px) saturate(180%)' : 'none',
            borderBottom: scrolled ? '1px solid rgba(0,0,0,0.06)' : '1px solid transparent',
            boxShadow: scrolled ? 'var(--shadow-xs)' : 'none',
            marginBottom: -56,
          }}
        />
        <AnimatePresence mode="wait">
          <Routes location={location} key={location.pathname}>
            <Route path="/" element={<PageTransition><Suspense fallback={<Chargement />}><Dashboard /></Suspense></PageTransition>} />
            <Route path="/participants/nouveau" element={<PageTransition><Suspense fallback={<Chargement />}><ParticipantFormPage /></Suspense></PageTransition>} />
            <Route path="/participants/:id/modifier" element={<PageTransition><Suspense fallback={<Chargement />}><ParticipantFormPage /></Suspense></PageTransition>} />
            <Route path="/participant/:id" element={<PageTransition><Suspense fallback={<Chargement />}><ParticipantProfile /></Suspense></PageTransition>} />
            <Route path="/participant/:id/bilan/new" element={<PageTransition><Suspense fallback={<Chargement />}><NewBilan /></Suspense></PageTransition>} />
            <Route path="/participant/:id/bilan/:bilanId" element={<PageTransition><Suspense fallback={<Chargement />}><BilanDetail /></Suspense></PageTransition>} />
            <Route path="/participant/:id/bilan/:bilanId/edit" element={<PageTransition><Suspense fallback={<Chargement />}><EditBilan /></Suspense></PageTransition>} />
            <Route path="/participant/:id/programme" element={<PageTransition><Suspense fallback={<Chargement />}><ProgrammePage /></Suspense></PageTransition>} />
            <Route path="/participant/:id/contrat/nouveau" element={<PageTransition><Suspense fallback={<Chargement />}><ContratNouveauPage /></Suspense></PageTransition>} />
            <Route path="/participant/:id/comparaison" element={<PageTransition><Suspense fallback={<Chargement />}><ComparaisonPage /></Suspense></PageTransition>} />
            <Route path="/assistant" element={<PageTransition><Suspense fallback={<Chargement />}><AssistantPage /></Suspense></PageTransition>} />
            <Route path="/bibliotheque" element={<PageTransition><Suspense fallback={<Chargement />}><BibliothequePage /></Suspense></PageTransition>} />
            <Route path="/stats" element={<PageTransition><Suspense fallback={<Chargement />}><StatsPage /></Suspense></PageTransition>} />
            {/* Facturation (étape 3) : brouillons générés le 1er du mois à valider, puis factures
                validées. La route est ouverte à tout praticien connecté ; la RLS n'y montre que
                SES factures. */}
            <Route path="/factures/mois" element={<PageTransition><Suspense fallback={<Chargement />}><FacturationPage /></Suspense></PageTransition>} />
            <Route path="/factures/a-valider" element={<PageTransition><Suspense fallback={<Chargement />}><FacturesAValiderPage /></Suspense></PageTransition>} />
            <Route path="/factures" element={<PageTransition><Suspense fallback={<Chargement />}><FacturesPage /></Suspense></PageTransition>} />
            {/* Suivi du chiffre d'affaires mensuel : CA facturé (HT) + CA externe saisi. */}
            <Route path="/factures/ca" element={<PageTransition><Suspense fallback={<Chargement />}><ChiffreAffairesPage /></Suspense></PageTransition>} />
            {/* Suivi de la facturation des séances du mois (PR 6) : facturées, en préparation, à corriger. */}
            <Route path="/factures/seances" element={<PageTransition><Suspense fallback={<Chargement />}><SuiviSeancesPage /></Suspense></PageTransition>} />
            <Route path="/structures" element={<PageTransition><Suspense fallback={<Chargement />}><StructuresPage /></Suspense></PageTransition>} />
            <Route path="/structures/:id" element={<PageTransition><Suspense fallback={<Chargement />}><StructureDetail /></Suspense></PageTransition>} />
            <Route path="/settings" element={<PageTransition><Suspense fallback={<Chargement />}><SettingsPage /></Suspense></PageTransition>} />
            {/* Facturation (étape 4) : profil de facturation, atteint depuis Paramètres. Écrit
                sous la RLS de `praticiens` : un praticien ne modifie que SON profil. */}
            <Route path="/settings/facturation" element={<PageTransition><Suspense fallback={<Chargement />}><ProfilFacturationPage /></Suspense></PageTransition>} />
            {/* Administration des comptes (étape 4 des rôles). La route est
                déclarée pour tous : c'est la PAGE qui affiche « réservée aux
                administrateurs » à un non-admin, et surtout le SERVEUR qui
                refuse toute action admin.* en 403. Router côté client n'est
                pas une protection — n'en faire dépendre aucune. */}
            <Route path="/admin/comptes" element={<PageTransition><Suspense fallback={<Chargement />}><AdminComptesPage /></Suspense></PageTransition>} />
            <Route path="/zones" element={<PageTransition><Suspense fallback={<Chargement />}><ZonesPage /></Suspense></PageTransition>} />
            {/* Ancienne page Tournée (retirée 2026-10-25) : les anciens liens/favoris ouvrent l'agenda. */}
            <Route path="/tournee" element={<Navigate to="/agenda-v2" replace />} />
            {/* L'agenda a deux adresses (/agenda sur téléphone, /agenda-v2 sur ordinateur). Une notification
                ou un lien ouvert sur l'autre appareil donnait une page blanche (22/12/2026). */}
            <Route path="/agenda" element={<Navigate to={{ pathname: '/agenda-v2', search: location.search }} replace />} />
            <Route path="/agenda-v2" element={<PageTransition><Suspense fallback={<Chargement />}><AgendaV2Page /></Suspense></PageTransition>} />
            <Route path="/map" element={<PageTransition><Suspense fallback={<Chargement />}><MapPage /></Suspense></PageTransition>} />
            <Route path="/archives" element={<PageTransition><Suspense fallback={<Chargement />}><ArchivesPage /></Suspense></PageTransition>} />
            <Route path="*" element={<PageIntrouvable />} />
          </Routes>
        </AnimatePresence>
      </div>
      <div className="md:hidden">
        <BarreNavigationMobile />
      </div>
      {/* Guide de prise en main : accompagne le praticien sur la page d'une étape (xl seulement). */}
      <CompagnonEtape />
    </div>
  );
}

// Choix de l'interface de l'espace pro.
//
// Sous 768 px : l'interface mobile, SAUF pour les écrans déjà fusionnés en une
// version unique responsive (src/lib/routesMobile.ts). Au-dessus : desktop.
//
// ⚠️ La bascule en paysage est un USAGE VOULU, pas un défaut : le praticien
// tourne son téléphone pour atteindre les écrans qui n'existent qu'en desktop.
// Ne pas la bloquer, ne pas déplacer le seuil. Elle deviendra inutile écran par
// écran, à mesure de la fusion.
//
// Sur un écran fusionné, les deux branches rendent le même composant au même
// emplacement : React le conserve, et la rotation ne perd rien.
export default function EspacePro({ onLogout }: { onLogout: () => void }) {
  const { isMobile } = useDevice();
  const { pathname } = useLocation();
  if (isMobile && !estRouteInterfaceUnique(pathname)) return <Suspense fallback={<Chargement />}><AppMobile onLogout={onLogout} /></Suspense>;
  return <DesktopContent onLogout={onLogout} />;
}

/** Adresse inconnue (ancien favori, lien mal recopié) : la page restait blanche. */
function PageIntrouvable() {
  return (
    <div className="px-6 py-24 text-center">
      <h1 className="font-heading font-bold text-2xl text-dark">Cette page n’existe pas</h1>
      <p className="text-sm text-gray-500 mt-2 mb-6">Le lien est peut-être ancien. Vos données ne sont pas concernées.</p>
      <Link to="/" className="inline-flex items-center bg-primary-dark text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-dark transition-colors">Revenir à l’accueil</Link>
    </div>
  );
}

function Chargement() {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="text-gray-400 text-sm">Chargement…</div>
    </div>
  );
}
