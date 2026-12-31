import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { lirePayeurContrat, majPayeurContrat } from '../../lib/acces/contrats';
import {
  MODES_PAIEMENT, avecModePaiement, lirePayeur, messagePayeurLisible, modePaiement, payeurVersMiseAJour, resumePayeur, validerPayeur,
  type ErreursPayeur, type FormulairePayeur, type ModePaiement,
} from '../../lib/payeurContrat';
import { useStructuresPayeuses } from '../../hooks/useStructuresPayeuses';
import { adresseStructureComplete, destinataireStructure } from '../../lib/facturationStructure';
import { sansFacture } from '../../lib/reglementContrat';
import FormulaireFacturationStructure from '../structures/FormulaireFacturationStructure';

/**
 * Règlement d'un contrat (2026-12-01, migration 20261201130000) : facture (par défaut), payé par une
 * structure sur relevé, ou CESU déclaratif ; pour une facture, le payeur (bénéficiaire, proche, ou structure depuis
 * le 2026-12-23).
 *
 * Une seule question depuis le 31/12/2026, « Qui paie ? ». Pierre avait rempli la fiche d'une structure sans voir
 * qu'il restait à la choisir ici : un bénéficiaire rattaché à une structure se voit maintenant proposer ce choix.
 * La même section s'ouvre dans l'aperçu d'une facture (`enEdition`, `onFin`).
 *
 * Lecture et écriture ciblées sous la RLS du praticien, jamais par contratToDb (qui réécrirait tout le
 * contrat). Payeur et mentions sont figés dans chaque facture à sa validation : un changement vaut pour les
 * prochaines. Un règlement sans facture retire tout de suite le brouillon du mois (trigger en base).
 */
export default function SectionPayeurContrat({ contratId, structureRattachee, enEdition = false, onFin }: {
  contratId: string;
  /** Structure du bénéficiaire : proposée en premier quand le praticien choisit « Une structure », jamais imposée. */
  structureRattachee?: string;
  /** Ouvre directement le choix. */
  enEdition?: boolean;
  /** Choix enregistré (vrai) ou abandonné (faux). */
  onFin?: (enregistre: boolean) => void;
}) {
  const [enBase, setEnBase] = useState<FormulairePayeur | null>(null);
  const [f, setF] = useState<FormulairePayeur | null>(null);
  const [erreurs, setErreurs] = useState<ErreursPayeur>({});
  const [enCours, setEnCours] = useState(false);
  const { structures, enregistrer: enregistrerFiche } = useStructuresPayeuses(f !== null || enBase?.type === 'structure' || Boolean(structureRattachee));

  const charger = useCallback(async () => {
    const { data, error } = await lirePayeurContrat(contratId);
    if (error) { console.error('[SectionPayeurContrat] lecture :', error); return; }
    const lu = lirePayeur(data as Record<string, unknown> | null);
    setEnBase(lu);
    return lu;
  }, [contratId]);

  useEffect(() => { void charger().then(lu => { if (enEdition && lu) setF(lu); }); }, [charger, enEdition]);

  if (!enBase) return null;

  function maj<K extends keyof FormulairePayeur>(champ: K, valeur: FormulairePayeur[K]) {
    setF(prev => (prev ? { ...prev, [champ]: valeur } : prev));
    setErreurs(e => ({ ...e, [champ]: undefined }));
  }

  function choisir(mode: ModePaiement) {
    setF(prev => (prev ? avecModePaiement(prev, mode) : prev));
    setErreurs({});
    if (mode !== 'structure' || f?.structureId) return;
    const proposee = structures?.find(s => s.id === structureRattachee) ?? (structures?.length === 1 ? structures[0] : undefined);
    if (proposee) maj('structureId', proposee.id);
  }

  const structureDe = (p: FormulairePayeur) => (p.type === 'structure' ? structures?.find(s => s.id === p.structureId) : undefined);
  const choisie = f ? structureDe(f) : undefined;
  const ficheACompleter = choisie !== undefined && !adresseStructureComplete(choisie);

  const annuler = () => { setF(null); setErreurs({}); onFin?.(false); };

  async function enregistrer() {
    if (!f) return;
    const e = validerPayeur(f);
    if (Object.keys(e).length > 0) { setErreurs(e); return; }
    setEnCours(true);
    const { data, error } = await majPayeurContrat(contratId, payeurVersMiseAJour(f));
    setEnCours(false);
    if (error) { toast.error(messagePayeurLisible(error.message)); return; }
    if (!data || data.length === 0) { toast.error('Contrat introuvable ou non modifiable'); return; }
    setF(null);
    await charger();
    toast.success(sansFacture(f.reglement)
      ? 'Enregistré : plus de facture Horizon pour ce contrat'
      : `Enregistré : les factures seront adressées à ${f.type === 'beneficiaire' ? 'ce bénéficiaire' : f.type === 'proche' ? f.nom.trim() : 'la structure'}`);
    onFin?.(true);
  }

  const champ = (erreur?: string) =>
    `w-full border rounded-lg px-2 py-1.5 text-sm mt-0.5 focus:outline-none ${erreur ? 'border-red bg-red-light' : 'border-gray-200 focus:border-primary'}`;
  const structureEnBase = structureDe(enBase);
  const mode = MODES_PAIEMENT.find(m => m.valeur === modePaiement(enBase));
  const rattachee = structures?.find(s => s.id === structureRattachee);
  // Une question, pas une déduction : le rattachement ne dit pas qui paie.
  const aProposer = enBase.type === 'beneficiaire' && enBase.reglement === 'facture' ? rattachee : undefined;

  return (
    <div className="border border-gray-200 rounded-xl p-3 mb-3 bg-white" data-testid="section-payeur">
      <div className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Qui paie ?</div>
      {!f ? (
        <>
          <div className="text-sm font-semibold text-dark" data-testid="payeur-resume">
            {sansFacture(enBase.reglement) ? mode?.titre : resumePayeur(enBase, structureEnBase && destinataireStructure(structureEnBase).nom)}
          </div>
          <div className="text-xs text-gray-500 mt-0.5">{mode?.detail}</div>
          {!sansFacture(enBase.reglement) && (
            <>
              {enBase.type === 'proche' && <div className="text-xs text-gray-400 whitespace-pre-line mt-0.5">{enBase.adresse}</div>}
              {structureEnBase && !adresseStructureComplete(structureEnBase) && (
                <div className="text-xs text-red mt-0.5">Adresse de facturation à compléter dans <Link to={`/structures/${structureEnBase.id}`} className="underline">sa fiche</Link>.</div>
              )}
            </>
          )}
          {aProposer && (
            <div className="mt-2 rounded-lg bg-primary/5 border border-primary/20 px-3 py-2 text-sm text-dark" data-testid="proposer-structure">
              Rattaché à <strong>{aProposer.nom}</strong>. C’est elle qui paie ?{' '}
              <button type="button" onClick={() => setF({ ...enBase, type: 'structure', structureId: aProposer.id })} className="font-semibold text-[#147A64] underline min-h-9">Oui, lui adresser les factures</button>
            </div>
          )}
          <button
            type="button" data-testid="modifier-payeur" onClick={() => setF(enBase)}
            className="mt-2 text-xs border border-primary text-primary px-3 py-1.5 rounded-lg hover:bg-primary/5 transition-colors font-medium"
          >
            Changer qui paie
          </button>
        </>
      ) : (
        <div className="space-y-3">
          <fieldset>
            <legend className="sr-only">Qui paie ce contrat ?</legend>
            <div className="grid gap-1.5 sm:grid-cols-2 text-sm">
              {MODES_PAIEMENT.map(m => {
                const actif = modePaiement(f) === m.valeur;
                return (
                  <label key={m.valeur} className={`flex items-start gap-2 cursor-pointer rounded-lg border px-3 py-2 ${actif ? 'border-primary bg-primary/5' : 'border-gray-200 hover:bg-gray-50'}`}>
                    <input type="radio" name={`payeur-${contratId}`} checked={actif} onChange={() => choisir(m.valeur)} className="accent-primary mt-1" data-testid={`payeur-${m.valeur}`} />
                    <span className="font-medium text-dark">{m.titre}<span className="block text-xs font-normal text-gray-500">{m.detail}</span></span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {!sansFacture(f.reglement) && (
            <>
              {f.type === 'structure' && structures?.length === 0 && (
                <p className="text-sm text-gray-500">Aucune structure enregistrée. <Link to="/structures" className="text-primary underline">Créez-la d'abord</Link>.</p>
              )}
              {f.type === 'structure' && structures && structures.length > 0 && (
                <label className="block">
                  <span className="text-xs text-gray-500">Structure qui paie</span>
                  <select value={f.structureId} onChange={e => maj('structureId', e.target.value)} className={champ(erreurs.structureId)} data-testid="payeur-structure-choix">
                    <option value="">— Choisir —</option>
                    {structures.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
                  </select>
                  {erreurs.structureId && <span role="alert" className="text-xs text-red">{erreurs.structureId}</span>}
                </label>
              )}
              {choisie && !ficheACompleter && (
                <p className="text-xs text-gray-500" data-testid="payeur-structure-resume">
                  {[destinataireStructure(choisie).nom, ...destinataireStructure(choisie).adresse].join(', ')}. Facture envoyée à {destinataireStructure(choisie).email}.
                </p>
              )}
              {choisie && ficheACompleter && (
                <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                  <p className="text-xs text-gray-600 mb-2">À remplir une seule fois pour cette structure.</p>
                  <FormulaireFacturationStructure key={choisie.id} structure={choisie} onEnregistrer={async v => {
                    // Un seul geste : la fiche, puis le payeur du contrat.
                    const ok = await enregistrerFiche(choisie.id, v);
                    if (ok) await enregistrer();
                    return ok;
                  }} onAnnuler={annuler} />
                </div>
              )}
              {f.type === 'proche' && (
                <>
                  <label className="block">
                    <span className="text-xs text-gray-500">Nom et prénom du proche</span>
                    <input value={f.nom} onChange={e => maj('nom', e.target.value)} className={champ(erreurs.nom)} data-testid="payeur-nom" />
                    {erreurs.nom && <span role="alert" className="text-xs text-red">{erreurs.nom}</span>}
                  </label>
                  <label className="block">
                    <span className="text-xs text-gray-500">Adresse postale (sur la facture)</span>
                    <textarea rows={2} value={f.adresse} onChange={e => maj('adresse', e.target.value)} placeholder={'3 rue de la Paix\n75000 Paris'} className={champ(erreurs.adresse)} data-testid="payeur-adresse" />
                    {erreurs.adresse && <span role="alert" className="text-xs text-red">{erreurs.adresse}</span>}
                  </label>
                  <label className="block">
                    <span className="text-xs text-gray-500">E-mail (la facture lui est envoyée)</span>
                    <input type="email" value={f.email} onChange={e => maj('email', e.target.value)} className={champ(erreurs.email)} data-testid="payeur-email" />
                    {erreurs.email && <span role="alert" className="text-xs text-red">{erreurs.email}</span>}
                  </label>
                </>
              )}
            </>
          )}

          <p className="text-xs text-gray-400">Vaut dès la facture en préparation. Les factures déjà validées ne changent pas.</p>
          {(!ficheACompleter || sansFacture(f.reglement)) && (
            <div className="flex gap-2">
              <button type="button" disabled={enCours} onClick={() => void enregistrer()} data-testid="enregistrer-payeur"
                className="text-xs bg-primary text-white px-3 py-1.5 rounded-lg hover:opacity-90 disabled:opacity-50 font-medium">
                {enCours ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              <button type="button" onClick={annuler} className="text-xs text-gray-500 hover:text-dark px-2">Annuler</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
