import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Home, Calendar, Settings, Users, Building2,
  LogOut, Map, BarChart2, Bot, Library, ShieldCheck, User, Receipt,
} from 'lucide-react';
import { initialesPraticien } from '../../lib/initiales';
import { IndicateurConnexion, BoutonInstallerApp } from '../pwa/PWAComponents';
import { lirePraticien } from '../../lib/acces/praticien';
import { utilisateurCourant } from '../../lib/session';
import LegalFooterLinks from '../legal/LegalFooterLinks';
import { useAppRole } from '../../hooks/useAppRole';

interface Props {
  onLogout: () => void;
}

interface PraticienInfo {
  prenom: string;
  nom: string;
  titre: string;
  siret: string | null;
  numero_sap: string | null;
}

interface ItemNav { path: string; icon: typeof Home; label: string; end: boolean; /** Préfixe d'URL qui garde l'entrée active sur les écrans voisins. */ prefixe?: string }

const NAV_ITEMS: ItemNav[] = [
  { path: '/',          icon: Home,      label: 'Tableau de bord', end: true  },
  // Même place que sur téléphone (22/12/2026) : la liste n'était visible qu'en bas du tableau de bord,
  // les structures derrière un filtre de cette liste.
  { path: '/#beneficiaires', icon: Users, label: 'Bénéficiaires', end: false },
  { path: '/structures', icon: Building2, label: 'Structures',   end: false },
  { path: '/agenda-v2', icon: Calendar,  label: 'Agenda',          end: false },
  { path: '/bibliotheque', icon: Library, label: 'Bibliothèque',    end: false },
  { path: '/assistant',  icon: Bot,       label: 'Mon assistant',   end: false },
  // « Cartes » réunit la carte des bénéficiaires et les zones d'intervention (21/12/2026, retour de Pierre).
  { path: '/map', prefixe: '/zones', icon: Map, label: 'Cartes', end: false },
  { path: '/stats',     icon: BarChart2, label: 'Mes stats',       end: false },
  // Facturation : on arrive sur « Mon mois » (2026-12-03, lot 3), l'écran de fin de mois qui mène aux
  // autres (à valider, émises, chiffre d'affaires, contrôle) ; l'entrée reste active sur tout /factures.
  { path: '/factures/mois', prefixe: '/factures', icon: Receipt, label: 'Facturation', end: false },
];

export default function Sidebar({ onLogout }: Props) {
  const [praticien, setPraticien] = useState<PraticienInfo | null>(null);
  const { estAdmin } = useAppRole();
  const { pathname, hash } = useLocation();
  const surBeneficiaires = (pathname === '/' && hash === '#beneficiaires') || pathname.startsWith('/participant');
  // React Router ignore l'ancre pour décider du lien actif : elle est comparée ici.
  const estActif = (item: ItemNav, isActive: boolean) => {
    if (item.path === '/#beneficiaires') return surBeneficiaires;
    if (item.path === '/') return isActive && !surBeneficiaires;
    return isActive || Boolean(item.prefixe && pathname.startsWith(item.prefixe));
  };

  async function fetchPraticien() {
    const user = await utilisateurCourant();
    if (!user) return;
    const { data } = await lirePraticien(user.id, 'prenom, nom, titre, siret, numero_sap');
    if (data) setPraticien(data);
  }

  useEffect(() => {
    fetchPraticien();
    const handler = () => fetchPraticien();
    window.addEventListener('settings_praticien_updated', handler);
    return () => window.removeEventListener('settings_praticien_updated', handler);
  }, []);

  const prenom         = praticien?.prenom || '';
  const nom            = praticien?.nom    || '';
  const titrePraticien = praticien?.titre  || 'Praticien APA';
  // Vide tant que la fiche praticien n'a ni prenom ni nom : la pastille
  // affiche alors une silhouette, pas deux lettres inventees. Voir
  // src/lib/initiales.ts.
  const initiales      = initialesPraticien(prenom, nom);
  const incomplete     = !praticien?.siret || !praticien?.numero_sap;

  return (
    <div
      className="fixed left-0 top-0 bottom-0 flex flex-col z-50"
      style={{
        width: 220,
        background: 'rgba(26, 35, 50, 0.82)',
        backdropFilter: 'blur(20px) saturate(150%)',
        WebkitBackdropFilter: 'blur(20px) saturate(150%)',
        borderRight: '0.5px solid rgba(255,255,255,0.07)',
        boxShadow: '1px 0 0 rgba(0,0,0,0.08), 4px 0 20px rgba(0,0,0,0.10)',
      }}
    >
      {/* Logo */}
      <div style={{ padding: '32px 20px 20px 16px' }}>
        <NavLink to="/" className="block">
          <img
            src="/logo-horizon.png?v=2"
            alt="Horizon"
            style={{ width: 150, height: 'auto', display: 'block' }}
            onError={e => {
              const img = e.target as HTMLImageElement;
              img.src = '/logo-horizon.svg';
              img.style.height = '32px';
            }}
          />
        </NavLink>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto scrollbar-hide" style={{ padding: '0 8px 8px 0' }}>
        {NAV_ITEMS.map(item => (
          <div key={item.path} style={{ marginBottom: 2 }}>
            <NavLink
              to={item.path}
              end={item.end}
              className={({ isActive }) =>
                `sidebar-nav-item no-underline${estActif(item, isActive) ? ' sidebar-nav-active' : ''}`
              }
            >
              <item.icon size={16} className="flex-shrink-0" />
              {item.label}
            </NavLink>
          </div>
        ))}

        {/* Administration — visible uniquement pour un admin.
            Confort d'affichage, PAS une protection : le serveur refuse en
            403 toute action admin.* d'un non-admin, et la page elle-même
            n'affiche rien à qui n'est pas admin. Masquer l'entrée évite
            juste un menu qui mènerait à un mur. */}
        {estAdmin && (
          <div style={{ marginBottom: 2 }}>
            <NavLink
              to="/admin/comptes"
              className={({ isActive }) =>
                `sidebar-nav-item no-underline${isActive ? ' sidebar-nav-active' : ''}`
              }
            >
              <ShieldCheck size={16} className="flex-shrink-0" />
              Administration
            </NavLink>
          </div>
        )}

        {/* Paramètres avec indicateur de complétion */}
        <div style={{ marginBottom: 2 }}>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `sidebar-nav-item relative no-underline${isActive ? ' sidebar-nav-active' : ''}`
            }
          >
            <Settings size={16} className="flex-shrink-0" />
            Paramètres
            {incomplete && (
              <span className="absolute w-1.5 h-1.5 rounded-full bg-warning" style={{ right: 10, top: '50%', transform: 'translateY(-50%)' }} />
            )}
          </NavLink>
        </div>
      </nav>

      {/* Section praticien */}
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', padding: '16px 16px 20px' }}>

        {/* Avatar + infos + dot en ligne */}
        <div className="flex items-center gap-3 mb-3">
          <div
            className="flex-shrink-0 flex items-center justify-center font-bold text-white rounded-full"
            style={{ width: 36, height: 36, background: 'var(--color-teal)', fontSize: 12 }}
          >
            {initiales || <User size={18} strokeWidth={2.2} aria-label="Identité non renseignée" />}
          </div>
          <div className="flex-1 min-w-0">
            <div
              className="text-white font-semibold truncate"
              style={{ fontSize: 13, lineHeight: 1.3 }}
            >
              {prenom} {nom}
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', lineHeight: 1.3 }}>
              {titrePraticien}
            </div>
          </div>
          <span
            className="online-pulse flex-shrink-0 rounded-full"
            style={{ width: 7, height: 7, background: '#27AE60', display: 'inline-block' }}
          />
        </div>

        <div className="mb-2">
          <IndicateurConnexion />
        </div>
        <div className="mb-3">
          <BoutonInstallerApp compact />
        </div>

        {/* Déconnexion — icône seule + tooltip natif */}
        <button
          onClick={onLogout}
          title="Déconnexion"
          className="flex items-center justify-center rounded-lg"
          style={{
            width: 32, height: 32,
            background: 'rgba(255,255,255,0.05)',
            border: 'none',
            cursor: 'pointer',
            color: 'rgba(255,255,255,0.35)',
            transition: 'all 150ms cubic-bezier(0.4,0,0.2,1)',
          }}
          onMouseEnter={e => {
            (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.10)';
            (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.70)';
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.05)';
            (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.35)';
          }}
        >
          <LogOut size={14} />
        </button>

        <LegalFooterLinks variant="dark" style={{ marginTop: 14 }} />
      </div>
    </div>
  );
}
