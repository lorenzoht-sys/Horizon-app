import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Copy, Pencil, Undo2 } from 'lucide-react';
import { Pastille, type TonPastille } from '../../components/ui/Carte';
import { formaterDate, formaterEuro } from '../../lib/facturesAValider';
import { lireMontant } from '../../lib/chiffreAffaires';
import {
  LIBELLES_ACTION, LIBELLES_ETAT, LIBELLES_MOYEN, LIBELLES_REGLEMENT, dureeTexte, montantLigne,
  type Action, type Etat, type LigneReleve,
} from '../../lib/releveMois';

// Une ligne de l'écran « Facturation » : un contrat, son mois. UN bouton principal, le geste suivant du
// parcours (valider, marquer facturé, envoyer, marquer réglé) ; le reste (copier pour un autre logiciel,
// corriger le montant, annuler) se déplie sous la ligne. Sur téléphone, la ligne passe sur plusieurs lignes.

const TON: Record<Etat, TonPastille> = {
  bloque: 'rouge', a_confirmer: 'orange', a_valider: 'neutre', a_facturer: 'neutre', facture: 'orange', regle: 'vert',
};

export function LigneContrat({ ligne, etat, nom, action, enCours, onAgir, onCopier, onModifier, onAnnulerFacturation, onAnnulerReglement }: {
  ligne: LigneReleve;
  etat: Etat;
  nom: string;
  action: Action | null;
  enCours: boolean;
  onAgir: () => void;
  onCopier: () => void;
  onModifier: (champs: { montant: number; reference: string | null }) => Promise<boolean>;
  onAnnulerFacturation: () => void;
  onAnnulerReglement: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [edition, setEdition] = useState<{ montant: string; reference: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const ext = ligne.externe;
  const lien = 'inline-flex items-center gap-1.5 min-h-9 px-2 rounded-lg text-[13px] font-semibold text-[#147A64] hover:bg-[#E6F5F1]';
  const idDetail = `detail-${ligne.contratId}`;

  async function enregistrer() {
    if (!edition) return;
    const montant = lireMontant(edition.montant);
    if (montant === null) { setErreur('Montant invalide'); return; }
    if (await onModifier({ montant, reference: edition.reference.trim() || null })) { setEdition(null); setErreur(null); }
  }

  return (
    <li className="border-b border-[#E2EEEE] last:border-b-0 py-3" data-testid="ligne-mois">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={() => setOuvert(o => !o)} aria-expanded={ouvert} aria-controls={idDetail}
          aria-label={`Détail de ${nom}`} className="h-9 w-9 grid place-items-center rounded-lg bg-[#F5F9FB] text-[#5A6B7A] hover:bg-[#E2EEEE]">
          {ouvert ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>
        <div className="min-w-[160px] flex-1">
          <div className="text-sm font-bold text-dark">{nom}</div>
          <div className="text-xs text-[#5A6B7A]">
            {LIBELLES_REGLEMENT[ligne.reglement]}{ligne.sap ? ' · SAP' : ''} · {ligne.forfait ? 'forfait' : `${ligne.nbSeances} séance${ligne.nbSeances > 1 ? 's' : ''}${ligne.minutes ? ` · ${dureeTexte(ligne.minutes)}` : ''}`}
          </div>
        </div>
        <div className="w-24 text-right text-sm font-extrabold tabular-nums text-dark">{etat === 'bloque' ? '—' : formaterEuro(montantLigne(ligne))}</div>
        <div className="w-40"><Pastille ton={TON[etat]}>{LIBELLES_ETAT[etat]}</Pastille></div>
        <div className="w-full sm:w-48 sm:text-right">
          {action ? (
            <button type="button" onClick={onAgir} disabled={enCours} data-testid="action-principale"
              className="h-11 w-full sm:w-auto px-4 rounded-xl bg-[#147A64] text-white text-[13px] font-bold hover:bg-[#0F6E56] disabled:opacity-50">
              {LIBELLES_ACTION[action]}
            </button>
          ) : etat === 'bloque' ? (
            <Link to={`/participant/${ligne.participantId}?onglet=contrats`} className={lien}>Ajouter le tarif</Link>
          ) : null}
        </div>
      </div>

      {ouvert && (
        <div id={idDetail} className="mt-3 ml-0 sm:ml-[52px] rounded-xl bg-[#F5F9FB] p-3 flex flex-col gap-2 text-[13px] text-dark">
          {ligne.facture?.numero && <div>Facture Horizon n° <span className="font-mono">{ligne.facture.numero}</span> · <Link to="/factures" className="text-[#147A64] font-semibold">PDF, envoi, avoir</Link></div>}
          {ext && <div>Facturé hors Horizon{ext.reference ? <> · n° <span className="font-mono">{ext.reference}</span></> : ''}{ext.regleLe ? ` · réglé le ${formaterDate(ext.regleLe)}${ext.moyen ? ` (${LIBELLES_MOYEN[ext.moyen]})` : ''}` : ''}</div>}
          {ligne.seancesAConfirmer > 0 && <div className="text-[#8A5300]">{ligne.seancesAConfirmer} séance{ligne.seancesAConfirmer > 1 ? 's' : ''} passée{ligne.seancesAConfirmer > 1 ? 's' : ''} encore à confirmer ce mois-ci.</div>}
          <div className="flex flex-wrap gap-1">
            {ligne.reglement !== 'facture' && ligne.nbSeances > 0 && (
              <button type="button" onClick={onCopier} className={lien} data-testid="copier-facture"><Copy size={14} aria-hidden="true" />Copier les lignes pour mon logiciel</button>
            )}
            {ext && !ext.regleLe && !edition && (
              <>
                <button type="button" onClick={() => setEdition({ montant: String(ext.montant).replace('.', ','), reference: ext.reference ?? '' })} className={lien}>
                  <Pencil size={14} aria-hidden="true" />Corriger le montant, le n°
                </button>
                <button type="button" onClick={onAnnulerFacturation} className={lien}><Undo2 size={14} aria-hidden="true" />Annuler « facturé »</button>
              </>
            )}
            {ext?.regleLe && <button type="button" onClick={onAnnulerReglement} className={lien}><Undo2 size={14} aria-hidden="true" />Annuler le règlement</button>}
            <Link to={`/participant/${ligne.participantId}?onglet=contrats`} className={lien}>Contrat et tarifs</Link>
          </div>
          {edition && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col text-xs font-semibold text-[#5A6B7A]">Montant facturé
                <input inputMode="decimal" value={edition.montant} onChange={e => setEdition({ ...edition, montant: e.target.value })}
                  className="h-10 w-32 border border-[#7C8DA0] rounded-xl px-3 text-sm text-dark bg-white" />
              </label>
              <label className="flex flex-col text-xs font-semibold text-[#5A6B7A]">N° dans votre logiciel (facultatif)
                <input value={edition.reference} maxLength={60} onChange={e => setEdition({ ...edition, reference: e.target.value })}
                  className="h-10 w-48 border border-[#7C8DA0] rounded-xl px-3 text-sm text-dark bg-white" />
              </label>
              <button type="button" onClick={() => void enregistrer()} className="h-10 px-4 rounded-xl bg-[#147A64] text-white text-sm font-semibold">Enregistrer</button>
              <button type="button" onClick={() => { setEdition(null); setErreur(null); }} className="h-10 px-3 rounded-xl text-sm font-semibold text-dark">Annuler</button>
              {erreur && <span role="alert" className="text-xs text-[#B42318]">{erreur}</span>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
