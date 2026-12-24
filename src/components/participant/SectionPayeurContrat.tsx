import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { lirePayeurContrat, majPayeurContrat } from '../../lib/acces/contrats';
import {
  lirePayeur, messagePayeurLisible, payeurVersMiseAJour, resumePayeur, validerPayeur,
  type ErreursPayeur, type FormulairePayeur,
} from '../../lib/payeurContrat';
import { useStructuresPayeuses } from '../../hooks/useStructuresPayeuses';
import { adresseStructureComplete, destinataireStructure } from '../../lib/facturationStructure';
import { REGLEMENTS, sansFacture } from '../../lib/reglementContrat';
import FormulaireFacturationStructure from '../structures/FormulaireFacturationStructure';

/**
 * Règlement d'un contrat (2026-12-01, migration 20261201130000) : facture (par défaut), payé par une
 * structure sur relevé, ou CESU déclaratif ; pour une facture, le payeur (bénéficiaire, proche, ou structure depuis
 * le 2026-12-23).
 *
 * Lecture et écriture ciblées sous la RLS du praticien, jamais par contratToDb (qui réécrirait tout le
 * contrat). Payeur et mentions sont figés dans chaque facture à sa validation : un changement vaut pour les
 * prochaines. Un règlement sans facture retire tout de suite le brouillon du mois (trigger en base).
 */
export default function SectionPayeurContrat({ contratId, structureRattachee }: {
  contratId: string;
  /** Structure du bénéficiaire : proposée en premier quand le praticien choisit « Une structure », jamais imposée. */
  structureRattachee?: string;
}) {
  const [enBase, setEnBase] = useState<FormulairePayeur | null>(null);
  const [f, setF] = useState<FormulairePayeur | null>(null);
  const [erreurs, setErreurs] = useState<ErreursPayeur>({});
  const [enCours, setEnCours] = useState(false);
  const { structures, enregistrer: enregistrerFiche } = useStructuresPayeuses(f !== null || enBase?.type === 'structure');

  const charger = useCallback(async () => {
    const { data, error } = await lirePayeurContrat(contratId);
    if (error) { console.error('[SectionPayeurContrat] lecture :', error); return; }
    setEnBase(lirePayeur(data as Record<string, unknown> | null));
  }, [contratId]);

  useEffect(() => { void charger(); }, [charger]);

  if (!enBase) return null;

  function maj<K extends keyof FormulairePayeur>(champ: K, valeur: FormulairePayeur[K]) {
    setF(prev => (prev ? { ...prev, [champ]: valeur } : prev));
    setErreurs(e => ({ ...e, [champ]: undefined }));
  }

  function choisirPayeur(type: FormulairePayeur['type']) {
    maj('type', type);
    if (type !== 'structure' || f?.structureId) return;
    const proposee = structures?.find(s => s.id === structureRattachee) ?? (structures?.length === 1 ? structures[0] : undefined);
    if (proposee) maj('structureId', proposee.id);
  }

  const structureDe = (p: FormulairePayeur) => (p.type === 'structure' ? structures?.find(s => s.id === p.structureId) : undefined);
  const choisie = f ? structureDe(f) : undefined;
  const ficheACompleter = choisie !== undefined && !adresseStructureComplete(choisie);

  const annuler = () => { setF(null); setErreurs({}); };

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
      ? 'Règlement enregistré : plus de facture pour ce contrat'
      : 'Règlement enregistré : il s\'applique aux prochaines factures validées');
  }

  const champ = (erreur?: string) =>
    `w-full border rounded-lg px-2 py-1.5 text-sm mt-0.5 focus:outline-none ${erreur ? 'border-red bg-red-light' : 'border-gray-200 focus:border-primary'}`;
  const structureEnBase = structureDe(enBase);
  const titre = REGLEMENTS.find(r => r.valeur === enBase.reglement)?.titre;

  return (
    <div className="border border-gray-200 rounded-xl p-3 mb-3 bg-white" data-testid="section-payeur">
      <div className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Règlement</div>
      {!f ? (
        <>
          <div className="text-sm text-dark" data-testid="reglement-resume">
            {titre}
          </div>
          {!sansFacture(enBase.reglement) && (
            <>
              <div className="text-sm text-dark mt-1" data-testid="payeur-resume">Payeur : {resumePayeur(enBase, structureEnBase && destinataireStructure(structureEnBase).nom)}</div>
              {enBase.type === 'proche' && <div className="text-xs text-gray-400 whitespace-pre-line mt-0.5">{enBase.adresse}</div>}
              {structureEnBase && !adresseStructureComplete(structureEnBase) && (
                <div className="text-xs text-red mt-0.5">Adresse de facturation à compléter dans <Link to={`/structures/${structureEnBase.id}`} className="underline">sa fiche</Link>.</div>
              )}
            </>
          )}
          {sansFacture(enBase.reglement) && (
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
              {REGLEMENTS.map(r => (
                <label key={r.valeur} className="flex items-start gap-1.5 cursor-pointer">
                  <input type="radio" name={`reglement-${contratId}`} checked={f.reglement === r.valeur} onChange={() => maj('reglement', r.valeur)} className="accent-primary mt-1" data-testid={`reglement-${r.valeur}`} />
                  <span>{r.titre}<span className="block text-xs text-gray-400">{r.detail}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          {!sansFacture(f.reglement) && (
            <>
              <fieldset>
                <legend className="text-xs text-gray-500 mb-1">Qui reçoit la facture ?</legend>
                <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="Qui paie">
                  {(['beneficiaire', 'proche', 'structure'] as const).map(t => (
                    <label key={t} className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name={`payeur-${contratId}`} checked={f.type === t} onChange={() => choisirPayeur(t)} className="accent-primary" data-testid={`payeur-${t}`} />
                      {t === 'beneficiaire' ? 'Le bénéficiaire' : t === 'proche' ? 'Un proche' : 'Une structure'}
                    </label>
                  ))}
                </div>
              </fieldset>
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

          <p className="text-xs text-gray-400">S'applique aux prochaines factures validées, y compris le brouillon en cours ; les factures déjà émises ne changent pas.</p>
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
