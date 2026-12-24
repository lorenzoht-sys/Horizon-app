import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Loader } from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { BOUTON_PRINCIPAL, CaseReglage, Section } from './parametres/communs';
import { NavigationParametres } from './parametres/NavigationParametres';
import { useProfilFacturation } from '../hooks/useProfilFacturation';
import {
  PRESENTATIONS_FACTURE,
  champsManquantsPourValider,
  siretAAlerter,
  validerFormulaire,
  type ChampFormulaire,
  type ErreursFormulaire,
  type FormulaireFacturation,
  type IdentiteProfil,
} from '../lib/profilFacturation';

// Profil de facturation du praticien (facturation, étape 4) : les informations sans lesquelles
// valider_facture refuse une facture (« Profil de facturation incomplet : … »), enfin modifiables
// depuis l'application. Onglet « Facturation » des Paramètres.
//
// Lecture et écriture directes sous la RLS de `praticiens` (hook useProfilFacturation), aucune
// route /api. L'identité (SIRET, nom, n° SAP, n° TVA, adresse, logo) se saisit dans « Mon profil » ; son rappel en
// lecture a disparu le 23/12/2026, les deux écrans étant devenus voisins. Ce qui manque est toujours signalé.
//
// Responsive (une colonne, pas de barre fixe en bas : la barre de navigation mobile y serait en
// recouvrement), servi aussi sous 768 px, voir routesMobile.ts.

const ORDRE_CHAMPS: ChampFormulaire[] = [
  'formeJuridique', 'regimeTva', 'tauxTva', 'dateDeclarationSap', 'modeIntervention', 'adresseIntervention',
  'facturationRue', 'facturationCodePostal', 'facturationVille', 'iban', 'delaiPaiementJours', 'penalitesRetard',
];

const classeChamp =(erreur?: string) =>
  `w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-colors ${
    erreur ? 'border-red-300 bg-red-50/40 focus:border-red-400 focus:ring-red-100'
           : 'border-gray-200 bg-white focus:border-primary focus:ring-primary/10'
  }`;

function Champ({ etiquette, requis, erreur, aide, children }: {
  etiquette: string; requis?: boolean; erreur?: string; aide?: ReactNode; children: ReactNode;
}) {
  return (
    <div>
      <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
        {etiquette}
        {requis && <span className="normal-case tracking-normal font-medium text-[11px] px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">requis pour valider</span>}
      </label>
      {children}
      {aide && !erreur && <p className="text-xs text-gray-500 mt-1">{aide}</p>}
      {erreur && <p role="alert" className="text-red-500 text-xs mt-1">{erreur}</p>}
    </div>
  );
}

export default function ProfilFacturationPage() {
  const { identite, initial, chargement, erreur, enregistrer } = useProfilFacturation();
  if (chargement) {
    return <PageWrapper><div className="flex items-center justify-center h-64 text-sm text-gray-400">Chargement du profil de facturation…</div></PageWrapper>;
  }
  if (erreur || !identite || !initial) {
    return (
      <PageWrapper>
        <div role="alert" className="max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Impossible de charger le profil de facturation : {erreur ?? 'profil introuvable'}
        </div>
      </PageWrapper>
    );
  }
  // Formulaire monté seulement une fois les valeurs lues : son état initial est la ligne en base.
  return <Formulaire identite={identite} initial={initial} enregistrer={enregistrer} />;
}

function Formulaire({ identite, initial, enregistrer }: {
  identite: IdentiteProfil;
  initial: FormulaireFacturation;
  enregistrer: ReturnType<typeof useProfilFacturation>['enregistrer'];
}) {
  const [f, setF] = useState<FormulaireFacturation>(initial);
  const [enregistre, setEnregistre] = useState<FormulaireFacturation>(initial);
  const [erreurs, setErreurs] = useState<ErreursFormulaire>({});
  const [enCours, setEnCours] = useState(false);

  const modifie = JSON.stringify(f) !== JSON.stringify(enregistre);
  const manquants = useMemo(() => champsManquantsPourValider(identite, f), [identite, f]);
  const alerteSiret = siretAAlerter(identite);

  function maj<K extends ChampFormulaire>(champ: K, valeur: FormulaireFacturation[K]) {
    setF(prev => {
      const suivant = { ...prev, [champ]: valeur };
      // Retirer l'agrément alors que 5,5 % est choisi : on ne devine pas le taux de remplacement
      // (10 % ou autre), on le remet à choisir. Le bandeau « il manque » le signale aussitôt.
      if (champ === 'agrementSap' && valeur === false && prev.tauxTva === '5.5') suivant.tauxTva = '';
      return suivant;
    });
    setErreurs(e => ({ ...e, [champ]: undefined, ...(champ === 'agrementSap' || champ === 'regimeTva' ? { tauxTva: undefined } : {}) }));
  }

  function focaliser(e: ErreursFormulaire) {
    const champ = ORDRE_CHAMPS.find(c => e[c]);
    const el = champ && document.querySelector<HTMLElement>(`[name="profil-${champ}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  }

  async function sauver() {
    // Les erreurs de forme s'affichent AVANT tout appel : rien n'est envoyé à la base si elles existent.
    const avant = validerFormulaire(f);
    if (Object.keys(avant).length > 0) {
      setErreurs(avant);
      toast.error('Veuillez corriger les erreurs');
      focaliser(avant);
      return;
    }
    setEnCours(true);
    const r = await enregistrer(f);
    setEnCours(false);
    if (r.ok) {
      setErreurs({});
      setEnregistre(f);
      toast.success('Profil de facturation enregistré');
    } else {
      if (r.erreurs) { setErreurs(r.erreurs); focaliser(r.erreurs); }
      toast.error(r.message);
    }
  }

  // Trois champs vides par défaut laissaient croire à un oubli : l'adresse du profil sert, sauf demande contraire.
  const [adresseDifferente, setAdresseDifferente] = useState(() => [initial.facturationRue, initial.facturationCodePostal, initial.facturationVille].some(v => v.trim()));
  const adresseProfil = [identite.adresseRue, `${identite.adresseCodePostal} ${identite.adresseVille}`.trim()].filter(v => v.trim()).join(', ');
  function changerAdresseDifferente(v: boolean) {
    setAdresseDifferente(v);
    if (!v) { maj('facturationRue', ''); maj('facturationCodePostal', ''); maj('facturationVille', ''); }
  }

  const complet = manquants.length === 0;
  const assujetti = f.regimeTva === 'assujetti';

  return (
    <PageWrapper>
      <div className="max-w-2xl">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-primary mb-4 transition-colors">
          <ArrowLeft size={14} /> Tableau de bord
        </Link>
        <h1 className="font-heading font-bold text-2xl text-dark mb-4">Paramètres</h1>
        <NavigationParametres actif="facturation" modifie={modifie} />
        <p className="text-sm text-gray-500 mb-5">
          Votre nom, votre SIRET, votre adresse et votre logo viennent de <Link to="/settings" className="text-primary underline">Mon profil</Link>. Les informations ci-dessous figurent sur vos factures. Tant que les éléments « requis pour valider » manquent, la validation d'une facture est refusée.
        </p>

        {complet ? (
          <div role="status" data-testid="profil-complet" className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 mb-5 text-sm text-emerald-900">
            <CheckCircle2 size={18} className="flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Profil complet : vous pouvez valider vos factures.</div>
              {modifie && <p className="mt-0.5">Enregistrez vos modifications pour qu'elles soient prises en compte.</p>}
            </div>
          </div>
        ) : (
          <div role="alert" data-testid="profil-manquants" className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 mb-5 text-sm text-amber-900">
            <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Pour pouvoir valider une facture, il manque :</div>
              <ul className="list-disc pl-5 mt-1">
                {manquants.map(m => <li key={m.libelle} data-testid="manque">{m.ou === 'parametres' ? <Link to="/settings" className="underline font-semibold">{m.libelle}</Link> : m.libelle}</li>)}
              </ul>
            </div>
          </div>
        )}

        {alerteSiret && (
          <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 mb-5 text-sm text-amber-900">
            Votre SIRET semble incorrect. {alerteSiret} <Link to="/settings" className="underline font-semibold">Le corriger</Link>
          </div>
        )}

        <div className="space-y-5">
          <Section titre="Votre statut">
            <Champ etiquette="Forme juridique" requis erreur={erreurs.formeJuridique}
              aide="Entrepreneur individuel (micro-entrepreneur compris) : la mention « EI » est imprimée à côté de votre nom sur vos factures, comme la loi l'exige depuis 2022.">
              <select name="profil-formeJuridique" data-testid="forme-juridique" value={f.formeJuridique}
                onChange={e => maj('formeJuridique', e.target.value as FormulaireFacturation['formeJuridique'])} className={classeChamp(erreurs.formeJuridique)}>
                <option value="">— Choisir —</option>
                <option value="ei">Entrepreneur individuel (EI, micro-entrepreneur)</option>
                <option value="societe">Société (SARL, SAS, EURL…)</option>
              </select>
            </Champ>
            <Champ etiquette="Régime de TVA" requis erreur={erreurs.regimeTva}>
              <select name="profil-regimeTva" data-testid="regime-tva" value={f.regimeTva}
                onChange={e => maj('regimeTva', e.target.value as FormulaireFacturation['regimeTva'])} className={classeChamp(erreurs.regimeTva)}>
                <option value="">— Choisir —</option>
                <option value="franchise_293B">Franchise en base de TVA (art. 293 B du CGI)</option>
                <option value="exonere">Exonéré de TVA (soins à la personne, art. 261 du CGI)</option>
                <option value="assujetti">Assujetti à la TVA</option>
              </select>
            </Champ>
            {f.regimeTva === 'franchise_293B' && (
              <p className="text-xs text-gray-500">Aucune TVA n'est facturée : la mention « TVA non applicable, art. 293 B du CGI » figure sur vos factures.</p>
            )}
            {f.regimeTva === 'exonere' && (
              <p className="text-xs text-gray-500">À choisir seulement si votre comptable ou votre service des impôts l'a confirmé pour votre situation. La mention « Exonération de TVA, art. 261, 4, 1° du CGI » figure sur toutes vos factures.</p>
            )}
            {assujetti && (
              <Champ etiquette="Taux de TVA" requis erreur={erreurs.tauxTva}
                aide="10 % ou 5,5 %. Le taux de 5,5 % n'est possible qu'avec l'agrément SAP (case ci-dessous).">
                <select name="profil-tauxTva" data-testid="taux-tva" value={f.tauxTva}
                  onChange={e => maj('tauxTva', e.target.value)} className={classeChamp(erreurs.tauxTva)}>
                  <option value="">— Choisir —</option>
                  <option value="10">10 %</option>
                  <option value="5.5" disabled={!f.agrementSap}>5,5 %{f.agrementSap ? '' : ' (agrément SAP requis)'}</option>
                </select>
              </Champ>
            )}
            <CaseReglage testid="agrement-sap" coche={f.agrementSap} onChange={v => maj('agrementSap', v)}
              titre="J'ai un agrément « services à la personne »" aide="Nécessaire pour appliquer la TVA à 5,5 %. Ce n'est pas la simple déclaration SAP." />
          </Section>

          <Section titre="Services à la personne" aide="Seulement si vous avez un n° de déclaration SAP : ces mentions figurent sur les factures ouvrant droit au crédit d'impôt.">
            <Champ etiquette="Date de déclaration SAP" erreur={erreurs.dateDeclarationSap}>
              <input type="date" name="profil-dateDeclarationSap" value={f.dateDeclarationSap}
                onChange={e => maj('dateDeclarationSap', e.target.value)} className={classeChamp(erreurs.dateDeclarationSap)} />
            </Champ>
            <Champ etiquette="Mode d'intervention" erreur={erreurs.modeIntervention}>
              <select name="profil-modeIntervention" value={f.modeIntervention}
                onChange={e => maj('modeIntervention', e.target.value as FormulaireFacturation['modeIntervention'])} className={classeChamp(erreurs.modeIntervention)}>
                <option value="">— Non précisé —</option>
                <option value="prestataire">Prestataire</option>
                <option value="mandataire">Mandataire</option>
              </select>
            </Champ>
            <Champ etiquette="Adresse d'intervention" erreur={erreurs.adresseIntervention}>
              <input name="profil-adresseIntervention" value={f.adresseIntervention} onChange={e => maj('adresseIntervention', e.target.value)}
                placeholder="Lieu d'intervention habituel" className={classeChamp(erreurs.adresseIntervention)} />
            </Champ>
          </Section>

          <Section titre="Adresse sur les factures">
            <CaseReglage testid="adresse-differente" coche={adresseDifferente} onChange={changerAdresseDifferente}
              titre="Utiliser une autre adresse que celle de mon profil" aide={adresseDifferente ? 'Remplissez les trois champs.' : `Aujourd'hui : ${adresseProfil || 'aucune adresse dans votre profil'}.`} />
            {adresseDifferente && (<>
            <Champ etiquette="Rue" erreur={erreurs.facturationRue}>
              <input name="profil-facturationRue" value={f.facturationRue} onChange={e => maj('facturationRue', e.target.value)}
                placeholder={identite.adresseRue || '1 rue de la Paix'} className={classeChamp(erreurs.facturationRue)} />
            </Champ>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Champ etiquette="Code postal">
                <input name="profil-facturationCodePostal" value={f.facturationCodePostal} inputMode="numeric"
                  onChange={e => maj('facturationCodePostal', e.target.value)} placeholder={identite.adresseCodePostal || '75000'} className={classeChamp()} />
              </Champ>
              <div className="sm:col-span-2">
                <Champ etiquette="Ville">
                  <input name="profil-facturationVille" value={f.facturationVille}
                    onChange={e => maj('facturationVille', e.target.value)} placeholder={identite.adresseVille || 'Paris'} className={classeChamp()} />
                </Champ>
              </div>
            </div>
            </>)}
          </Section>

          <Section titre="Paiement">
            <Champ etiquette="IBAN" erreur={erreurs.iban} aide="Facultatif. Affiché sur la facture pour le règlement par virement.">
              <input name="profil-iban" data-testid="iban" value={f.iban} onChange={e => maj('iban', e.target.value)}
                placeholder="FR76 3000 6000 0112 3456 7890 189" autoComplete="off" spellCheck={false} className={classeChamp(erreurs.iban)} />
            </Champ>
            <Champ etiquette="Délai de paiement (jours)" erreur={erreurs.delaiPaiementJours} aide="De 0 à 60 jours après la date d'émission.">
              <input name="profil-delaiPaiementJours" data-testid="delai-paiement" value={f.delaiPaiementJours} inputMode="numeric"
                onChange={e => maj('delaiPaiementJours', e.target.value)} className={classeChamp(erreurs.delaiPaiementJours)} />
            </Champ>
            <Champ etiquette="Pénalités de retard" erreur={erreurs.penalitesRetard} aide="Facultatif. Mention libre figurant sur la facture (taux, indemnité forfaitaire de recouvrement).">
              <textarea name="profil-penalitesRetard" value={f.penalitesRetard} rows={3} onChange={e => maj('penalitesRetard', e.target.value)}
                className={classeChamp(erreurs.penalitesRetard)} />
            </Champ>
          </Section>

          <Section titre="Contenu des factures" aide="Pour toutes vos factures à venir. La présentation peut être changée pour une personne, dans l'onglet Contrats de sa fiche.">
            <div role="radiogroup" aria-label="Présentation des factures" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PRESENTATIONS_FACTURE.map(o => {
                const choisi = f.presentationFacture === o.valeur;
                return (
                  <label key={o.valeur} data-testid={`presentation-${o.valeur}`}
                    className={`flex gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${choisi ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <input type="radio" name="profil-presentationFacture" value={o.valeur} checked={choisi}
                      onChange={() => maj('presentationFacture', o.valeur)} className="mt-0.5 h-4 w-4 accent-primary" />
                    <span className="text-sm">
                      <span className="block font-semibold text-gray-800">{o.titre}</span>
                      <span className="block text-xs text-gray-500 mt-0.5">{o.detail}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <CaseReglage testid="facturer-bilans" coche={f.facturerBilans} onChange={v => maj('facturerBilans', v)}
              titre="Facturer les bilans au tarif d'une séance" aide="Bilan initial compris, s'il est rattaché à un contrat. S'applique aux factures en préparation, pas à celles déjà validées." />
          </Section>

          <Section titre="Ce que voient vos bénéficiaires" aide="Dans leur espace, pour toutes vos factures, même déjà envoyées.">
            <CaseReglage testid="factures-visibles-beneficiaire" coche={f.facturesVisiblesBeneficiaire} onChange={v => maj('facturesVisiblesBeneficiaire', v)}
              titre="Leurs factures" aide="Décochez tant que vos vraies factures sont faites avec un autre logiciel." />
            {f.facturesVisiblesBeneficiaire && (
              <CaseReglage testid="factures-proche-visibles" coche={f.facturesProcheVisibles} onChange={v => maj('facturesProcheVisibles', v)}
                titre="Aussi celles payées par un proche" aide="Le proche reçoit la facture dans tous les cas." />
            )}
          </Section>

          <div className="flex flex-wrap items-center gap-3 pb-6">
            <button type="button" data-testid="enregistrer-profil" disabled={enCours || !modifie} onClick={() => void sauver()}
              className={BOUTON_PRINCIPAL}>
              {enCours ? <Loader size={14} className="animate-spin" /> : <Check size={14} />} Enregistrer
            </button>
            {!modifie && <span className="text-xs text-gray-400">Aucune modification à enregistrer</span>}
            <Link to="/factures/mois" className="text-sm font-medium text-primary hover:underline ml-auto">Mon mois →</Link>
          </div>
        </div>
      </div>
    </PageWrapper>
  );
}
