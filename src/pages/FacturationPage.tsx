import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import NavigationFacturation from '../components/factures/NavigationFacturation';
import PageWrapper from '../components/layout/PageWrapper';
import { ajouterMois, libelleMois, moisCourantParis } from '../lib/chiffreAffaires';
import { dateCivileParis } from '../lib/tarifsContrats';
import { moisAFacturer } from '../lib/releveMois';
import { OngletMois } from './facturation/OngletMois';
import { OngletObligations } from './facturation/OngletObligations';
import { OngletAnnee } from './facturation/OngletAnnee';

// Écran unique « Facturation » (/factures/mois, 2026-12-03) : remplace le parcours en cinq écrans (à valider,
// émises, chiffre d'affaires, contrôle des séances, mon mois) par trois onglets qui répondent chacun à une
// question du professionnel : « Mon mois » (qu'est-ce qu'il me reste à faire ?), « Mes obligations » (que
// dois-je déclarer, et quand ?), « Mon année » (combien ai-je gagné ?). « Validées » garde
// son écran, dans la même barre (NavigationFacturation). Responsive d'emblée, voir routesMobile.ts.

type Onglet = 'mois' | 'obligations' | 'annee';
const ONGLETS: { id: Onglet; phrase: string }[] = [
  { id: 'mois', phrase: 'Vos séances deviennent des factures : vérifiez, facturez, encaissez.' },
  { id: 'obligations', phrase: 'Ce que vous déclarez, à qui et avant quand : les chiffres sont prêts à recopier.' },
  { id: 'annee', phrase: 'Ce que vous avez facturé et encaissé, mois par mois.' },
];

export default function FacturationPage() {
  const aujourdhui = useMemo(() => dateCivileParis(), []);
  const moisCourant = useMemo(() => moisCourantParis(), []);
  const [params] = useSearchParams();
  const onglet: Onglet = ONGLETS.some(o => o.id === params.get('onglet')) ? params.get('onglet') as Onglet : 'mois';
  const [mois, setMois] = useState(() => {
    // ?mois=AAAA-MM-01 : liens vers un mois précis.
    const demande = params.get('mois');
    return demande && /^\d{4}-\d{2}-01$/.test(demande) && demande <= moisCourant ? demande : moisAFacturer(aujourdhui);
  });

  const actif = ONGLETS.find(o => o.id === onglet) ?? ONGLETS[0];

  return (
    <PageWrapper>
      <NavigationFacturation actif={onglet} />
      <header className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div className="min-w-0">
          <p className="m-0 text-[13px] font-bold text-[#147A64] first-letter:uppercase">
            {new Date(`${aujourdhui}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="font-heading font-extrabold m-0 mt-0.5 text-[#1A2332] text-[26px] sm:text-[28px] tracking-[-0.3px]">Facturation</h1>
          <p className="m-0 mt-1 text-sm text-[#5A6B7A]">{actif.phrase}</p>
        </div>
        {onglet === 'mois' && (
          <div className="inline-flex items-center gap-1 h-11 rounded-full border border-[#E2EEEE] bg-white shadow-sm p-1">
            <button type="button" aria-label="Mois précédent" onClick={() => setMois(m => ajouterMois(m, -1))}
              className="h-9 w-9 grid place-items-center rounded-full text-[#1A2332] hover:bg-[#E6F5F1]"><ChevronLeft size={18} aria-hidden="true" /></button>
            <div className="min-w-[132px] text-center text-sm font-bold text-[#1A2332] first-letter:uppercase" data-testid="mois-affiche" aria-live="polite">{libelleMois(mois)}</div>
            <button type="button" aria-label="Mois suivant" disabled={mois >= moisCourant} onClick={() => setMois(m => ajouterMois(m, 1))}
              className="h-9 w-9 grid place-items-center rounded-full text-[#1A2332] hover:bg-[#E6F5F1] disabled:opacity-30 disabled:hover:bg-transparent"><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
        )}
      </header>

      <div id={`onglet-${onglet}`}>
        {onglet === 'mois' && <OngletMois mois={mois} moisCourant={moisCourant} aujourdhui={aujourdhui} onMois={setMois} />}
        {onglet === 'obligations' && <OngletObligations aujourdhui={aujourdhui} />}
        {onglet === 'annee' && <OngletAnnee aujourdhui={aujourdhui} />}
      </div>
    </PageWrapper>
  );
}
