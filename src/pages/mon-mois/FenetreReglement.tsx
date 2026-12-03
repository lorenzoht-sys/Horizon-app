import { useEffect, useMemo, useRef, useState } from 'react';
import { formaterEuro } from '../../lib/facturesAValider';
import { lireMontant } from '../../lib/chiffreAffaires';
import { LIBELLES_MOYEN, montantLigne, rapprocher, type LigneReleve, type MoyenReglement } from '../../lib/releveMois';

// « Enregistrer un règlement » (Mon mois, lot 3). Deux façons d'arriver ici : avec des lignes cochées, ou
// avec le montant d'un virement reçu (Urssaf, structure) : Horizon cherche alors, parmi les lignes en attente
// du mois, la combinaison dont la somme est exactement ce montant, et la propose cochée.

export function FenetreReglement({ enAttente, preselection, moyenPropose, aujourdhui, nomDe, enCours, onValider, onFermer }: {
  enAttente: LigneReleve[];
  preselection: string[];
  moyenPropose: MoyenReglement;
  aujourdhui: string;
  nomDe: (participantId: string) => string;
  enCours: boolean;
  onValider: (contratIds: string[], date: string, moyen: MoyenReglement) => void;
  onFermer: () => void;
}) {
  const [coches, setCoches] = useState<Set<string>>(() => new Set(preselection));
  const [date, setDate] = useState(aujourdhui);
  const [moyen, setMoyen] = useState<MoyenReglement>(moyenPropose);
  const [virement, setVirement] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titre.current?.focus(); }, []);

  const total = useMemo(() => enAttente.filter(l => coches.has(l.contratId)).reduce((s, l) => s + montantLigne(l), 0), [enAttente, coches]);

  function chercher() {
    const montant = lireMontant(virement);
    if (montant === null) { setMessage('Indiquez le montant reçu, par exemple 650 ou 650,50.'); return; }
    const ids = rapprocher(montant, enAttente.map(l => ({ id: l.contratId, montant: montantLigne(l) })));
    if (!ids) { setMessage(`Aucune combinaison de lignes en attente ne fait exactement ${formaterEuro(montant)}. Cochez-les à la main.`); return; }
    setCoches(new Set(ids));
    setMessage(`${ids.length} ligne${ids.length > 1 ? 's' : ''} font exactement ${formaterEuro(montant)} : vérifiez puis enregistrez.`);
  }

  const basculer = (id: string) => setCoches(c => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const champ = 'h-11 border rounded-xl px-3 text-sm bg-white focus:outline-none focus:border-primary';

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/40" onClick={onFermer}>
      <div role="dialog" aria-modal="true" aria-labelledby="fenetre-reglement-titre" data-testid="fenetre-reglement"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-[20px] shadow-2xl p-5 flex flex-col gap-4"
        onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') onFermer(); }}>
        <h2 id="fenetre-reglement-titre" ref={titre} tabIndex={-1} className="m-0 text-base font-extrabold text-dark outline-none">Enregistrer un règlement</h2>

        <div className="rounded-xl bg-[#F5F9FB] p-3 flex flex-col gap-2">
          <label htmlFor="virement-recu" className="text-sm font-semibold text-dark">Vous avez reçu un virement groupé ?</label>
          <div className="flex gap-2">
            <input id="virement-recu" inputMode="decimal" placeholder="Montant reçu, ex. 650" value={virement}
              onChange={e => setVirement(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') chercher(); }}
              className={`${champ} flex-1 border-[#7C8DA0]`} data-testid="virement-recu" />
            <button type="button" onClick={chercher} data-testid="trouver-lignes"
              className="h-11 px-4 rounded-xl border border-[#7C8DA0] bg-white text-sm font-semibold text-dark hover:bg-gray-50">Trouver les lignes</button>
          </div>
          {message && <p role="status" className="m-0 text-xs text-[#5A6B7A]">{message}</p>}
        </div>

        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
          <legend className="text-xs font-semibold text-[#5A6B7A] mb-1">Lignes réglées ({coches.size})</legend>
          {enAttente.length === 0 && <p className="m-0 text-sm text-[#5A6B7A]">Aucune ligne en attente ce mois-ci.</p>}
          {enAttente.map(l => (
            <label key={l.contratId} className="flex items-center gap-3 min-h-11 px-2 rounded-lg hover:bg-gray-50 cursor-pointer text-sm">
              <input type="checkbox" checked={coches.has(l.contratId)} onChange={() => basculer(l.contratId)} className="h-5 w-5 accent-[#147A64]" />
              <span className="flex-1 text-dark">{nomDe(l.participantId)}</span>
              <span className="font-semibold tabular-nums">{formaterEuro(montantLigne(l))}</span>
            </label>
          ))}
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A]">Reçu le
            <input type="date" value={date} max={aujourdhui} onChange={e => setDate(e.target.value)} className={`${champ} border-[#7C8DA0] text-dark`} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A]">Moyen
            <select value={moyen} onChange={e => setMoyen(e.target.value as MoyenReglement)} className={`${champ} border-[#7C8DA0] text-dark`}>
              {(Object.keys(LIBELLES_MOYEN) as MoyenReglement[]).map(m => <option key={m} value={m}>{LIBELLES_MOYEN[m]}</option>)}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-[#5A6B7A]">Total : <strong className="text-dark tabular-nums">{formaterEuro(total)}</strong></span>
          <div className="flex gap-2">
            <button type="button" onClick={onFermer} disabled={enCours} className="h-11 px-4 rounded-xl border border-[#7C8DA0] bg-white text-sm font-semibold text-dark">Annuler</button>
            <button type="button" data-testid="valider-reglement" disabled={enCours || coches.size === 0 || !date}
              onClick={() => onValider([...coches], date, moyen)}
              className="h-11 px-4 rounded-xl bg-[#147A64] text-white text-sm font-semibold hover:bg-[#0F6E56] disabled:opacity-50">
              {enCours ? 'Enregistrement…' : 'Marquer réglé'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
