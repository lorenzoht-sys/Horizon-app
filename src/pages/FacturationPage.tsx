import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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
const ONGLETS: { id: Onglet; libelle: string }[] = [
  { id: 'mois', libelle: 'Mon mois' },
  { id: 'obligations', libelle: 'Mes obligations' },
  { id: 'annee', libelle: 'Mon année' },
];

export default function FacturationPage() {
  const aujourdhui = useMemo(() => dateCivileParis(), []);
  const moisCourant = useMemo(() => moisCourantParis(), []);
  const [params, setParams] = useSearchParams();
  const onglet: Onglet = ONGLETS.some(o => o.id === params.get('onglet')) ? params.get('onglet') as Onglet : 'mois';
  const [mois, setMois] = useState(() => moisAFacturer(aujourdhui));

  const choisir = (id: Onglet) => setParams(id === 'mois' ? {} : { onglet: id }, { replace: true });

  return (
    <PageWrapper>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="m-0 text-2xl font-extrabold text-dark">Facturation</h1>
        {onglet === 'mois' && (
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Mois précédent" onClick={() => setMois(m => ajouterMois(m, -1))}
              className="h-11 w-11 grid place-items-center rounded-xl border border-[#7C8DA0] bg-white text-dark"><ChevronLeft size={18} /></button>
            <div className="min-w-[150px] text-center text-base font-extrabold text-dark first-letter:uppercase" data-testid="mois-affiche">{libelleMois(mois)}</div>
            <button type="button" aria-label="Mois suivant" disabled={mois >= moisCourant} onClick={() => setMois(m => ajouterMois(m, 1))}
              className="h-11 w-11 grid place-items-center rounded-xl border border-[#7C8DA0] bg-white text-dark disabled:opacity-30"><ChevronRight size={18} /></button>
          </div>
        )}
      </div>

      <div role="tablist" aria-label="Facturation" className="grid grid-cols-3 sm:inline-flex gap-1 w-full sm:w-auto rounded-full border border-[#E2EEEE] bg-white p-1 mb-4">
        {ONGLETS.map(o => (
          <button key={o.id} type="button" role="tab" aria-selected={onglet === o.id} aria-controls={`onglet-${o.id}`} onClick={() => choisir(o.id)}
            className={`h-10 px-1 sm:px-4 rounded-full text-[13px] sm:text-sm font-bold whitespace-nowrap ${onglet === o.id ? 'bg-[#147A64] text-white' : 'text-dark hover:bg-[#F5F9FB]'}`}>
            {o.libelle}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`onglet-${onglet}`}>
        {onglet === 'mois' && <OngletMois mois={mois} moisCourant={moisCourant} aujourdhui={aujourdhui} />}
        {onglet === 'obligations' && <OngletObligations aujourdhui={aujourdhui} />}
        {onglet === 'annee' && <OngletAnnee aujourdhui={aujourdhui} />}
      </div>
    </PageWrapper>
  );
}
