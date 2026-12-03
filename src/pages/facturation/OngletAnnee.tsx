import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRecapitulatif } from '../../hooks/useRecapitulatif';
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
  const max = Math.max(1, ...mois.map(m => m.caSap + m.caHorsSap));
  const carte = 'bg-white rounded-[20px] border border-[#E2EEEE] px-5 py-4';

  return (
    <div className="flex flex-col gap-4">
      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Impossible de charger l'année : {erreur}</div>}

      {prevision && prevision.nbSeances > 0 && (
        <section className="rounded-[20px] bg-[#EAF2FA] px-5 py-4 text-sm text-[#1A5F9E]" data-testid="prevision-mois">
          <strong>Ce mois-ci, encore {prevision.nbSeances} séance{prevision.nbSeances > 1 ? 's' : ''} prévue{prevision.nbSeances > 1 ? 's' : ''} : environ {formaterEuro(prevision.montant)} de plus.</strong>
          {prevision.sansTarif > 0 && <> ({prevision.sansTarif} sans tarif, non comptée{prevision.sansTarif > 1 ? 's' : ''}.)</>}
        </section>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Facturé', total.ca, `dont SAP ${formaterEuro(total.caSap)}`],
          ['Encaissé', total.encaisse, 'règlements reçus'],
          ['Hors SAP', total.caHorsSap, 'structures, autres'],
          ['Revenus CESU', total.revenusCesu, 'salaire, à part'],
        ].map(([libelle, valeur, detail]) => (
          <div key={libelle as string} className={carte}>
            <div className="text-xs font-medium text-[#5A6B7A]">{libelle}</div>
            <div className="text-2xl font-extrabold tabular-nums text-dark mt-1">{chargement ? '…' : formaterEuro(valeur as number)}</div>
            <div className="text-xs text-[#5A6B7A]">{detail}</div>
          </div>
        ))}
      </div>

      <section className={carte} aria-labelledby="annee-titre">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 id="annee-titre" className="m-0 text-base font-extrabold text-dark">Chiffre d'affaires facturé par mois</h2>
          <label className="text-sm text-[#5A6B7A]">Année{' '}
            <select value={annee} onChange={e => setAnnee(Number(e.target.value))} className="h-10 rounded-xl border border-[#7C8DA0] px-2 text-dark bg-white">
              {[anneeCourante, anneeCourante - 1].map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <div className="flex items-end gap-1.5 h-40" role="img"
          aria-label={`Chiffre d'affaires ${annee} par mois : ${mois.map(m => `${libelleMois(m.mois)} ${formaterEuro(m.caSap + m.caHorsSap)}`).join(', ')}`}>
          {mois.map((m, i) => {
            const v = m.caSap + m.caHorsSap;
            return (
              <div key={m.mois} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={`${libelleMois(m.mois)} : ${formaterEuro(v)}`}>
                <div className="w-full max-w-[36px] flex flex-col justify-end" style={{ height: `${Math.round((v / max) * 100)}%` }}>
                  {m.caHorsSap > 0 && <div className="bg-[#7FC8B8] rounded-t-md" style={{ height: `${(m.caHorsSap / v) * 100}%` }} />}
                  {m.caSap > 0 && <div className={`bg-[#147A64] ${m.caHorsSap > 0 ? '' : 'rounded-t-md'}`} style={{ height: `${(m.caSap / v) * 100}%` }} />}
                </div>
                <span className="text-[11px] text-[#5A6B7A]" aria-hidden="true">{INITIALES[i]}</span>
              </div>
            );
          })}
        </div>
        <div className="flex gap-4 mt-2 text-xs text-[#5A6B7A]" aria-hidden="true">
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#147A64]" />SAP</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#7FC8B8]" />Hors SAP</span>
        </div>
      </section>

      <nav aria-label="Détails" className="flex flex-wrap gap-2">
        <Link to="/factures" className="h-11 inline-flex items-center px-4 rounded-xl border border-[#7C8DA0] bg-white text-sm font-bold text-dark">Toutes les factures émises</Link>
        <Link to="/factures/ca" className="h-11 inline-flex items-center px-4 rounded-xl border border-[#7C8DA0] bg-white text-sm font-bold text-dark">Détail par bénéficiaire</Link>
      </nav>
    </div>
  );
}
