import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Building2, FileText, HandCoins, TrendingUp, Users, Wallet } from 'lucide-react';
import { Bandeau, CarteSection, ChiffreCle, ChoixAnnee, TitreSection } from './Elements';
import { BOUTON_SECONDAIRE } from './styles';
import { useRecapitulatif } from '../../hooks/useRecapitulatif';
import { useEnPreparation } from '../../hooks/useEnPreparation';
import { usePrevisionMois } from '../../hooks/usePrevisionMois';
import { libelleMois, moisCourantParis } from '../../lib/chiffreAffaires';
import { formaterEuro } from '../../lib/facturesAValider';
import { totauxAnnee } from '../../lib/obligations';

// Onglet « Mon année » de l'écran unique (2026-12-03) : combien ai-je gagné, et combien vais-je gagner ce
// mois-ci ? Chiffre d'affaires facturé par mois (SAP et hors SAP), encaissé, CESU à part, prévision du mois
// en cours d'après les séances planifiées. Les factures émises et le détail par bénéficiaire restent un clic
// plus loin.

const INITIALES = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function OngletAnnee({ aujourdhui }: { aujourdhui: string }) {
  const anneeCourante = Number(aujourdhui.slice(0, 4));
  const [annee, setAnnee] = useState(anneeCourante);
  const { mois, chargement, erreur } = useRecapitulatif(annee);
  const total = useMemo(() => totauxAnnee(mois), [mois]);
  const moisCourant = useMemo(() => moisCourantParis(), []);
  const prevision = usePrevisionMois(moisCourant, annee === anneeCourante);
  const max = echelle(Math.max(1, ...mois.map(m => m.caSap + m.caHorsSap)));
  const indexCourant = annee === anneeCourante ? Number(aujourdhui.slice(5, 7)) - 1 : -1;
  const factureCourant = indexCourant >= 0 ? (mois[indexCourant]?.caSap ?? 0) + (mois[indexCourant]?.caHorsSap ?? 0) : 0;

  // Le mois en cours ne se facture qu'une fois fini : ce qui est déjà fait est « en préparation ». La prévision
  // l'oubliait jusqu'au 22/12/2026 et n'annonçait que les séances restantes.
  const dejaFait = factureCourant + (useEnPreparation(annee === anneeCourante ? moisCourant : '')[moisCourant.slice(0, 7)] ?? 0);

  return (
    <div className="flex flex-col gap-4">
      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Impossible de charger l'année : {erreur}</div>}

      {prevision && prevision.nbSeances > 0 && (
        <Bandeau testid="prevision-mois" icone={TrendingUp} surtitre={`Prévision de ${libelleMois(moisCourant)}`}
          titre={<>Encore {prevision.nbSeances} séance{prevision.nbSeances > 1 ? 's' : ''} prévue{prevision.nbSeances > 1 ? 's' : ''} ce mois-ci : environ {formaterEuro(prevision.montant)} de plus.
            <span className="block text-[15px] font-normal text-[#3D4C5A] mt-1">
              Déjà réalisé : {formaterEuro(dejaFait)}. De quoi terminer le mois autour de {formaterEuro(dejaFait + prevision.montant)}, si toutes ont lieu.
              {prevision.sansTarif > 0 && <> {prevision.sansTarif} sans tarif, non comptée{prevision.sansTarif > 1 ? 's' : ''}.</>}
            </span></>} />
      )}

      <TitreSection detail="Horizon et autre logiciel, CESU à part" action={<ChoixAnnee annee={annee} annees={[anneeCourante, anneeCourante - 1]} onChange={setAnnee} />}>
        Année {annee}
      </TitreSection>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <ChiffreCle libelle="Facturé" valeur={formaterEuro(total.ca)} icone={FileText} ton="vert" chargement={chargement} detail={`dont SAP ${formaterEuro(total.caSap)}`} />
        <ChiffreCle libelle="Encaissé" valeur={formaterEuro(total.encaisse)} icone={Wallet} ton="vert" couleurValeur="#147A64" chargement={chargement} detail="règlements reçus" />
        <ChiffreCle libelle="Hors SAP" valeur={formaterEuro(total.caHorsSap)} icone={Building2} ton="neutre" chargement={chargement} detail="structures, autres" />
        <ChiffreCle libelle="Revenus CESU" valeur={formaterEuro(total.revenusCesu)} icone={HandCoins} ton="bleu" chargement={chargement} detail="salaire, déclaré à part" />
      </div>

      <CarteSection id="annee-titre" icone={BarChart3} titre="Chiffre d'affaires facturé, mois par mois"
        aide="Passez sur une barre pour voir son montant. Le mois en cours est en vert clair."
        action={
          <div className="flex gap-4 text-xs font-semibold text-[#5A6B7A]" aria-hidden="true">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#147A64]" />SAP</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#7FC8B8]" />Hors SAP</span>
          </div>
        }>
        <div className="relative h-52 pl-12" role="img"
          aria-label={`Chiffre d'affaires ${annee} par mois : ${mois.map(m => `${libelleMois(m.mois)} ${formaterEuro(m.caSap + m.caHorsSap)}`).join(', ')}`}>
          {[1, 0.5, 0].map(f => (
            <div key={f} className="absolute left-0 right-0 flex items-center gap-2" style={{ bottom: `calc(${f} * (100% - 24px) + 24px)`, transform: 'translateY(50%)' }} aria-hidden="true">
              <span className="w-10 text-right text-[11px] tabular-nums text-[#5A6B7A]">{abrege(max * f)}</span>
              <span className={`flex-1 border-t ${f === 0 ? 'border-[#C9D6DF]' : 'border-dashed border-[#E2EEEE]'}`} />
            </div>
          ))}
          <div className="relative h-full flex items-end gap-1 sm:gap-2">
            {mois.map((m, i) => {
              const v = m.caSap + m.caHorsSap;
              const courant = i === indexCourant;
              return (
                <div key={m.mois} className="group relative flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="pointer-events-none absolute -top-1 z-10 whitespace-nowrap rounded-lg bg-[#1A2332] px-2 py-1 text-[11px] font-semibold text-white opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true">
                    {formaterEuro(v)}
                  </span>
                  <div className="w-full max-w-[34px] flex flex-col justify-end" style={{ height: `calc((100% - 24px) * ${v / max})` }}>
                    {m.caHorsSap > 0 && <div className="bg-[#7FC8B8] rounded-t-lg" style={{ height: `${(m.caHorsSap / v) * 100}%` }} />}
                    {m.caSap > 0 && <div className={`${courant ? 'bg-[#1CA48C]' : 'bg-[#147A64]'} ${m.caHorsSap > 0 ? '' : 'rounded-t-lg'} group-hover:brightness-110`} style={{ height: `${(m.caSap / v) * 100}%` }} />}
                  </div>
                  <span className={`h-4 text-[11px] ${courant ? 'font-extrabold text-[#147A64]' : 'text-[#5A6B7A]'}`} aria-hidden="true">{INITIALES[i]}</span>
                </div>
              );
            })}
          </div>
        </div>
      </CarteSection>

      <nav aria-label="Pour aller plus loin" className="flex flex-wrap gap-2">
        <Link to="/factures" className={BOUTON_SECONDAIRE}><FileText size={16} aria-hidden="true" className="text-[#147A64]" />Toutes les factures validées</Link>
        <Link to="/factures/ca" className={BOUTON_SECONDAIRE}><Users size={16} aria-hidden="true" className="text-[#147A64]" />Détail par bénéficiaire</Link>
      </nav>
    </div>
  );
}

/** Haut d'échelle lisible : 1, 2 ou 5 × une puissance de 10, au-dessus du maximum. */
function echelle(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].map(k => k * p).find(k => k >= v) ?? v);
}
const abrege = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k€` : `${Math.round(v)} €`);
