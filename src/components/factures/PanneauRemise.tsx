import { useState } from 'react';
import { BadgePercent, X } from 'lucide-react';
import type { LigneEdition } from '../../lib/brouillonModifiable';
import { formaterEuro } from '../../lib/facturesAValider';
import { MOTIFS_REMISE, appliquerRemise, erreurRemise, type TypeRemise } from '../../lib/remiseFacture';

// « Appliquer une remise » (proposition de Pierre du 2026-12-05, premier temps, sans migration) : ouvert dans
// la modification d'un brouillon. La remise transforme les lignes en cours de saisie (prix baissé, remise et
// motif écrits dans le libellé, voir src/lib/remiseFacture.ts) ; rien n'est enregistré avant « Enregistrer ».

const TYPES: { valeur: TypeRemise; titre: string }[] = [
  { valeur: 'pourcentage', titre: 'Pourcentage' },
  { valeur: 'montant', titre: 'Montant fixe' },
  { valeur: 'offertes', titre: 'Séances offertes' },
  { valeur: 'prestation', titre: 'Sur une prestation' },
];
const AUTRE = 'Autre';

export function PanneauRemise({ lignes, regroupee, onAppliquer, onFermer }: {
  lignes: LigneEdition[];
  /** Le PDF de ce contrat regroupe les séances : la remise n'y serait pas détaillée. */
  regroupee: boolean;
  onAppliquer: (lignes: LigneEdition[], remise: number) => void;
  onFermer: () => void;
}) {
  const [type, setType] = useState<TypeRemise>('pourcentage');
  const [valeur, setValeur] = useState('10');
  const [enMontant, setEnMontant] = useState(false);
  const [cles, setCles] = useState<string[]>([]);
  const [motif, setMotif] = useState<string>(MOTIFS_REMISE[0]);
  const [motifLibre, setMotifLibre] = useState('');

  const seances = lignes.filter(l => l.seanceId);
  const demande = { type, valeur, enMontant, cles, motif: motif === AUTRE ? motifLibre : motif };
  const erreur = erreurRemise(lignes, demande);
  const apercu = erreur ? null : appliquerRemise(lignes, demande);

  const choisirType = (t: TypeRemise) => {
    setType(t);
    setCles([]);
    setValeur(t === 'pourcentage' ? '10' : t === 'montant' ? '20' : t === 'prestation' ? '10' : '');
    setEnMontant(false);
  };
  const puce = (actif: boolean) => `h-9 px-3 rounded-lg text-[13px] font-semibold border ${actif
    ? 'bg-[#147A64] border-[#147A64] text-white' : 'bg-white border-[#D5E4E6] text-dark hover:bg-[#F5F9FB]'}`;
  const champ = 'h-10 border border-[#7C8DA0] rounded-xl px-3 text-sm text-dark bg-white focus:outline-none focus:border-primary';

  return (
    <section aria-label="Appliquer une remise" data-testid="panneau-remise" className="rounded-2xl border border-[#BFE8DD] bg-[#F3FBF8] p-3 sm:p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-sm font-extrabold text-dark inline-flex items-center gap-2">
          <BadgePercent size={16} className="text-[#147A64]" aria-hidden="true" />Appliquer une remise
        </h3>
        <button type="button" onClick={onFermer} aria-label="Fermer la remise" className="h-8 w-8 grid place-items-center rounded-lg text-[#5A6B7A] hover:bg-white">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div role="radiogroup" aria-label="Type de remise" className="flex flex-wrap gap-1.5">
        {TYPES.map(t => (
          <button key={t.valeur} type="button" role="radio" aria-checked={type === t.valeur} onClick={() => choisirType(t.valeur)}
            className={puce(type === t.valeur)} data-testid={`remise-${t.valeur}`}>{t.titre}</button>
        ))}
      </div>

      {type === 'pourcentage' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {['5', '10', '15', '20'].map(p => (
            <button key={p} type="button" onClick={() => setValeur(p)} className={puce(valeur === p)}>{p} %</button>
          ))}
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A6B7A]">Autre
            <input inputMode="decimal" value={valeur} onChange={e => setValeur(e.target.value)} className={`${champ} w-20`} aria-label="Pourcentage" data-testid="remise-valeur" /> %
          </label>
        </div>
      )}
      {type === 'montant' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {['20', '50'].map(m => (
            <button key={m} type="button" onClick={() => setValeur(m)} className={puce(valeur === m)}>{m} €</button>
          ))}
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A6B7A]">Autre
            <input inputMode="decimal" value={valeur} onChange={e => setValeur(e.target.value)} className={`${champ} w-24`} aria-label="Montant" data-testid="remise-valeur" /> €
          </label>
        </div>
      )}
      {type === 'offertes' && (
        seances.length === 0 ? (
          <p className="m-0 text-[13px] text-[#5A6B7A]">Aucune ligne de séance sur cette facture.</p>
        ) : (
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
            <legend className="text-xs font-semibold text-[#5A6B7A] mb-1">Séances offertes (elles restent réalisées dans l'agenda)</legend>
            {seances.map(l => (
              <label key={l.cle} className="flex items-start gap-2 text-[13px] text-dark">
                <input type="checkbox" className="mt-0.5 accent-[#147A64]" checked={cles.includes(l.cle)}
                  onChange={e => setCles(c => (e.target.checked ? [...c, l.cle] : c.filter(x => x !== l.cle)))} />
                {l.libelle}
              </label>
            ))}
          </fieldset>
        )
      )}
      {type === 'prestation' && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A]">Prestation
            <select value={cles[0] ?? ''} onChange={e => setCles(e.target.value ? [e.target.value] : [])} className={champ} data-testid="remise-prestation">
              <option value="">Choisir une ligne…</option>
              {lignes.map(l => <option key={l.cle} value={l.cle}>{l.libelle || 'Ligne sans libellé'}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setEnMontant(false)} className={puce(!enMontant)}>En %</button>
            <button type="button" onClick={() => setEnMontant(true)} className={puce(enMontant)}>En €</button>
            <input inputMode="decimal" value={valeur} onChange={e => setValeur(e.target.value)} className={`${champ} w-24`}
              aria-label={enMontant ? 'Montant' : 'Pourcentage'} />
            <span className="text-[13px] text-[#5A6B7A]">{enMontant ? '€' : '%'}</span>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A] sm:w-56">Motif
          <select value={motif} onChange={e => setMotif(e.target.value)} className={champ} data-testid="remise-motif">
            {[...MOTIFS_REMISE, AUTRE].map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        {motif === AUTRE && (
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A] flex-1">Motif personnalisé
            <input value={motifLibre} maxLength={60} onChange={e => setMotifLibre(e.target.value)} className={champ} />
          </label>
        )}
      </div>

      {regroupee && (
        <p className="m-0 text-xs text-[#8A5300]">
          Le PDF de ce contrat regroupe les séances sur une ligne : la remise n'y sera pas détaillée, seul le montant final
          apparaîtra. Choisissez « Détail des séances » dans l'aperçu pour l'afficher.
        </p>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <span className="text-[13px] text-dark" role="status">
          {erreur ? <span className="text-[#5A6B7A]">{erreur}</span>
            : apercu ? <>Remise : <strong>−{formaterEuro(apercu.remise)}</strong></> : null}
        </span>
        <button type="button" disabled={!apercu} onClick={() => apercu && onAppliquer(apercu.lignes, apercu.remise)} data-testid="remise-appliquer"
          className="h-10 px-4 rounded-xl bg-[#147A64] text-white text-sm font-bold hover:bg-[#0F6E56] disabled:opacity-50">
          Appliquer la remise
        </button>
      </div>
    </section>
  );
}
