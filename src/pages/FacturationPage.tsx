import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck2, ChevronLeft, ChevronRight, Landmark, TrendingUp, type LucideIcon } from 'lucide-react';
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
// dois-je déclarer, et quand ?), « Mon année » (combien ai-je gagné ?). Les anciens écrans restent
// accessibles par leur adresse. Responsive d'emblée, voir routesMobile.ts.

type Onglet = 'mois' | 'obligations' | 'annee';
const ONGLETS: { id: Onglet; libelle: string; icone: LucideIcon; phrase: string }[] = [
  { id: 'mois', libelle: 'Mon mois', icone: CalendarCheck2, phrase: 'Vos séances deviennent des factures : vérifiez, facturez, encaissez.' },
  { id: 'obligations', libelle: 'Mes obligations', icone: Landmark, phrase: 'Ce que vous déclarez, à qui et avant quand : les chiffres sont prêts à recopier.' },
  { id: 'annee', libelle: 'Mon année', icone: TrendingUp, phrase: 'Ce que vous avez facturé et encaissé, mois par mois.' },
];

export default function FacturationPage() {
  const aujourdhui = useMemo(() => dateCivileParis(), []);
  const moisCourant = useMemo(() => moisCourantParis(), []);
  const [params, setParams] = useSearchParams();
  const onglet: Onglet = ONGLETS.some(o => o.id === params.get('onglet')) ? params.get('onglet') as Onglet : 'mois';
  const [mois, setMois] = useState(() => moisAFacturer(aujourdhui));

  const actif = ONGLETS.find(o => o.id === onglet) ?? ONGLETS[0];
  const choisir = (id: Onglet) => setParams(id === 'mois' ? {} : { onglet: id }, { replace: true });

  return (
    <PageWrapper>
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

      <div role="tablist" aria-label="Facturation" className="grid grid-cols-3 sm:inline-flex gap-1 w-full sm:w-auto rounded-2xl border border-[#E2EEEE] bg-white shadow-sm p-1 mb-5">
        {ONGLETS.map(o => {
          const choisi = onglet === o.id;
          const Icone = o.icone;
          return (
            <button key={o.id} type="button" role="tab" aria-selected={choisi} aria-controls={`onglet-${o.id}`} onClick={() => choisir(o.id)}
              className={`h-11 px-1 sm:px-4 rounded-xl inline-flex items-center justify-center gap-2 text-[13px] sm:text-sm font-bold whitespace-nowrap transition-colors ${
                choisi ? 'bg-[#147A64] text-white shadow-sm' : 'text-[#3D4C5A] hover:bg-[#F5F9FB]'}`}>
              <Icone size={16} aria-hidden="true" className="hidden sm:block" />{o.libelle}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`onglet-${onglet}`}>
        {onglet === 'mois' && <OngletMois mois={mois} moisCourant={moisCourant} aujourdhui={aujourdhui} />}
        {onglet === 'obligations' && <OngletObligations aujourdhui={aujourdhui} />}
        {onglet === 'annee' && <OngletAnnee aujourdhui={aujourdhui} />}
      </div>
    </PageWrapper>
  );
}
