import { Link } from 'react-router-dom';
import { CalendarCheck2, FileCheck2, FileText, Landmark, TrendingUp, type LucideIcon } from 'lucide-react';

// Navigation unique de la facturation (22/12/2026). Les écrans « à valider » et « validées » ne
// s'atteignaient que par des liens en chaîne, différents selon l'écran d'où l'on venait. La même
// barre est maintenant affichée partout, dans l'ordre du travail : préparer, valider, encaisser,
// déclarer, regarder l'année.

export type EcranFacturation = 'mois' | 'a-valider' | 'validees' | 'obligations' | 'annee';

const ECRANS: { id: EcranFacturation; libelle: string; icone: LucideIcon; vers: string }[] = [
  { id: 'mois', libelle: 'Mon mois', icone: CalendarCheck2, vers: '/factures/mois' },
  { id: 'a-valider', libelle: 'À valider', icone: FileCheck2, vers: '/factures/a-valider' },
  { id: 'validees', libelle: 'Validées', icone: FileText, vers: '/factures' },
  { id: 'obligations', libelle: 'Mes obligations', icone: Landmark, vers: '/factures/mois?onglet=obligations' },
  { id: 'annee', libelle: 'Mon année', icone: TrendingUp, vers: '/factures/mois?onglet=annee' },
];

export default function NavigationFacturation({ actif }: { actif: EcranFacturation }) {
  return (
    // Sur téléphone, les cinq entrées passent à la ligne plutôt que de défiler hors de l'écran.
    <nav aria-label="Facturation" className="flex flex-wrap gap-1 w-full sm:w-fit rounded-2xl border border-[#E2EEEE] bg-white shadow-sm p-1 mb-5">
      {ECRANS.map(({ id, libelle, icone: Icone, vers }) => (
        <Link key={id} to={vers} aria-current={id === actif ? 'page' : undefined}
          className={`h-11 px-3 sm:px-4 flex-auto sm:flex-none rounded-xl inline-flex items-center justify-center gap-2 text-[13px] sm:text-sm font-bold whitespace-nowrap no-underline transition-colors ${
            id === actif ? 'bg-[#147A64] text-white shadow-sm' : 'text-[#3D4C5A] hover:bg-[#F5F9FB]'}`}>
          <Icone size={16} aria-hidden="true" className="hidden sm:block" />{libelle}
        </Link>
      ))}
    </nav>
  );
}
