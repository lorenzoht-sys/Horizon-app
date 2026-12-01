import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { lirePayeurContrat, lireReglementEffectif, majPayeurContrat } from '../../lib/acces/contrats';
import {
  lirePayeur, messagePayeurLisible, payeurVersMiseAJour, resumePayeur, validerPayeur,
  type ErreursPayeur, type FormulairePayeur,
} from '../../lib/payeurContrat';
import {
  MOYENS_PAIEMENT, REGLEMENTS, lireMoyenPaiement, lireReglement, sansFacture, titreMoyenPaiement, titreReglement,
  type MoyenPaiement, type Reglement,
} from '../../lib/reglementContrat';

/**
 * Règlement d'un contrat (2026-12-01, migration 20261201130000) : facture, relevé de la structure ou CESU
 * déclaratif, « par défaut » = hérité de la structure du bénéficiaire ou du profil de facturation ; pour une
 * facture, le payeur (bénéficiaire ou proche, point E1) et le moyen de paiement. Ce qui s'applique vraiment
 * est demandé à la base (reglement_contrat_effectif), jamais recalculé ici.
 *
 * Lecture et écriture ciblées sous la RLS du praticien, jamais par contratToDb (qui réécrirait tout le
 * contrat). Payeur et mentions sont figés dans chaque facture à sa validation : un changement vaut pour les
 * prochaines. Un règlement sans facture retire tout de suite le brouillon du mois (trigger en base).
 */
export default function SectionPayeurContrat({ contratId }: { contratId: string }) {
  const [enBase, setEnBase] = useState<FormulairePayeur | null>(null);
  const [effectif, setEffectif] = useState<{ reglement: Reglement; moyen: MoyenPaiement } | null>(null);
  const [f, setF] = useState<FormulairePayeur | null>(null);
  const [erreurs, setErreurs] = useState<ErreursPayeur>({});
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    const [{ data, error }, [reglementLu, moyenLu]] = await Promise.all([lirePayeurContrat(contratId), lireReglementEffectif(contratId)]);
    if (error) { console.error('[SectionPayeurContrat] lecture :', error); return; }
    setEnBase(lirePayeur(data as Record<string, unknown> | null));
    const reglement = lireReglement(reglementLu.data);
    const moyen = lireMoyenPaiement(moyenLu.data);
    setEffectif(reglement && moyen ? { reglement, moyen } : null);
  }, [contratId]);

  useEffect(() => { void charger(); }, [charger]);

  if (!enBase) return null;

  function maj<K extends keyof FormulairePayeur>(champ: K, valeur: FormulairePayeur[K]) {
    setF(prev => (prev ? { ...prev, [champ]: valeur } : prev));
    setErreurs(e => ({ ...e, [champ]: undefined }));
  }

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
    toast.success(f.reglement && sansFacture(f.reglement)
      ? 'Règlement enregistré : plus de facture pour ce contrat'
      : 'Règlement enregistré : il s\'applique aux prochaines factures validées');
  }

  const champ = (erreur?: string) =>
    `w-full border rounded-lg px-2 py-1.5 text-sm mt-0.5 focus:outline-none ${erreur ? 'border-red bg-red-light' : 'border-gray-200 focus:border-primary'}`;
  // En édition, les champs de la facture ne s'affichent que si le choix mène à une facture (explicite, ou
  // « par défaut » quand le défaut actuel est une facture).
  const factureEnEdition = f ? (f.reglement ? !sansFacture(f.reglement) : effectif?.reglement !== undefined && !sansFacture(effectif.reglement)) : false;

  return (
    <div className="border border-gray-200 rounded-xl p-3 mb-3 bg-white" data-testid="section-payeur">
      <div className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Règlement</div>
      {!f ? (
        <>
          <div className="text-sm text-dark" data-testid="reglement-resume">
            {effectif ? titreReglement(effectif.reglement) : '…'}
            {enBase.reglement === null && <span className="text-gray-400"> (par défaut)</span>}
          </div>
          {effectif && !sansFacture(effectif.reglement) && (
            <>
              <div className="text-sm text-dark mt-1" data-testid="payeur-resume">Payeur : {resumePayeur(enBase)}</div>
              {enBase.type === 'proche' && <div className="text-xs text-gray-400 whitespace-pre-line mt-0.5">{enBase.adresse}</div>}
              <div className="text-xs text-gray-500 mt-1">
                {titreMoyenPaiement(effectif.moyen)}{enBase.moyen === null && <span className="text-gray-400"> (par défaut)</span>}
              </div>
            </>
          )}
          {effectif && sansFacture(effectif.reglement) && (
            <div className="text-xs text-gray-500 mt-1">Pas de facture : les séances restent suivies, le contrôle du mois les note « réglées sans facture ».</div>
          )}
          <button
            type="button" data-testid="modifier-payeur" onClick={() => setF(enBase)}
            className="mt-2 text-xs border border-primary text-primary px-3 py-1.5 rounded-lg hover:bg-primary/5 transition-colors font-medium"
          >
            Modifier le règlement
          </button>
        </>
      ) : (
        <div className="space-y-3">
          <fieldset>
            <legend className="text-xs text-gray-500 mb-1">Comment ce contrat est-il réglé ?</legend>
            <div className="space-y-1.5 text-sm" role="radiogroup" aria-label="Règlement du contrat">
              <label className="flex items-start gap-1.5 cursor-pointer">
                <input type="radio" name={`reglement-${contratId}`} checked={f.reglement === null} onChange={() => maj('reglement', null)} className="accent-primary mt-1" data-testid="reglement-defaut" />
                <span>Par défaut{effectif && enBase.reglement === null ? ` : ${titreReglement(effectif.reglement)}` : ''}
                  <span className="block text-xs text-gray-400">Celui de la structure du bénéficiaire, sinon celui de votre profil de facturation.</span>
                </span>
              </label>
              {REGLEMENTS.map(r => (
                <label key={r.valeur} className="flex items-start gap-1.5 cursor-pointer">
                  <input type="radio" name={`reglement-${contratId}`} checked={f.reglement === r.valeur} onChange={() => maj('reglement', r.valeur)} className="accent-primary mt-1" data-testid={`reglement-${r.valeur}`} />
                  <span>{r.titre}<span className="block text-xs text-gray-400">{r.detail}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          {factureEnEdition && (
            <>
              <fieldset>
                <legend className="text-xs text-gray-500 mb-1">Qui reçoit la facture ?</legend>
                <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="Qui paie">
                  {(['beneficiaire', 'proche'] as const).map(t => (
                    <label key={t} className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name={`payeur-${contratId}`} checked={f.type === t} onChange={() => maj('type', t)} className="accent-primary" data-testid={`payeur-${t}`} />
                      {t === 'beneficiaire' ? 'Le bénéficiaire' : 'Un proche'}
                    </label>
                  ))}
                </div>
              </fieldset>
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
              <label className="block">
                <span className="text-xs text-gray-500">Moyen de paiement</span>
                <select value={f.moyen ?? ''} onChange={e => maj('moyen', lireMoyenPaiement(e.target.value))} className={champ()} data-testid="moyen-paiement">
                  <option value="">Par défaut (profil de facturation)</option>
                  {MOYENS_PAIEMENT.map(m => <option key={m.valeur} value={m.valeur}>{m.titre}</option>)}
                </select>
              </label>
            </>
          )}

          <p className="text-xs text-gray-400">S'applique aux prochaines factures validées, y compris le brouillon en cours ; les factures déjà émises ne changent pas.</p>
          <div className="flex gap-2">
            <button type="button" disabled={enCours} onClick={() => void enregistrer()} data-testid="enregistrer-payeur"
              className="text-xs bg-primary text-white px-3 py-1.5 rounded-lg hover:opacity-90 disabled:opacity-50 font-medium">
              {enCours ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" onClick={() => { setF(null); setErreurs({}); }} className="text-xs text-gray-500 hover:text-dark px-2">Annuler</button>
          </div>
        </div>
      )}
    </div>
  );
}
