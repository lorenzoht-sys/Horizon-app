import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarClock, Copy, FileCheck2, Gauge, Info } from 'lucide-react';
import { Pastille } from '../../components/ui/Carte';
import { Bandeau, CarteSection, ChoixAnnee, TitreSection } from './Elements';
import { TONS } from './styles';
import { useRecapitulatif } from '../../hooks/useRecapitulatif';
import { libelleMois } from '../../lib/chiffreAffaires';
import { formaterDate, formaterEuro } from '../../lib/facturesAValider';
import { heuresArrondies, parTrimestre, plafondHorsSap, prochainesEcheances, totauxAnnee } from '../../lib/obligations';

// Onglet « Mes obligations » de l'écran unique (2026-12-03) : que dois-je déclarer, et quand ? Les chiffres
// NOVA (heures, clients) et Urssaf (chiffre d'affaires encaissé) sont calculés depuis les séances et les
// règlements, prêts à recopier ; le plafond de 30 % hors SAP est surveillé. Aides, pas avis : à confirmer
// par l'expert-comptable (l'écran le dit).

const MOIS_COURTS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];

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
  const valeurCopiable = (affiche: string, valeur: string, libelle: string) => (
    <button type="button" onClick={() => void copier(valeur)} aria-label={`Copier ${libelle} : ${valeur}`} title="Copier"
      className="group inline-flex items-center gap-1.5 h-8 -ml-2 px-2 rounded-lg tabular-nums font-semibold text-[#1A2332] hover:bg-[#E6F5F1]">
      {affiche}<Copy size={13} aria-hidden="true" className="text-[#147A64] opacity-60 group-hover:opacity-100" />
    </button>
  );
  const pct = Math.min(100, Math.round(plafond.utilise * 100));
  const tonPlafond = ({ ok: 'vert', attention: 'orange', depasse: 'rouge', inconnu: 'neutre' } as const)[plafond.niveau];
  const jours = (date: string) => Math.max(0, Math.round((Date.parse(date) - Date.parse(aujourdhui)) / 86400000));
  const [prochaine, ...suivantes] = echeances;

  return (
    <div className="flex flex-col gap-4">
      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Impossible de charger les chiffres : {erreur}</div>}

      {prochaine && (
        <Bandeau icone={CalendarClock} surtitre={jours(prochaine.date) === 0 ? 'Prochaine échéance : aujourd\'hui' : `Prochaine échéance : dans ${jours(prochaine.date)} jour${jours(prochaine.date) > 1 ? 's' : ''}`}
          titre={<>{prochaine.quoi}, avant le {formaterDate(prochaine.date)}.<span className="block text-[15px] font-normal text-[#3D4C5A] mt-1">{prochaine.detail}</span></>}>
          {suivantes.length > 0 && (
            <ul className="m-0 p-0 list-none flex flex-col gap-2">
              {suivantes.map(e => (
                <li key={e.quoi} className="flex items-center gap-3 rounded-2xl bg-white/80 px-4 py-3">
                  <span className="shrink-0 w-12 text-center rounded-xl bg-[#E6F5F1] py-1 leading-tight" aria-hidden="true">
                    <span className="block text-base font-extrabold text-[#147A64]">{e.date.slice(8, 10)}</span>
                    <span className="block text-[11px] font-bold uppercase text-[#147A64]">{MOIS_COURTS[Number(e.date.slice(5, 7)) - 1]}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-[#1A2332]">{e.quoi} <span className="font-normal text-[#5A6B7A]">· avant le {formaterDate(e.date)}</span></span>
                    <span className="block text-xs text-[#5A6B7A]">{e.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Bandeau>
      )}

      <CarteSection id="plafond-titre" testid="plafond-hors-sap" icone={Gauge} ton={tonPlafond}
        titre={`Activité hors services à la personne ${annee}`}
        aide="Les séances hors SAP (structures, clients non éligibles) sont permises jusqu'à 30 % du chiffre d'affaires de l'année précédente."
        action={plafond.niveau !== 'inconnu' ? (
          <Pastille ton={plafond.niveau === 'ok' ? 'vert' : plafond.niveau === 'attention' ? 'orange' : 'rouge'}>
            {plafond.niveau === 'ok' ? 'Sous le plafond' : plafond.niveau === 'attention' ? 'Proche du plafond' : 'Plafond dépassé'}
          </Pastille>
        ) : undefined}>
        {plafond.niveau === 'inconnu' ? (
          <p className="m-0 text-sm text-[#1A2332]">
            {formaterEuro(total.caHorsSap)} hors SAP, soit {Math.round(plafond.partAnnee * 100)} % de votre chiffre d'affaires {annee}.
            Le plafond ne peut pas être calculé : {annee - 1} n'est pas dans Horizon.
          </p>
        ) : (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm text-[#1A2332]">
                <span className="font-heading text-2xl font-extrabold tabular-nums">{formaterEuro(total.caHorsSap)}</span>
                <span className="text-[#5A6B7A]"> sur {formaterEuro(plafond.plafond ?? 0)} autorisés</span>
              </span>
              <span className="text-sm font-bold" style={{ color: TONS[tonPlafond].texte }}>{pct} % utilisé</span>
            </div>
            <div className="mt-3 h-3 rounded-full bg-[#F2F6F8] overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Part du plafond utilisée">
              <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: TONS[tonPlafond].texte }} />
            </div>
            {plafond.niveau === 'depasse' && <p className="m-0 mt-2 text-[13px] text-[#B42318]">Plafond dépassé : parlez-en à votre expert-comptable.</p>}
          </div>
        )}
      </CarteSection>

      <TitreSection id="declarations-titre" detail="Heures et clients pour NOVA, chiffre d'affaires encaissé pour l'Urssaf"
        action={<ChoixAnnee annee={annee} annees={[anneeCourante, anneeCourante - 1]} onChange={setAnnee} />}>
        Chiffres à déclarer
      </TitreSection>
      <div className="flex items-start gap-2 rounded-2xl bg-[#EAF2FA] px-4 py-3 text-[13px] text-[#1A5F9E]">
        <Info size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
        <span>Cliquez sur un chiffre pour le copier, puis collez-le dans NOVA ou sur le site de l'Urssaf. Les heures sont arrondies à l'heure supérieure.
          Calculés depuis vos séances et vos règlements : vérifiez-les, et faites confirmer les règles par votre expert-comptable.</span>
      </div>
      {chargement ? (
        <div className="h-40 rounded-[20px] bg-white border border-[#E2EEEE] animate-pulse" aria-label="Chargement" />
      ) : (
        <div className="flex flex-col gap-3" aria-labelledby="declarations-titre">
          {trimestres.filter(t => t.mois.some(m => m.mois.slice(0, 7) <= moisCourant)).reverse().map(t => (
            <section key={t.numero} className="bg-white rounded-[20px] border border-[#E2EEEE] shadow-sm overflow-hidden" data-testid={`trimestre-${t.numero}`}
              aria-label={`${t.numero}${t.numero === 1 ? 'er' : 'e'} trimestre ${annee}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-[#E2EEEE]">
                <strong className="font-heading text-[15px] text-[#1A2332]">{t.numero}{t.numero === 1 ? 'er' : 'e'} trimestre {annee}</strong>
                <span className="flex flex-wrap gap-2">
                  <Pastille ton="neutre">{t.heures} h SAP</Pastille>
                  <Pastille ton="vert">Encaissé {formaterEuro(t.encaisse)}</Pastille>
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead><tr className="text-left text-[11px] uppercase tracking-wider text-[#5A6B7A] bg-[#F5F9FB]">
                    <th scope="col" className="px-5 py-2 font-bold">Mois</th>
                    <th scope="col" className="px-3 py-2 font-bold">Heures SAP <span className="normal-case tracking-normal font-semibold">· NOVA</span></th>
                    <th scope="col" className="px-3 py-2 font-bold">Clients SAP <span className="normal-case tracking-normal font-semibold">· NOVA</span></th>
                    <th scope="col" className="px-3 py-2 font-bold">Encaissé <span className="normal-case tracking-normal font-semibold">· Urssaf</span></th>
                    <th scope="col" className="px-3 py-2 font-bold">Facturé SAP</th>
                  </tr></thead>
                  <tbody>
                    {t.mois.filter(m => m.mois.slice(0, 7) <= moisCourant).map(m => (
                      <tr key={m.mois} className="border-t border-[#E2EEEE] hover:bg-[#FAFCFD]">
                        <th scope="row" className="px-5 py-1.5 text-left font-semibold text-[#1A2332] first-letter:uppercase">{libelleMois(m.mois)}</th>
                        <td className="px-3 py-1.5">{valeurCopiable(`${heuresArrondies(m.minutesSap)} h`, String(heuresArrondies(m.minutesSap)), 'les heures')}</td>
                        <td className="px-3 py-1.5">{valeurCopiable(String(m.clientsSap), String(m.clientsSap), 'le nombre de clients')}</td>
                        <td className="px-3 py-1.5">{valeurCopiable(formaterEuro(m.encaisse), String(Math.round(m.encaisse)), 'le chiffre d\'affaires encaissé')}</td>
                        <td className="px-3 py-1.5 tabular-nums text-[#5A6B7A]">{formaterEuro(m.caSap)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      <CarteSection id="attestations-titre" icone={FileCheck2} ton="bleu" titre={`Attestations fiscales ${anneeCourante}`}
        action={<Pastille ton="neutre">À partir de janvier</Pastille>}
        aide={`Chaque client SAP doit recevoir son attestation avant le 31 mars ${anneeCourante + 1} : elle lui donne droit au crédit d'impôt de 50 %. Horizon les préparera pour vous, une fois leurs mentions validées par votre expert-comptable.`} />
    </div>
  );
}
