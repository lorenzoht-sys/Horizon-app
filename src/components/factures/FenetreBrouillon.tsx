import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, BadgePercent, Check, Info, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { DialogueConfirmation } from '../ui/DialogueConfirmation';
import SectionPayeurContrat from '../participant/SectionPayeurContrat';
import { PanneauRemise } from './PanneauRemise';
import { remisesDeLignes } from '../../lib/remiseFacture';
import { useBrouillonFacture } from '../../hooks/useBrouillonFacture';
import {
  controlerEdition, destinataireApercu, editionModifiee, ligneLibre, lignesAEnvoyer, montantEdition, quandModifiee,
  totauxEdition, versEdition, type LigneEdition,
} from '../../lib/brouillonModifiable';
import {
  estValidable, formaterEuro, intituleFacture, libellePeriode, libelleTva, lignesAffichees, presentationApercu,
} from '../../lib/facturesAValider';
import { dateCivileParis } from '../../lib/tarifsContrats';

// Fenêtre « Aperçu de la facture » (demande de Pierre du 2026-12-05 : « tout est automatique, mais un peu
// trop »). Avant de valider, le praticien VOIT la facture telle qu'elle sera émise (émetteur, destinataire,
// lignes, totaux), et peut la corriger :
//   - par la séance (premier chemin, inchangé) : « Cette séance n'a pas eu lieu » l'annule dans l'agenda, et
//     le brouillon automatique se met à jour seul ;
//   - à la main : libellé, quantité, prix, ligne ajoutée ou retirée (modifier_brouillon_facture). Le brouillon
//     ne suit alors plus les séances ; une alerte dit si elles changent ensuite, et « Revenir au calcul
//     automatique » efface la modification.
// Rien n'est figé tant que la facture n'est pas validée : pas de numéro, aucune valeur légale. Ouverte depuis
// « Facturation › Mon mois ». Une colonne sur téléphone, au-dessus de la barre de
// navigation (z-index 200, comme DialogueConfirmation).
//
// Retours de Pierre du 2026-12-05, après #265 :
//   - l'aperçu montre TOUJOURS le détail (date, heure, durée, quantité, prix, frais, montant), même quand le
//     PDF regroupe les séances en une ligne (présentation « globale ») ; le regroupement imprimé est alors
//     indiqué, avec le choix de la présentation du PDF pour ce contrat ;
//   - « Supprimer ce brouillon » (prestation déjà facturée ailleurs) : supprimer_brouillon_facture, les
//     séances restent dans l'agenda, rétablissable depuis « Mon mois ». Une facture émise ne se supprime pas.

type Confirmation = { titre: string; message: string; libelle: string; action: () => Promise<void> };

export function FenetreBrouillon({ factureId, nom, onFermer, onChangement, validationPossible = true }: {
  factureId: string;
  /** Nom du bénéficiaire, pour le titre. */
  nom: string;
  onFermer: () => void;
  /** Appelé après tout geste qui change la facture (relire la liste derrière). */
  onChangement: () => void;
  /** Faux là où la validation se fait ailleurs. */
  validationPossible?: boolean;
}) {
  const b = useBrouillonFacture(factureId);
  const { facture: f, profil } = b;
  const [edition, setEdition] = useState<LigneEdition[] | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  // Les erreurs de saisie ne s'affichent qu'après un essai d'enregistrement : une ligne qu'on vient
  // d'ajouter n'est pas « fausse », elle est vide.
  const [tentative, setTentative] = useState(false);
  // « Appliquer une remise » (2026-12-05) : panneau ouvert dans la modification.
  const [remiseOuverte, setRemiseOuverte] = useState(false);
  // « Changer qui paie » sans quitter la facture (31/12/2026).
  const [payeurOuvert, setPayeurOuvert] = useState(false);
  const titre = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titre.current?.focus(); }, []);

  const aujourdhui = useMemo(() => dateCivileParis(), []);
  const brouillon = b.statut === 'brouillon';
  const validable = !!f && brouillon && estValidable(f.periode, aujourdhui);
  const presentation = f ? presentationApercu(f, profil) : 'detaillee';
  const totaux = useMemo(() => (edition ? totauxEdition(edition, profil) : null), [edition, profil]);
  const controle = useMemo(() => (edition ? controlerEdition(edition) : null), [edition]);
  const modifiee = !!f && !!edition && editionModifiee(f.lignes, edition);

  async function avec(action: () => Promise<{ erreur?: string }>, succes: string): Promise<boolean> {
    setEnCours(true);
    const res = await action();
    setEnCours(false);
    if (res.erreur) { toast.error(res.erreur); return false; }
    toast.success(succes);
    onChangement();
    return true;
  }

  async function enregistrer() {
    if (!edition || !totaux) return;
    setTentative(true);
    const lignes = lignesAEnvoyer(edition);
    if (!lignes) { toast.error('Corrigez les lignes signalées en rouge.'); return; }
    if (await avec(() => b.enregistrer(lignes, totaux.ttc), 'Facture modifiée')) { setEdition(null); setTentative(false); setRemiseOuverte(false); }
  }

  function retablir() {
    setConfirmation({
      titre: 'Revenir au calcul automatique ?',
      message: 'Vos modifications sont effacées : la facture est recalculée depuis les séances réalisées et les tarifs du contrat.',
      libelle: 'Revenir au calcul',
      action: async () => {
        setEnCours(true);
        const res = await b.retablir();
        setEnCours(false);
        if (res.erreur) { toast.error(res.erreur); return; }
        onChangement();
        if (res.retire) { toast.success('Plus aucune séance à facturer ce mois-ci : le brouillon a été retiré.'); onFermer(); return; }
        toast.success('Facture recalculée depuis les séances');
      },
    });
  }

  function seanceNonRealisee(seanceId: string, libelle: string) {
    setConfirmation({
      titre: 'Cette séance n\'a pas eu lieu ?',
      message: `« ${libelle} » passe en « annulée » dans l'agenda et sort de la facture.`,
      libelle: 'Annuler la séance',
      action: async () => { await avec(() => b.annulerSeance(seanceId), 'Séance annulée, facture mise à jour'); },
    });
  }

  function supprimer() {
    if (!f) return;
    setConfirmation({
      titre: `Supprimer le brouillon de ${nom} ?`,
      message: `La facture de ${libellePeriode(f.periode)} (${formaterEuro(f.total)}) ne sera pas émise et Horizon ne la recréera pas pour ce mois. `
        + 'Les séances restent dans l\'agenda. Vous pourrez la rétablir depuis « Facturation › Mon mois ».',
      libelle: 'Supprimer',
      action: async () => {
        setEnCours(true);
        const res = await b.supprimer();
        setEnCours(false);
        if (res.erreur) { toast.error(res.erreur); return; }
        toast.success('Brouillon supprimé');
        onChangement();
        onFermer();
      },
    });
  }

  async function choisirPresentation(p: 'detaillee' | 'globale') {
    if (p === presentation) return;
    await avec(() => b.changerPresentation(p), p === 'detaillee' ? 'Le PDF détaillera chaque séance' : 'Le PDF regroupera les séances');
  }

  function valider() {
    if (!f) return;
    setConfirmation({
      titre: `Valider la facture de ${nom} ?`,
      message: `${formaterEuro(f.total)}, adressée à ${destinataireApercu(f).nom}. Elle reçoit un numéro définitif et ne pourra plus être modifiée, seulement corrigée par un avoir.`,
      libelle: 'Valider',
      action: async () => {
        setEnCours(true);
        const res = await b.valider();
        setEnCours(false);
        if (res.erreur) { toast.error(res.erreur); return; }
        toast.success(`Facture ${res.numero} validée`);
        onChangement();
        onFermer();
      },
    });
  }

  const fermer = () => {
    if (edition && modifiee) {
      setConfirmation({
        titre: 'Abandonner vos modifications ?', message: 'Les lignes modifiées ne seront pas enregistrées.', libelle: 'Abandonner',
        action: async () => { onFermer(); },
      });
      return;
    }
    onFermer();
  };

  const majLigne = (cle: string, champs: Partial<LigneEdition>) =>
    setEdition(e => e?.map(l => (l.cle === cle ? { ...l, ...champs } : l)) ?? null);
  const champ = 'h-10 w-full border border-[#7C8DA0] rounded-xl px-3 text-sm text-dark bg-white focus:outline-none focus:border-primary';
  const destinataire = f ? destinataireApercu(f) : null;
  const emetteur = b.nomEmetteur;

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-2 sm:p-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-black/40" onClick={fermer}>
      <div role="dialog" aria-modal="true" aria-labelledby="fenetre-brouillon-titre" data-testid="fenetre-brouillon"
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-[20px] shadow-2xl flex flex-col"
        onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape' && !confirmation) fermer(); }}>

        <div className="sticky top-0 z-10 bg-white border-b border-[#E2EEEE] px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="fenetre-brouillon-titre" ref={titre} tabIndex={-1} className="m-0 text-base font-extrabold text-dark outline-none truncate">
              Facture de {nom}
            </h2>
            <p className="m-0 text-xs text-[#5A6B7A] first-letter:uppercase">
              {f ? libellePeriode(f.periode) : ''}{edition ? ' · modification' : brouillon ? ' · aperçu avant validation' : ''}
            </p>
          </div>
          <button type="button" onClick={fermer} aria-label="Fermer" className="h-9 w-9 shrink-0 grid place-items-center rounded-lg text-[#5A6B7A] hover:bg-[#F5F9FB]">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-4 flex flex-col gap-3">
          {b.chargement && !f && <p className="m-0 text-sm text-[#5A6B7A]">Chargement…</p>}
          {b.erreur && <p role="alert" className="m-0 rounded-xl bg-[#FEF0EF] p-3 text-sm text-[#B42318]">{b.erreur}</p>}

          {f && !brouillon && (
            <p role="status" className="m-0 rounded-xl bg-[#F2F6F8] p-3 text-sm text-[#3D4C5A]">
              Cette facture est déjà validée : elle ne se modifie plus. Un avoir permet de la corriger, depuis « Factures validées ».
            </p>
          )}

          {f && brouillon && f.modifieeLe && (
            <div data-testid="bandeau-modifiee" className="rounded-xl bg-[#EAF2FA] p-3 text-sm text-[#1A5F9E] flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="flex-1">
                <strong>Modifiée à la main</strong> {quandModifiee(f.modifieeLe)}. Elle ne suit plus les séances de l'agenda.
              </span>
              {!edition && (
                <button type="button" onClick={retablir} disabled={enCours} data-testid="retablir-automatique"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-[#BFD6EC] text-[13px] font-semibold text-[#1A5F9E] disabled:opacity-50">
                  <RotateCcw size={14} aria-hidden="true" />Revenir au calcul automatique
                </button>
              )}
            </div>
          )}
          {f && brouillon && f.seancesChangeesLe && (
            <div role="alert" data-testid="alerte-seances-changees" className="rounded-xl bg-[#FEF5E7] p-3 text-sm text-[#8A5300] flex gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Des séances ou des tarifs de ce mois ont changé depuis votre modification (séance ajoutée, annulée, déplacée, tarif corrigé…).
                Vérifiez les lignes, ou revenez au calcul automatique.
              </span>
            </div>
          )}

          {f && !edition && brouillon && payeurOuvert && f.contratId && (
            <SectionPayeurContrat contratId={f.contratId} enEdition onFin={enregistre => {
              setPayeurOuvert(false);
              if (enregistre) { b.recharger(); onChangement(); }
            }} />
          )}
          {f && !edition && !payeurOuvert && destinataire && (
            // Aperçu « papier » : ce que le PDF imprimera, sans numéro tant que la facture n'est pas validée.
            <article data-testid="apercu-facture" className="relative rounded-2xl border border-[#E2EEEE] bg-white p-4 sm:p-6 shadow-sm overflow-hidden">
              {brouillon && (
                <span aria-hidden="true" className="pointer-events-none select-none absolute inset-0 grid place-items-center text-[56px] sm:text-[80px] font-black text-[#147A64]/[0.06] -rotate-12">
                  APERÇU
                </span>
              )}
              <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wide text-[#5A6B7A]">Émetteur</div>
                  <div className="font-bold text-dark">
                    {[emetteur?.prenom, emetteur?.nom].filter(Boolean).join(' ') || 'Votre nom'}{profil?.formeJuridique === 'ei' ? ' EI' : ''}
                  </div>
                  {[profil?.facturationAdresseRue ?? profil?.adresseRue,
                    [profil?.facturationCodePostal ?? profil?.adresseCodePostal, profil?.facturationVille ?? profil?.adresseVille].filter(Boolean).join(' ')]
                    .filter(Boolean).map(x => <div key={x as string} className="text-[#3D4C5A]">{x}</div>)}
                  {emetteur?.siret && <div className="text-[#3D4C5A]">SIRET {emetteur.siret}</div>}
                </div>
                <div className="sm:text-right">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-[#5A6B7A]">Destinataire</div>
                  <div className="font-bold text-dark">{destinataire.nom}</div>
                  {destinataire.adresse.map(x => <div key={x} className="text-[#3D4C5A]">{x}</div>)}
                  {destinataire.adresse.length === 0 && <div className="text-[#B42318]">Adresse manquante</div>}
                  {brouillon && f.contratId && !payeurOuvert && (
                    <button type="button" onClick={() => setPayeurOuvert(true)} data-testid="changer-payeur" className="mt-1 min-h-9 text-[13px] font-semibold text-[#147A64] underline">Changer qui paie</button>
                  )}
                </div>
              </div>
              <div className="relative mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E2EEEE] pt-3">
                <div className="text-sm font-extrabold text-dark">
                  Facture {brouillon ? <span className="font-semibold text-[#5A6B7A]">· numéro attribué à la validation</span> : null}
                </div>
                <div className="text-xs text-[#5A6B7A] first-letter:uppercase">Prestations de {libellePeriode(f.periode)}</div>
              </div>
              {intituleFacture(f.lignes, f.periode) && (
                <p className="relative mt-3 mb-0 text-[13px] font-semibold text-dark">{intituleFacture(f.lignes, f.periode)}</p>
              )}
              {/* Toujours le détail ici (retour de Pierre du 2026-12-05) : c'est ce qu'il contrôle avant de valider. */}
              <ul className="relative mt-2 mb-0 p-0 list-none divide-y divide-[#F2F6F8]">
                {f.lignes.map(l => {
                  const seanceId = l.seanceId ?? null;
                  return (
                    <li key={l.id} data-testid="ligne-apercu" className="flex items-start justify-between gap-3 py-2 text-[13px]">
                      <div className="min-w-0">
                        <div className="text-dark">{l.libelle}</div>
                        <div className="text-xs text-[#7C8DA0]">{String(l.quantite).replace('.', ',')} × {formaterEuro(l.prixUnitaire)} HT</div>
                        {brouillon && !f.modifieeLe && seanceId && (
                          <button type="button" onClick={() => seanceNonRealisee(seanceId, l.libelle)} disabled={enCours}
                            className="mt-0.5 text-xs font-semibold text-[#147A64] hover:underline disabled:opacity-50" data-testid="seance-non-realisee">
                            Cette séance n'a pas eu lieu ?
                          </button>
                        )}
                      </div>
                      <div className="font-semibold text-dark tabular-nums whitespace-nowrap">{formaterEuro(l.montant)}</div>
                    </li>
                  );
                })}
              </ul>
              <dl className="relative mt-3 mb-0 pt-3 border-t border-[#E2EEEE] text-[13px] flex flex-col gap-1 sm:ml-auto sm:w-72">
                <LignesRemise remise={remisesDeLignes(f.lignes)} net={f.totalHt} />
                <div className="flex justify-between"><dt className="text-[#5A6B7A]">Total HT</dt><dd className="m-0 tabular-nums">{formaterEuro(f.totalHt)}</dd></div>
                <div className="flex justify-between"><dt className="text-[#5A6B7A]">{libelleTva(profil, f.montantTva)}</dt><dd className="m-0 tabular-nums">{formaterEuro(f.montantTva)}</dd></div>
                <div className="flex justify-between font-extrabold text-dark text-sm"><dt>Total TTC</dt><dd className="m-0 tabular-nums" data-testid="apercu-total">{formaterEuro(f.total)}</dd></div>
              </dl>
            </article>
          )}

          {f && !edition && !payeurOuvert && brouillon && (
            // Présentation du PDF, pour CE contrat : ce que le bénéficiaire recevra.
            <div data-testid="presentation-pdf" className="rounded-xl bg-[#F5F9FB] border border-[#E2EEEE] p-3 flex flex-col gap-2 text-[13px] text-[#3D4C5A]">
              <div className="flex items-start gap-2">
                <Info size={15} className="shrink-0 mt-0.5 text-[#5A6B7A]" aria-hidden="true" />
                {presentation === 'globale' ? (
                  <span>
                    Sur le PDF, ces lignes seront <strong>regroupées en une seule</strong> :
                    {' '}« {lignesAffichees(f.lignes, 'globale', f.periode)[0]?.libelle} ».
                  </span>
                ) : (
                  <span>Sur le PDF, <strong>chaque séance figure sur sa ligne</strong>, comme ci-dessus.</span>
                )}
              </div>
              <div role="radiogroup" aria-label="Présentation du PDF pour ce contrat" className="flex flex-wrap gap-1.5">
                {(['detaillee', 'globale'] as const).map(p => (
                  <button key={p} type="button" role="radio" aria-checked={presentation === p} disabled={enCours}
                    onClick={() => void choisirPresentation(p)} data-testid={`presentation-${p}`}
                    className={`h-9 px-3 rounded-lg text-[13px] font-semibold border disabled:opacity-50 ${presentation === p
                      ? 'bg-[#147A64] border-[#147A64] text-white' : 'bg-white border-[#D5E4E6] text-dark hover:bg-[#F5F9FB]'}`}>
                    {p === 'detaillee' ? 'Détail des séances' : 'Une ligne regroupée'}
                  </button>
                ))}
              </div>
              <span className="text-xs text-[#5A6B7A]">Réglage de ce contrat. Le réglage par défaut est dans Paramètres › Facturation.</span>
            </div>
          )}

          {f && edition && totaux && (
            <section aria-label="Lignes de la facture" className="flex flex-col gap-3" data-testid="edition-facture">
              <p className="m-0 text-[13px] text-[#3D4C5A]">
                Corrigez le libellé, la quantité (par exemple 0,5 pour une heure sur deux) ou le prix, ajoutez ou retirez une ligne.
                Une fois enregistrée, la facture ne suivra plus les séances de l'agenda.
              </p>
              {tentative && controle?.global && <p role="alert" className="m-0 text-sm text-[#B42318]">{controle.global}</p>}
              <ul className="m-0 p-0 list-none flex flex-col gap-2">
                {edition.map((l, i) => {
                  const erreur = tentative ? controle?.erreurs[l.cle] : undefined;
                  const montant = montantEdition(l);
                  return (
                    <li key={l.cle} data-testid="ligne-edition" className={`rounded-xl border p-3 ${erreur ? 'border-[#F3B7B2] bg-[#FEF0EF]/40' : 'border-[#E2EEEE] bg-[#F9FBFC]'}`}>
                      <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_88px_110px_124px] gap-2 items-end">
                        <label className="col-span-2 sm:col-span-1 flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A]">Libellé
                          <input value={l.libelle} maxLength={300} onChange={e => majLigne(l.cle, { libelle: e.target.value })} className={champ}
                            data-testid={`libelle-${i}`} />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A]">Quantité
                          <input inputMode="decimal" value={l.quantite} onChange={e => majLigne(l.cle, { quantite: e.target.value })} className={champ}
                            data-testid={`quantite-${i}`} />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold text-[#5A6B7A]">Prix unitaire HT
                          <input inputMode="decimal" value={l.prixUnitaire} onChange={e => majLigne(l.cle, { prixUnitaire: e.target.value })} className={champ}
                            data-testid={`prix-${i}`} />
                        </label>
                        <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:justify-end gap-2 h-10">
                          <span className="text-sm font-bold tabular-nums text-dark">{montant === null ? '—' : formaterEuro(montant)}</span>
                          <button type="button" onClick={() => setEdition(e => e?.filter(x => x.cle !== l.cle) ?? null)}
                            aria-label={`Retirer la ligne ${l.libelle || i + 1}`} data-testid={`retirer-${i}`}
                            className="h-9 w-9 grid place-items-center rounded-lg text-[#B42318] hover:bg-[#FEF0EF]">
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {erreur && <p role="alert" className="m-0 mt-1 text-xs text-[#B42318]">{erreur}</p>}
                    </li>
                  );
                })}
              </ul>
              {f.lignes.some(o => o.seanceId && !edition.some(l => l.id === o.id)) && (
                <p className="m-0 text-xs text-[#8A5300]">
                  Une séance retirée reste « réalisée » dans l'agenda mais n'est facturée nulle part ce mois-ci. Si elle n'a pas eu lieu,
                  annulez-la plutôt dans l'agenda.
                </p>
              )}
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => setEdition(e => [...(e ?? []), ligneLibre()])} data-testid="ajouter-ligne"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[13px] font-semibold text-[#147A64] hover:bg-[#E6F5F1]">
                  <Plus size={15} aria-hidden="true" />Ajouter une ligne
                </button>
                {!remiseOuverte && (
                  <button type="button" onClick={() => setRemiseOuverte(true)} data-testid="ouvrir-remise"
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[13px] font-semibold text-[#147A64] hover:bg-[#E6F5F1]">
                    <BadgePercent size={15} aria-hidden="true" />Appliquer une remise
                  </button>
                )}
              </div>
              {remiseOuverte && (
                <PanneauRemise lignes={edition} regroupee={presentation === 'globale'} onFermer={() => setRemiseOuverte(false)}
                  onAppliquer={(lignes, remise) => {
                    setEdition(lignes);
                    setRemiseOuverte(false);
                    toast.success(`Remise de ${formaterEuro(remise)} appliquée : enregistrez pour la garder.`);
                  }} />
              )}
              <dl className="m-0 pt-3 border-t border-[#E2EEEE] text-[13px] flex flex-col gap-1 sm:ml-auto sm:w-72">
                <LignesRemise remise={remisesDeLignes(edition)} net={totaux.ht} />
                <div className="flex justify-between"><dt className="text-[#5A6B7A]">Total HT</dt><dd className="m-0 tabular-nums">{formaterEuro(totaux.ht)}</dd></div>
                <div className="flex justify-between"><dt className="text-[#5A6B7A]">{libelleTva(profil, totaux.tva)}</dt><dd className="m-0 tabular-nums">{formaterEuro(totaux.tva)}</dd></div>
                <div className="flex justify-between font-extrabold text-dark text-sm"><dt>Total TTC</dt><dd className="m-0 tabular-nums" data-testid="edition-total">{formaterEuro(totaux.ttc)}</dd></div>
              </dl>
            </section>
          )}
        </div>

        {/* Payeur en cours de choix : pas de validation avant sa réponse, elle partirait à l'ancien destinataire. */}
        {f && brouillon && !payeurOuvert && (
          <div className="sticky bottom-0 bg-white border-t border-[#E2EEEE] px-4 sm:px-5 py-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            {edition ? (
              <>
                <button type="button" onClick={() => { setEdition(null); setTentative(false); setRemiseOuverte(false); }} disabled={enCours}
                  className="h-11 px-4 rounded-xl text-sm font-semibold text-dark border border-[#E2EEEE] hover:bg-[#F5F9FB]">Annuler</button>
                <button type="button" onClick={() => void enregistrer()} disabled={enCours || !modifiee} data-testid="enregistrer-facture"
                  className="h-11 px-5 rounded-xl bg-[#147A64] text-white text-sm font-bold hover:bg-[#0F6E56] disabled:opacity-50 inline-flex items-center justify-center gap-2">
                  <Check size={16} aria-hidden="true" />Enregistrer
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={supprimer} disabled={enCours} data-testid="supprimer-brouillon"
                  className="sm:mr-auto h-11 px-4 rounded-xl text-sm font-bold text-[#B42318] hover:bg-[#FEF0EF] inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  <Trash2 size={15} aria-hidden="true" />Supprimer ce brouillon
                </button>
                <button type="button" onClick={() => setEdition(versEdition(f.lignes))} disabled={enCours} data-testid="modifier-facture"
                  className="h-11 px-4 rounded-xl border border-[#E2EEEE] bg-white text-sm font-bold text-dark hover:bg-[#F5F9FB] inline-flex items-center justify-center gap-2">
                  <Pencil size={15} aria-hidden="true" className="text-[#147A64]" />Modifier les lignes
                </button>
                {validationPossible && (validable ? (
                  <button type="button" onClick={valider} disabled={enCours} data-testid="valider-depuis-apercu"
                    className="h-11 px-5 rounded-xl bg-[#147A64] text-white text-sm font-bold hover:bg-[#0F6E56] disabled:opacity-50 inline-flex items-center justify-center gap-2">
                    <Check size={16} aria-hidden="true" />Valider la facture
                  </button>
                ) : (
                  <span className="self-center text-xs text-[#5A6B7A]">Validable une fois le mois terminé</span>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {confirmation && (
        <div onClick={e => e.stopPropagation()}>
          <DialogueConfirmation titre={confirmation.titre} message={confirmation.message} libelleConfirmer={confirmation.libelle} enCours={enCours}
            onConfirmer={() => void confirmation.action().then(() => setConfirmation(null))} onAnnuler={() => setConfirmation(null)} />
        </div>
      )}
    </div>
  );
}

/** « Avant remise / Remise » au-dessus des totaux, quand les lignes portent une remise (remiseFacture.ts). */
function LignesRemise({ remise, net }: { remise: number; net: number }) {
  if (remise <= 0) return null;
  return (
    <>
      <div className="flex justify-between" data-testid="avant-remise"><dt className="text-[#5A6B7A]">Avant remise</dt><dd className="m-0 tabular-nums">{formaterEuro(net + remise)}</dd></div>
      <div className="flex justify-between text-[#147A64]" data-testid="total-remise"><dt>Remise</dt><dd className="m-0 tabular-nums">−{formaterEuro(remise)}</dd></div>
    </>
  );
}
