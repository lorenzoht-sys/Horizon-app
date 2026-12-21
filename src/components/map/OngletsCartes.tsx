// Onglets « Cartes » (21/12/2026, retour de Pierre du 20/12) : la carte des bénéficiaires et la
// gestion des zones d'intervention, auparavant deux entrées du menu, sont réunies sous « Cartes ».
// Aucune fonctionnalité retirée : les deux pages et leurs adresses (/map, /zones) restent.
// Ordinateur seulement : les zones ne sont pas encore adaptées au téléphone (routesMobile.ts,
// PREFIXES_DESKTOP_SEULEMENT), le téléphone garde la carte seule.
import { NavLink } from 'react-router-dom';
import { Map, Layers } from 'lucide-react';

const ONGLETS = [
  { to: '/map', libelle: 'Carte des bénéficiaires', icone: Map },
  { to: '/zones', libelle: "Zones d'intervention", icone: Layers },
];

export default function OngletsCartes() {
  return (
    <nav aria-label="Cartes" className="hidden md:flex gap-1 mb-5 p-1 bg-gray-100 rounded-xl w-fit">
      {ONGLETS.map(({ to, libelle, icone: Icone }) => (
        <NavLink
          key={to}
          to={to}
          end
          className={({ isActive }) =>
            `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium no-underline transition-colors ${
              isActive ? 'bg-white text-primary shadow-sm' : 'text-gray-600 hover:text-dark'
            }`}
        >
          <Icone size={14} />
          {libelle}
        </NavLink>
      ))}
    </nav>
  );
}
