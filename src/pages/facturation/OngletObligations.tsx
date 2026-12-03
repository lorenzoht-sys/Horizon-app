import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarClock, Copy } from 'lucide-react';
import { useRecapitulatif } from '../../hooks/useRecapitulatif';
import { libelleMois } from '../../lib/chiffreAffaires';
import { formaterDate, formaterEuro } from '../../lib/facturesAValider';
import { heuresArrondies, parTrimestre, plafondHorsSap, prochainesEcheances, totauxAnnee } from '../../lib/obligations';

// Onglet « Mes obligations » de l'écran unique (2026-12-03) : que dois-je déclarer, et quand ? Les chiffres
// NOVA (heures, clients) et Urssaf (chiffre d'affaires encaissé) sont calculés depuis les séances et les
// règlements, prêts à recopier ; le plafond de 30 % hors SAP est surveillé. Aides, pas avis : à confirmer
// par l'expert-comptable (l'écran le dit).

export function OngletObligations({ aujourdhui }: { aujourdhui: string }) {
  const anneeCourante = Number(aujourdhui.slice(0, 4));
  const [annee, setAnnee] = useState(anneeCourante);
  const { mois, precedente, chargement, erreur } = useRecapitulatif(annee);
  const trimestres = useMemo(() => parTrimestre(mois), [mois]);
  const total = useMemo(() => totauxAnnee(mois), [mois]);
  const plafond = useMemo(() => plafondHorsSap(total.caHorsSap, totauxAnnee(precedente).ca, total.ca), [total, precedente]);
  const echeances = useMemo(() => prochainesEcheances(aujourdhui), [aujourdhui]);
  const moisCourant = aujourdhui.slice(0, 7);

  async function copier(texte: string) {
    try { await navigator.clipboard.writeText(texte); toast.success(`Copié : ${texte}`); } catch { toast.error('Copie refusée par le navigateur'); }
  }
  const boutonCopier = (valeur: string, libelle: string) => (
    <button type="button" onClick={() => void copier(valeur)} aria-label={`Copier ${libelle}`}
      className="h-7 w-7 inline-grid place-items-center rounded-md text-[#147A64] hover:bg-[#E6F5F1]"><Copy size={13} aria-hidden="true" /></button>
  );
  const carte = 'bg-white rounded-[20px] border border-[#E2EEEE] px-5 py-4';
  const tonPlafond = { ok: 'bg-[#E6F5F1] text-[#147A64]', attention: 'bg-[#FEF5E7] text-[#8A5300]', depasse: 'bg-[#FEF0EF] text-[#B42318]', inconnu: 'bg-[#F5F9FB] text-dark' }[plafond.niveau];

  return (
    <div className="flex flex-col gap-4">
      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Impossible de charger les chiffres : {erreur}</div>}

      <section className={carte} aria-labelledby="echeances-titre">
        <h2 id="echeances-titre" className="m-0 mb-2 inline-flex items-center gap-2 text-base font-extrabold text-dark"><CalendarClock size={18} aria-hidden="true" />Prochaines échéances</h2>
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {echeances.map(e => (
            <li key={e.quoi} className="flex flex-wrap gap-x-3 text-sm">
              <span className="font-bold text-dark min-w-[110px]">avant le {formaterDate(e.date)}</span>
              <span className="text-dark">{e.quoi}</span>
              <span className="basis-full text-xs text-[#5A6B7A]">{e.detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={`rounded-[20px] px-5 py-4 ${tonPlafond}`} data-testid="plafond-hors-sap">
        <h2 className="m-0 text-sm font-extrabold">Activité hors services à la personne {annee}</h2>
        {plafond.niveau === 'inconnu' ? (
          <p className="m-0 mt-1 text-sm">
            {formaterEuro(total.caHorsSap)} hors SAP, soit {Math.round(plafond.partAnnee * 100)} % de votre chiffre d'affaires {annee}.
            Le plafond (30 % du chiffre d'affaires {annee - 1}) ne peut pas être calculé : {annee - 1} n'est pas dans Horizon.
          </p>
        ) : (
          <>
            <p className="m-0 mt-1 text-sm">
              {formaterEuro(total.caHorsSap)} sur un plafond de {formaterEuro(plafond.plafond ?? 0)} (30 % de votre chiffre d'affaires {annee - 1}) :
              {' '}{Math.round(plafond.utilise * 100)} % utilisé.{plafond.niveau === 'depasse' ? ' Plafond dépassé : parlez-en à votre expert-comptable.' : plafond.niveau === 'attention' ? ' Vous approchez du plafond.' : ''}
            </p>
            <div className="mt-2 h-2 rounded-full bg-white/70 overflow-hidden" aria-hidden="true">
              <div className="h-full rounded-full bg-current" style={{ width: `${Math.min(100, Math.round(plafond.utilise * 100))}%` }} />
            </div>
          </>
        )}
      </section>

      <section className={carte} aria-labelledby="declarations-titre">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 id="declarations-titre" className="m-0 text-base font-extrabold text-dark">Chiffres à déclarer</h2>
          <label className="text-sm text-[#5A6B7A]">Année{' '}
            <select value={annee} onChange={e => setAnnee(Number(e.target.value))} className="h-10 rounded-xl border border-[#7C8DA0] px-2 text-dark bg-white">
              {[anneeCourante, anneeCourante - 1].map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <p className="m-0 mb-3 text-xs text-[#5A6B7A]">
          NOVA : heures réalisées chez vos clients SAP (arrondies à l'heure supérieure) et nombre de clients. Urssaf : chiffre d'affaires
          encaissé. Calculés depuis vos séances et vos règlements enregistrés : vérifiez-les, et faites confirmer les règles par votre expert-comptable.
        </p>
        {chargement ? <p className="text-sm text-[#5A6B7A]">Chargement…</p> : (
          <div className="flex flex-col gap-3">
            {trimestres.filter(t => t.mois.some(m => m.mois.slice(0, 7) <= moisCourant)).reverse().map(t => (
              <div key={t.numero} className="rounded-xl border border-[#E2EEEE]" data-testid={`trimestre-${t.numero}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#F5F9FB] rounded-t-xl text-sm">
                  <strong className="text-dark">{t.numero}{t.numero === 1 ? 'er' : 'e'} trimestre</strong>
                  <span className="text-[#5A6B7A]">{t.heures} h SAP · encaissé {formaterEuro(t.encaisse)}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead><tr className="text-left text-xs text-[#5A6B7A]">
                      <th className="px-4 py-2 font-semibold">Mois</th><th className="px-2 py-2 font-semibold">Heures SAP</th>
                      <th className="px-2 py-2 font-semibold">Clients SAP</th><th className="px-2 py-2 font-semibold">CA encaissé</th>
                      <th className="px-2 py-2 font-semibold">CA facturé SAP</th>
                    </tr></thead>
                    <tbody>
                      {t.mois.filter(m => m.mois.slice(0, 7) <= moisCourant).map(m => (
                        <tr key={m.mois} className="border-t border-[#E2EEEE]">
                          <td className="px-4 py-2 text-dark first-letter:uppercase">{libelleMois(m.mois)}</td>
                          <td className="px-2 py-2 tabular-nums">{heuresArrondies(m.minutesSap)} h {boutonCopier(String(heuresArrondies(m.minutesSap)), 'les heures')}</td>
                          <td className="px-2 py-2 tabular-nums">{m.clientsSap} {boutonCopier(String(m.clientsSap), 'le nombre de clients')}</td>
                          <td className="px-2 py-2 tabular-nums">{formaterEuro(m.encaisse)} {boutonCopier(String(Math.round(m.encaisse)), 'le chiffre d\'affaires encaissé')}</td>
                          <td className="px-2 py-2 tabular-nums text-[#5A6B7A]">{formaterEuro(m.caSap)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={carte}>
        <h2 className="m-0 text-base font-extrabold text-dark">Attestations fiscales {anneeCourante}</h2>
        <p className="m-0 mt-1 text-sm text-dark">
          Chaque client SAP doit recevoir son attestation avant le 31 mars {anneeCourante + 1}. Horizon les préparera automatiquement à partir de janvier, une fois
          leurs mentions validées par votre expert-comptable.
        </p>
      </section>
    </div>
  );
}
