import { Link } from 'react-router-dom';
import { CalendarClock, Receipt, Smartphone, UserRound, type LucideIcon } from 'lucide-react';

// Paramètres en quatre écrans courts (23/12/2026). C'était une seule page de douze sections : le bouton
// « Enregistrer » du profil se trouvait tout en bas, après les rappels, l'export et les données, et la facturation
// vivait ailleurs en recopiant l'identité.

type EcranParametres = 'profil' | 'facturation' | 'agenda' | 'application';

const ECRANS: { id: EcranParametres; libelle: string; icone: LucideIcon; vers: string }[] = [
  { id: 'profil', libelle: 'Mon profil', icone: UserRound, vers: '/settings' },
  { id: 'facturation', libelle: 'Facturation', icone: Receipt, vers: '/settings/facturation' },
  { id: 'agenda', libelle: 'Agenda et rappels', icone: CalendarClock, vers: '/settings?onglet=agenda' },
  { id: 'application', libelle: 'Appli et données', icone: Smartphone, vers: '/settings?onglet=application' },
];

export function NavigationParametres({ actif, modifie, onAbandonner }: {
  actif: EcranParametres;
  /** Saisie non enregistrée : on prévient avant de partir. */
  modifie: boolean;
  /** Départ confirmé : la saisie revient à ce qui est enregistré (l'écran reste monté pour certains onglets). */
  onAbandonner?: () => void;
}) {
  return (
    <nav aria-label="Paramètres" className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1 w-full sm:w-fit rounded-2xl border border-[#E2EEEE] bg-white shadow-sm p-1 mb-6">
      {ECRANS.map(({ id, libelle, icone: Icone, vers }) => (
        <Link key={id} to={vers} replace aria-current={id === actif ? 'page' : undefined}
          onClick={e => {
            if (!modifie || id === actif) return;
            if (window.confirm('Vos modifications ne sont pas enregistrées. Quitter cet écran sans les garder ?')) onAbandonner?.();
            else e.preventDefault();
          }}
          className={`min-h-11 px-3 sm:px-4 rounded-xl inline-flex items-center justify-center gap-2 text-center text-[13px] sm:text-sm font-bold no-underline transition-colors ${
            id === actif ? 'bg-[#147A64] text-white shadow-sm' : 'text-[#3D4C5A] hover:bg-[#F5F9FB]'}`}>
          <Icone size={16} aria-hidden="true" className="hidden sm:block" />{libelle}
        </Link>
      ))}
    </nav>
  );
}
