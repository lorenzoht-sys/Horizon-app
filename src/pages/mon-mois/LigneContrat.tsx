import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Pencil, Undo2 } from 'lucide-react';
import { Pastille, type TonPastille } from '../../components/ui/Carte';
import { formaterEuro } from '../../lib/facturesAValider';
import { lireMontant } from '../../lib/chiffreAffaires';
import { LIBELLES_ETAT, LIBELLES_REGLEMENT, dureeTexte, montantLigne, type Etat, type LigneReleve } from '../../lib/releveMois';

// Une ligne de « Mon mois » : un contrat, son mois. Sur téléphone elle passe sur plusieurs lignes (flex-wrap),
// sans tableau à faire défiler. Les gestes à une seule ligne sont ici ; les gestes groupés sont dans la barre
// de sélection de la page.

const TON: Record<Etat, TonPastille> = {
  bloque: 'rouge', a_confirmer: 'orange', a_valider: 'neutre', a_facturer: 'neutre', facture: 'orange', regle: 'vert',
};

const selectionnable = (e: Etat) => e === 'a_facturer' || e === 'facture';

export function LigneContrat({ ligne, etat, nom, coche, onCocher, onCopier, onModifier, onAnnulerFacturation, onAnnulerReglement }: {
  ligne: LigneReleve;
  etat: Etat;
  nom: string;
  coche: boolean;
  onCocher: () => void;
  onCopier: () => void;
  onModifier: (champs: { montant: number; reference: string | null }) => Promise<boolean>;
  onAnnulerFacturation: () => void;
  onAnnulerReglement: () => void;
}) {
  const [edition, setEdition] = useState<{ montant: string; reference: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const ext = ligne.externe;
  const bouton = 'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[13px] font-semibold text-[#147A64] hover:bg-[#E6F5F1]';

  async function enregistrer() {
    if (!edition) return;
    const montant = lireMontant(edition.montant);
    if (montant === null) { setErreur('Montant invalide'); return; }
    const ok = await onModifier({ montant, reference: edition.reference.trim() || null });
    if (ok) { setEdition(null); setErreur(null); }
  }

  return (
    <li className="border-t border-[#E2EEEE] py-3 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="ligne-mois">
      <input type="checkbox" checked={coche} onChange={onCocher} disabled={!selectionnable(etat)}
        aria-label={`Sélectionner ${nom}`} className="h-5 w-5 accent-[#147A64] disabled:opacity-30" />
      <div className="min-w-[160px] flex-1">
        <div className="text-sm font-semibold text-dark">{nom}</div>
        <div className="text-xs text-[#5A6B7A]">
          {LIBELLES_REGLEMENT[ligne.reglement]}{ligne.sap ? ' · SAP' : ''} · {ligne.forfait ? 'forfait' : `${ligne.nbSeances} séance${ligne.nbSeances > 1 ? 's' : ''}${ligne.minutes ? ` · ${dureeTexte(ligne.minutes)}` : ''}`}
        </div>
      </div>
      <div className="w-28 text-right text-sm font-bold tabular-nums text-dark">{etat === 'bloque' ? '—' : formaterEuro(montantLigne(ligne))}</div>
      <div className="w-44"><Pastille ton={TON[etat]}>{LIBELLES_ETAT[etat]}</Pastille>
        {ext?.reference && <div className="text-xs text-[#5A6B7A] mt-1 font-mono">{ext.reference}</div>}
        {ligne.facture?.numero && <div className="text-xs text-[#5A6B7A] mt-1 font-mono">Horizon n° {ligne.facture.numero}</div>}
      </div>
      <div className="flex flex-wrap gap-1 ml-auto">
        {etat === 'bloque' && <Link to={`/participant/${ligne.participantId}?onglet=contrats`} className={bouton}>Ajouter le tarif</Link>}
        {etat === 'a_confirmer' && <Link to="/factures/seances" className={bouton}>Confirmer les séances</Link>}
        {etat === 'a_valider' && <Link to="/factures/a-valider" className={bouton}>Valider dans Horizon</Link>}
        {(etat === 'a_facturer' || (ext && !ext.regleLe)) && ligne.nbSeances > 0 && (
          <button type="button" onClick={onCopier} className={bouton} data-testid="copier-facture"><Copy size={14} aria-hidden="true" />Copier pour mon logiciel</button>
        )}
        {ext && !ext.regleLe && !edition && (
          <>
            <button type="button" onClick={() => setEdition({ montant: String(ext.montant).replace('.', ','), reference: ext.reference ?? '' })} className={bouton}>
              <Pencil size={14} aria-hidden="true" />Montant, n°
            </button>
            <button type="button" onClick={onAnnulerFacturation} className={bouton}><Undo2 size={14} aria-hidden="true" />Annuler</button>
          </>
        )}
        {ext?.regleLe && <button type="button" onClick={onAnnulerReglement} className={bouton}><Undo2 size={14} aria-hidden="true" />Annuler le règlement</button>}
      </div>
      {edition && (
        <div className="basis-full flex flex-wrap items-end gap-2 pl-9">
          <label className="flex flex-col text-xs font-semibold text-[#5A6B7A]">Montant facturé
            <input inputMode="decimal" value={edition.montant} onChange={e => setEdition({ ...edition, montant: e.target.value })}
              className="h-10 w-32 border border-[#7C8DA0] rounded-xl px-3 text-sm text-dark" />
          </label>
          <label className="flex flex-col text-xs font-semibold text-[#5A6B7A]">N° dans votre logiciel (facultatif)
            <input value={edition.reference} maxLength={60} onChange={e => setEdition({ ...edition, reference: e.target.value })}
              className="h-10 w-48 border border-[#7C8DA0] rounded-xl px-3 text-sm text-dark" />
          </label>
          <button type="button" onClick={() => void enregistrer()} className="h-10 px-4 rounded-xl bg-[#147A64] text-white text-sm font-semibold">Enregistrer</button>
          <button type="button" onClick={() => { setEdition(null); setErreur(null); }} className="h-10 px-3 rounded-xl text-sm font-semibold text-dark">Annuler</button>
          {erreur && <span role="alert" className="text-xs text-[#B42318]">{erreur}</span>}
        </div>
      )}
    </li>
  );
}
