import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CheckCircle2, ChevronDown, Copy, Eye, Mail, Pencil, Undo2 } from 'lucide-react';
import { Initiales } from './Elements';
import { Pastille, type TonPastille } from '../../components/ui/Carte';
import { formaterDate, formaterEuro } from '../../lib/facturesAValider';
import { lireMontant } from '../../lib/chiffreAffaires';
import {
  LIBELLES_ACTION, LIBELLES_ETAT, LIBELLES_MOYEN, LIBELLES_REGLEMENT, dureeTexte, envoiPossible, montantLigne,
  type Action, type Etat, type LigneReleve,
} from '../../lib/releveMois';

import type { PayeurLigne } from '../../lib/payeurDuMois';

// Une ligne de l'écran « Facturation » : un contrat, son mois. UN bouton principal, le geste suivant du
// parcours (valider, marquer facturé, envoyer, marquer réglé) ; le reste (copier pour un autre logiciel,
// corriger le montant, annuler) se déplie sous la ligne. Sur téléphone, la ligne passe sur plusieurs lignes.
// Brouillon Horizon (2026-12-05) : « Voir et modifier la facture » ouvre son aperçu (FenetreBrouillon) ;
// une pastille dit s'il a été modifié à la main, et s'il est à revoir (séances changées depuis).

const TON: Record<Etat, TonPastille> = {
  bloque: 'rouge', a_confirmer: 'orange', a_valider: 'neutre', a_facturer: 'neutre', facture: 'orange', regle: 'vert', supprime: 'neutre',
};

export function LigneContrat({ ligne, etat, nom, payeur, action, enCours, onAgir, onRegler, onApercu, onRestaurer, onEnvoyer, onCopier, onModifier, onAnnulerFacturation, onAnnulerReglement }: {
  ligne: LigneReleve;
  etat: Etat;
  nom: string;
  /** Qui reçoit la facture, quand ce n'est pas le bénéficiaire (31/12/2026). */
  payeur?: PayeurLigne;
  action: Action | null;
  enCours: boolean;
  onAgir: () => void;
  onRegler: () => void;
  /** Ouvre l'aperçu du brouillon Horizon du mois. */
  onApercu: () => void;
  /** Rétablit un brouillon supprimé (2026-12-05). */
  onRestaurer: () => void;
  /** Envoi par e-mail, en option (retour de Pierre du 2026-12-05). */
  onEnvoyer: () => void;
  onCopier: () => void;
  onModifier: (champs: { montant: number; reference: string | null }) => Promise<boolean>;
  onAnnulerFacturation: () => void;
  onAnnulerReglement: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [edition, setEdition] = useState<{ montant: string; reference: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const ext = ligne.externe;
  const brouillon = !ext && ligne.facture?.statut === 'brouillon' && !ligne.facture.ecartee;
  const lien = 'inline-flex items-center gap-1.5 min-h-9 px-2 rounded-lg text-[13px] font-semibold text-[#147A64] hover:bg-[#E6F5F1]';
  const idDetail = `detail-${ligne.contratId}`;

  async function enregistrer() {
    if (!edition) return;
    const montant = lireMontant(edition.montant);
    if (montant === null) { setErreur('Montant invalide'); return; }
    if (await onModifier({ montant, reference: edition.reference.trim() || null })) { setEdition(null); setErreur(null); }
  }

  const sousTitre = `${LIBELLES_REGLEMENT[ligne.reglement]}${ligne.sap ? ' · SAP' : ''} · ${ligne.forfait ? 'forfait' : `${ligne.nbSeances} séance${ligne.nbSeances > 1 ? 's' : ''}${ligne.minutes ? ` · ${dureeTexte(ligne.minutes)}` : ''}`}`;

  return (
    <li className="border-b border-[#E2EEEE] last:border-b-0 py-3" data-testid="ligne-mois">
      <div className="grid grid-cols-[auto_1fr_auto] sm:grid-cols-[auto_minmax(0,1fr)_96px_170px_190px_auto] items-center gap-x-3 sm:gap-x-4 gap-y-2">
        <Initiales nom={nom} />
        <button type="button" onClick={() => setOuvert(o => !o)} aria-expanded={ouvert} aria-controls={idDetail}
          className="min-w-0 text-left rounded-lg -mx-1 px-1 py-0.5 hover:bg-[#F5F9FB]">
          <span className="block text-sm font-bold text-[#1A2332] truncate">{nom}</span>
          {payeur && payeur.type !== 'beneficiaire' && (
            <span data-testid="payeur-ligne" className="block text-[13px] font-semibold text-[#147A64] truncate">Payé par {payeur.nom}{payeur.type === 'proche' ? ' (proche)' : ''}</span>
          )}
          <span className="block text-xs text-[#5A6B7A] truncate">{sousTitre}</span>
        </button>
        <div className="text-right text-sm font-extrabold tabular-nums text-[#1A2332]">{etat === 'bloque' || etat === 'supprime' ? '—' : formaterEuro(montantLigne(ligne))}</div>
        <div className="col-start-2 sm:col-start-auto flex flex-wrap gap-1">
          <Pastille ton={TON[etat]}>{LIBELLES_ETAT[etat]}</Pastille>
          {brouillon && ligne.facture?.modifiee && (
            <span data-testid="pastille-modifiee">
              <Pastille ton={ligne.facture.aRevoir ? 'orange' : 'neutre'}>{ligne.facture.aRevoir ? 'Modifiée · à revoir' : 'Modifiée à la main'}</Pastille>
            </span>
          )}
        </div>
        <div className="col-span-3 sm:col-span-1 sm:text-right">
          {action ? (
            <button type="button" onClick={onAgir} disabled={enCours} data-testid="action-principale"
              className="h-10 w-full sm:w-auto px-4 rounded-xl bg-[#147A64] text-white text-[13px] font-bold hover:bg-[#0F6E56] disabled:opacity-50 transition-colors">
              {LIBELLES_ACTION[action]}
            </button>
          ) : etat === 'bloque' ? (
            <Link to={`/participant/${ligne.participantId}?onglet=contrats`} className={lien}>Ajouter le tarif</Link>
          ) : etat === 'regle' ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#147A64]"><CheckCircle2 size={15} aria-hidden="true" />Terminé</span>
          ) : null}
        </div>
        <button type="button" onClick={() => setOuvert(o => !o)} aria-expanded={ouvert} aria-controls={idDetail} aria-label={`Détail de ${nom}`}
          className="hidden sm:grid h-9 w-9 place-items-center rounded-lg text-[#5A6B7A] hover:bg-[#F5F9FB]">
          <ChevronDown size={18} aria-hidden="true" className={`transition-transform ${ouvert ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {ouvert && (
        <div id={idDetail} className="mt-3 ml-0 sm:ml-[52px] rounded-2xl bg-[#F5F9FB] border border-[#E2EEEE] p-4 flex flex-col gap-2 text-[13px] text-dark">
          {ligne.facture?.numero && (
            <div>
              Facture Horizon n° <span className="font-mono">{ligne.facture.numero}</span>
              {ligne.facture.statut === 'validee' && <span className="text-[#5A6B7A]"> · non envoyée par Horizon</span>}
              {' · '}<Link to="/factures" className="text-[#147A64] font-semibold">PDF, avoir</Link>
            </div>
          )}
          {ext && <div>Facturé hors Horizon{ext.reference ? <> · n° <span className="font-mono">{ext.reference}</span></> : ''}{ext.regleLe ? ` · réglé le ${formaterDate(ext.regleLe)}${ext.moyen ? ` (${LIBELLES_MOYEN[ext.moyen]})` : ''}` : ''}</div>}
          {ligne.seancesAConfirmer > 0 && <div className="text-[#8A5300]">{ligne.seancesAConfirmer} séance{ligne.seancesAConfirmer > 1 ? 's' : ''} passée{ligne.seancesAConfirmer > 1 ? 's' : ''} encore à confirmer ce mois-ci.</div>}
          {etat === 'supprime' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[#3D4C5A]">Brouillon supprimé : Horizon ne le recrée pas pour ce mois. Les séances restent dans l'agenda.</span>
              <button type="button" onClick={onRestaurer} disabled={enCours} className={lien} data-testid="restaurer-facture">
                <Undo2 size={14} aria-hidden="true" />Rétablir la facture
              </button>
            </div>
          )}
          {brouillon && ligne.facture?.aRevoir && (
            <div className="text-[#8A5300]">Des séances ont changé depuis votre modification de la facture : relisez-la avant de la valider.</div>
          )}
          <div className="flex flex-wrap gap-1">
            {envoiPossible(ligne) && action !== 'envoyer' && (
              <button type="button" onClick={onEnvoyer} disabled={enCours} className={lien} data-testid="envoyer-facture">
                <Mail size={14} aria-hidden="true" />{ligne.facture?.statut === 'validee' ? 'Envoyer par e-mail (facultatif)' : 'Renvoyer par e-mail'}
              </button>
            )}
            {action === 'envoyer' && (
              <button type="button" onClick={onRegler} disabled={enCours} className={lien}><Banknote size={14} aria-hidden="true" />Marquer réglé</button>
            )}
            {brouillon && (
              <button type="button" onClick={onApercu} className={lien} data-testid="voir-facture"><Eye size={14} aria-hidden="true" />Voir et modifier la facture</button>
            )}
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
            <Link to={`/participant/${ligne.participantId}?onglet=contrats`} className={lien}>Contrat, tarif et payeur</Link>
            {payeur?.structureId && <Link to={`/structures/${payeur.structureId}`} className={lien}>Coordonnées de la structure</Link>}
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
