import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Activity, Banknote, CalendarX2, CheckCircle2, FileText, Hourglass, Sparkles, Wallet, Zap } from 'lucide-react';
import { DialogueConfirmation } from '../../components/ui/DialogueConfirmation';
import { FenetreBrouillon } from '../../components/factures/FenetreBrouillon';
import { useReleveMois } from '../../hooks/useReleveMois';
import { dePrenom } from '../../lib/elision';
import { ajouterMois, libelleMois } from '../../lib/chiffreAffaires';
import { formaterEuro } from '../../lib/facturesAValider';
import {
  aFacturerDuMois, actionPrincipale, etatLigne, moisTermine, montantLigne, moyenParDefaut, totaux,
  type LigneReleve, type MoyenReglement,
} from '../../lib/releveMois';
import { useAvantDeFacturer } from '../../hooks/useAvantDeFacturer';
import { AvantDeFacturer } from './AvantDeFacturer';
import { CarteCoursCollectifs } from './CarteCoursCollectifs';
import { CarteFacturesEnDouble } from './CarteFacturesEnDouble';
import { facturesEnDouble, type FacturesEnDouble } from '../../lib/facturesEnDouble';
import { correspondAuFiltre, cleStructure, filtresPayeur, structuresACompleter } from '../../lib/payeurDuMois';
import { FiltresPayeur } from './FiltresPayeur';
import { CarteBlocages } from './CarteBlocages';
import { EtapesMois } from './EtapesMois';
import { Bandeau, ChiffreCle, TitreSection, Tuile } from './Elements';
import { BOUTON_PRINCIPAL, BOUTON_SECONDAIRE } from './styles';
import { FenetreReglement } from './FenetreReglement';
import { LigneContrat } from './LigneContrat';

// Onglet « Mon mois » de l'écran unique « Facturation » (2026-12-03). Une seule question : qu'est-ce qu'il
// me reste à faire ce mois-ci ? Dans l'ordre : ce qui bloque (réglé sur place), le mois prêt à facturer en
// un geste (« Tout facturer »), puis une ligne par contrat avec SON geste suivant (valider, marquer facturé,
// envoyer, marquer réglé). Réponses de Pierre du 2026-12-03 : la séance est la seule saisie, Horizon
// prépare, le professionnel valide, sans doublon (la base refuse une double facturation).
// Demande de Pierre du 2026-12-05 (« un peu trop automatique ») : « Vérifier et valider » ouvre d'abord
// l'aperçu du brouillon (FenetreBrouillon), où il la relit, la corrige au besoin, puis la valide.

export function OngletMois({ mois, moisCourant, aujourdhui, onMois }: { mois: string; moisCourant: string; aujourdhui: string; onMois: (mois: string) => void }) {
  const r = useReleveMois(mois);
  const avant = useAvantDeFacturer(mois);
  const [refus, setRefus] = useState<{ mois: string; lignes: string[] } | null>(null);
  const { lignes, payeurs, aConfirmer, nomDe, chargement, erreur } = r;
  // ?structure=<id> : la fiche d'une structure mène droit à ses factures.
  const [params] = useSearchParams();
  const [filtre, setFiltre] = useState<string | null>(() => { const s = params.get('structure'); return s ? cleStructure(s) : null; });
  const [enCours, setEnCours] = useState(false);
  const [reglement, setReglement] = useState<string[] | null>(null);
  const [confirmation, setConfirmation] = useState<{ titre: string; message: string; libelle: string; action: () => Promise<void> } | null>(null);
  const [apercu, setApercu] = useState<{ factureId: string; nom: string } | null>(null);

  const termine = moisTermine(mois, moisCourant);
  const etats = useMemo(() => new Map(lignes.map(l => [l.contratId, etatLigne(l)])), [lignes]);
  const etatDe = (l: LigneReleve) => etats.get(l.contratId) ?? 'a_facturer';
  const t = useMemo(() => totaux(lignes), [lignes]);
  const aFacturer = useMemo(() => aFacturerDuMois(lignes), [lignes]);
  const enAttente = lignes.filter(l => etatDe(l) === 'facture');
  const sansTarif = lignes.filter(l => etatDe(l) === 'bloque');
  const triees = [...lignes].sort((a, b) => nomDe(a.participantId).localeCompare(nomDe(b.participantId), 'fr'));
  // Annoncées dès qu'elles existent (31/12/2026 : Pierre les voyait sans explication), regroupées une fois le mois fini.
  const doubles = facturesEnDouble(lignes);
  const filtres = useMemo(() => filtresPayeur(lignes, payeurs), [lignes, payeurs]);
  // Un filtre qui n'existe pas ce mois-ci ne cache rien.
  const filtreActif = filtres.some(f => f.cle === filtre) ? filtre : null;
  const affichees = triees.filter(l => correspondAuFiltre(l, payeurs, filtreActif));
  const structuresIncompletes = termine ? structuresACompleter(lignes, payeurs) : [];
  const parStructure = (l: LigneReleve) => payeurs.get(l.contratId)?.type === 'structure';
  const actionDe = (l: LigneReleve) => actionPrincipale(l, etatDe(l), termine, parStructure(l));
  const nbAEnvoyer = lignes.filter(l => actionDe(l) === 'envoyer').length;
  const nbAFacturer = aFacturer.aValider.length + aFacturer.aMarquer.length;
  // Lignes que « Tout facturer » laisse de côté : sans tarif, ou dont les séances sont encore à confirmer.
  const nbBloques = lignes.filter(l => ['bloque', 'a_confirmer'].includes(etatDe(l))).length;

  async function avec(action: () => Promise<{ erreur?: string }>, succes: string): Promise<boolean> {
    setEnCours(true);
    const res = await action();
    setEnCours(false);
    if (res.erreur) { toast.error(res.erreur); return false; }
    if (succes) toast.success(succes);
    return true;
  }

  async function regrouper(d: FacturesEnDouble) {
    setEnCours(true);
    const plan = await r.preparerRegroupement(d);
    setEnCours(false);
    if ('erreur' in plan) { toast.error(plan.erreur); return; }
    const total = d.lignes.reduce((s, l) => s + montantLigne(l), 0);
    setConfirmation({
      titre: `Une seule facture pour ${nomDe(d.participantId)} ?`,
      message: `Les ${pluriel(plan.nbSeances, 'séance')} ${dePrenom(libelleMois(mois))} sont gardées : une facture de ${formaterEuro(total)}, le même total qu'aujourd'hui. ${d.lignes.filter(l => r.enCoursIds.has(l.contratId)).length > 1
        ? 'Ses deux contrats sont encore en cours : terminez ensuite celui qui ne sert plus, sinon il y aura de nouveau deux factures.'
        : 'Rien d’autre à faire : ne terminez pas le contrat en cours.'}`,
      libelle: 'Regrouper',
      action: async () => {
        if (await avec(() => r.regrouper(plan), 'Une seule facture pour ce mois')) void avant.rafraichir();
      },
    });
  }

  function toutFacturer() {
    const { aValider, aMarquer, total } = aFacturer;
    const aRevoir = lignes.filter(l => etatDe(l) === 'a_valider' && l.facture?.aRevoir).length;
    const parties = [
      aValider.length ? `${aValider.length} facture${aValider.length > 1 ? 's' : ''} Horizon validée${aValider.length > 1 ? 's' : ''} (numéro définitif)` : '',
      aMarquer.length ? `${aMarquer.length} marquée${aMarquer.length > 1 ? 's' : ''} facturée${aMarquer.length > 1 ? 's' : ''} dans votre autre logiciel` : '',
    ].filter(Boolean);
    setConfirmation({
      titre: `Facturer ${libelleMois(mois)} : ${formaterEuro(total)}`,
      message: `${parties.join(' et ')}. Les lignes bloquées ne sont pas concernées.${doubles.length > 0 ? ` ${pluriel(doubles.length, 'personne')} ${doubles.length > 1 ? 'auront' : 'aura'} plusieurs factures.` : ''}${aRevoir > 0
        ? ` ${aRevoir > 1 ? `${aRevoir} factures modifiées à la main sont` : '1 facture modifiée à la main est'} à relire d'abord (« Vérifier et valider »).`
        : ''}`,
      libelle: 'Tout facturer',
      action: async () => {
        setEnCours(true);
        const a = await r.marquerFacture(aMarquer);
        // Une facture refusée n'arrête pas les autres ; la raison de chacune reste à l'écran.
        const bilan = await r.validerHorizon(aValider);
        setEnCours(false);
        void avant.rafraichir();
        const nomDeFacture = (id: string) => nomDe(aValider.find(l => l.facture?.id === id)?.participantId ?? '');
        const refusees = [
          ...(a.erreur ? [`Autre logiciel : ${a.erreur}`] : []),
          ...bilan.erreurs.map(e => bilan.interrompue ? e.message : `${nomDeFacture(e.id)} : ${e.message}`),
        ];
        setRefus(refusees.length > 0 ? { mois, lignes: refusees } : null);
        const faites = bilan.validees.length + (a.erreur ? 0 : aMarquer.length);
        if (refusees.length === 0) toast.success(`${libelleMois(mois)} facturé`);
        else if (faites > 0) toast.warning(`${faites} sur ${aValider.length + aMarquer.length} facturés : voir ce qui reste à corriger`);
        else toast.error('Rien n’a été facturé : voir ce qui reste à corriger');
      },
    });
  }

  function agir(l: LigneReleve) {
    const action = actionDe(l);
    if (action === 'valider') {
      // Relire avant de valider : l'aperçu porte le bouton « Valider la facture » et sa confirmation.
      if (l.facture) setApercu({ factureId: l.facture.id, nom: nomDe(l.participantId) });
    } else if (action === 'marquer_facture') {
      void avec(() => r.marquerFacture([l]), 'Marqué facturé');
    } else if (action === 'envoyer') {
      envoyer(l);
    } else if (action === 'regler') {
      setReglement([l.contratId]);
    }
  }

  // Envoi par e-mail, désormais en option et confirmé (retour de Pierre du 2026-12-05) : un bénéficiaire qui
  // reçoit déjà sa facture par l'Urssaf ne doit pas en recevoir une seconde par erreur.
  function envoyer(l: LigneReleve) {
    const p = payeurs.get(l.contratId);
    const autre = p && p.type !== 'beneficiaire' ? p : null;
    setConfirmation({
      titre: `Envoyer la facture à ${autre?.nom ?? nomDe(l.participantId)} ?`,
      message: `${autre ? `Séances de ${nomDe(l.participantId)}. ` : ''}Un e-mail part avec un lien vers la facture (valable 30 jours).${autre?.type === 'structure' ? '' : ' Inutile si elle arrive déjà par l\'Urssaf ou par votre autre logiciel.'}`,
      libelle: 'Envoyer',
      action: async () => {
        setEnCours(true);
        const res = await r.envoyer(l);
        setEnCours(false);
        if (res.erreur) toast.error(res.erreur); else toast.success(`Envoyée à ${res.destinataire} (lien valable 30 jours)`);
      },
    });
  }

  async function copier(l: LigneReleve) {
    const res = await r.texteAColler(l);
    if (!('texte' in res)) { toast.error(res.erreur ?? 'Lecture impossible'); return; }
    try { await navigator.clipboard.writeText(res.texte); } catch { toast.error('Copie refusée par le navigateur'); return; }
    // Le texte est recalculé depuis les séances : s'il diffère du relevé, mieux vaut le dire que coller faux.
    if (res.sansTarif > 0 || (l.montantCalcule !== null && Math.abs(res.total - l.montantCalcule) > 0.005)) {
      toast.warning(`Copié, mais à vérifier : ${formaterEuro(res.total)} au lieu de ${formaterEuro(l.montantCalcule ?? 0)}`);
    } else {
      toast.success(`Copié (${formaterEuro(res.total)}) : collez-le dans votre logiciel de facturation.`);
    }
  }

  const moyenPropose: MoyenReglement = moyenParDefaut(
    lignes.find(l => reglement?.includes(l.contratId)) ?? enAttente[0] ?? { reglement: 'facture_externe', sap: false });
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

  return (
    <div className="flex flex-col gap-4">
      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Impossible de charger le mois : {erreur}</div>}

      {!chargement && (
        <Bandeau testid="etat-du-mois" icone={Sparkles} surtitre={`Votre mois ${dePrenom(libelleMois(mois))}`}
          titre={!termine ? (
            <>Mois en cours : {formaterEuro(t.realise)} réalisés à ce jour.<span className="block text-[15px] font-normal text-[#3D4C5A] mt-1">
              La facturation s'ouvre le 1er {libelleMois(ajouterMois(mois, 1)).replace(/ \d+$/, '')}, une fois toutes les séances passées.</span></>
          ) : lignes.length === 0 ? (
            <>Aucune séance individuelle réalisée ce mois-là.</>
          ) : nbAFacturer > 0 ? (
            <>Votre mois est prêt : {pluriel(new Set([...aFacturer.aValider, ...aFacturer.aMarquer].map(l => l.participantId)).size, 'bénéficiaire')} à facturer, {formaterEuro(aFacturer.total)}.
              <span className="block text-[15px] font-normal text-[#3D4C5A] mt-1">
                Un clic facture tout le mois, ou ligne par ligne plus bas.
                {nbBloques > 0 && <> {nbBloques > 1 ? `${nbBloques} autres seront facturés` : '1 autre sera facturé'} une fois l'encadré orange réglé.</>}
              </span></>
          ) : (
            <span className="inline-flex items-center gap-2"><CheckCircle2 size={20} className="text-[#147A64] shrink-0" aria-hidden="true" />
              Tout {libelleMois(mois)} est facturé.{nbAEnvoyer > 0 && <span className="font-normal text-[#3D4C5A]"> {pluriel(nbAEnvoyer, 'facture')} à envoyer à une structure.</span>}{enAttente.length > 0 && <span className="font-normal text-[#3D4C5A]"> {enAttente.length} en attente de règlement.</span>}</span>
          )}
          action={termine && nbAFacturer > 0 ? (
            <button type="button" onClick={toutFacturer} disabled={enCours} data-testid="tout-facturer" className={`${BOUTON_PRINCIPAL} w-full lg:w-auto`}>
              <Zap size={16} aria-hidden="true" />Tout facturer ({nbAFacturer})
            </button>
          ) : undefined}>
          {termine && lignes.length > 0 && (
            <EtapesMois faites={[aConfirmer.length === 0 && r.horsFacture.length === 0 && sansTarif.length === 0 && avant.sansAdresse.length === 0 && structuresIncompletes.length === 0, nbAFacturer === 0, nbAFacturer === 0 && enAttente.length === 0]} />
          )}
        </Bandeau>
      )}

      <AvantDeFacturer etat={avant} facturable={termine && aFacturer.aValider.length > 0} onMois={onMois} />
      {refus?.mois === mois && (
        <div role="alert" data-testid="factures-refusees" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">
          <strong>Pas encore facturé :</strong>
          <ul className="m-0 mt-1 pl-5 list-disc">{refus.lignes.map(l => <li key={l}>{l}</li>)}</ul>
        </div>
      )}

      <CarteBlocages seances={aConfirmer} horsFacture={r.horsFacture} onRattacher={(id, contratId) => void avec(() => r.rattacher(id, contratId), 'Séance rattachée : elle entre dans la facture du mois')}
        sansTarif={sansTarif} sansAdresse={termine ? avant.sansAdresse : []} structuresIncompletes={structuresIncompletes} nomDe={nomDe} enCours={enCours}
        onConfirmer={(id, statut) => void avec(() => r.confirmer(id, statut), statut === 'realisee' ? 'Séance confirmée' : 'Séance annulée')} />

      <CarteFacturesEnDouble doubles={doubles} ouvertLe={termine ? null : `1er ${libelleMois(ajouterMois(mois, 1)).replace(/ \d+$/, '')}`} nomDe={nomDe} enCours={enCours} onRegrouper={d => void regrouper(d)} />

      <TitreSection detail={`${pluriel(t.nbSeances, 'séance')} réalisée${t.nbSeances > 1 ? 's' : ''}`}>En chiffres</TitreSection>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="totaux-mois">
        <ChiffreCle libelle="Réalisé" valeur={formaterEuro(t.realise)} icone={Activity} ton="vert" chargement={chargement}
          detail={`dont services à la personne ${formaterEuro(t.realiseSap)}${t.realiseCesu > 0 ? `, CESU ${formaterEuro(t.realiseCesu)}` : ''}`} />
        <ChiffreCle libelle="Facturé" valeur={formaterEuro(t.facture)} icone={FileText} ton="neutre" chargement={chargement}
          detail={t.cesu > 0 ? `CESU à part : ${formaterEuro(t.cesu)}` : 'dans Horizon ou ailleurs'} />
        <ChiffreCle libelle="Encaissé" valeur={formaterEuro(t.encaisse)} icone={Wallet} ton="vert" couleurValeur="#147A64" chargement={chargement}
          detail="règlements reçus" />
        <ChiffreCle libelle="En attente" valeur={formaterEuro(t.enAttente)} icone={Hourglass} ton="orange" couleurValeur={t.enAttente > 0 ? '#8A5300' : undefined} chargement={chargement}
          detail="facturé, pas encore réglé" />
      </div>

      <TitreSection id="beneficiaires-titre" detail={lignes.length ? `${pluriel(lignes.length, 'contrat')} · un bouton par ligne : l'étape suivante` : undefined}
        action={enAttente.length > 0 ? (
          <button type="button" onClick={() => setReglement([])} data-testid="ouvrir-reglement" className={BOUTON_SECONDAIRE}>
            <Banknote size={16} aria-hidden="true" className="text-[#147A64]" />J'ai reçu un virement
          </button>
        ) : undefined}>
        Bénéficiaires du mois
      </TitreSection>
      <FiltresPayeur filtres={filtres} total={lignes.length} actif={filtreActif} onChoisir={setFiltre} />
      {!chargement && r.aDesStructures && lignes.length > 0 && ![...payeurs.values()].some(p => p.type === 'structure') && (
        <p className="m-0 px-1 text-[13px] text-[#3D4C5A]" data-testid="aide-structure">
          Une structure paie pour quelqu’un ? <Link to="/structures" className="font-bold text-[#147A64] underline">Ouvrez sa fiche</Link> et indiquez pour qui : ses factures arriveront ici.
        </p>
      )}
      <section aria-labelledby="beneficiaires-titre" className="bg-white rounded-[20px] border border-[#E2EEEE] shadow-sm px-3 sm:px-5 py-1">
        {chargement ? (
          <ul className="m-0 p-0 list-none" aria-label="Chargement">
            {[0, 1, 2].map(i => (
              <li key={i} className="flex items-center gap-3 py-4 border-b border-[#E2EEEE] last:border-b-0">
                <span className="w-10 h-10 rounded-full bg-[#F2F6F8] animate-pulse" />
                <span className="flex-1 h-4 max-w-[220px] rounded bg-[#F2F6F8] animate-pulse" />
              </li>
            ))}
          </ul>
        ) : lignes.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-2 py-10">
            <Tuile icone={CalendarX2} ton="neutre" />
            <p className="m-0 text-sm font-semibold text-[#1A2332]">Aucune séance réalisée en {libelleMois(mois)}.</p>
            <p className="m-0 text-[13px] text-[#5A6B7A]">Les séances apparaissent ici dès qu'elles sont marquées réalisées dans l'agenda.</p>
          </div>
        ) : (
          <ul className="m-0 p-0 list-none">
            {affichees.map(l => {
              const etat = etatDe(l);
              return (
                <LigneContrat key={l.contratId} ligne={l} etat={etat} nom={nomDe(l.participantId)} payeur={payeurs.get(l.contratId)} action={actionDe(l)} enCours={enCours}
                  onAgir={() => agir(l)} onRegler={() => setReglement([l.contratId])} onCopier={() => void copier(l)}
                  onApercu={() => { if (l.facture) setApercu({ factureId: l.facture.id, nom: nomDe(l.participantId) }); }}
                  onRestaurer={() => void avec(() => r.restaurer(l), 'Facture rétablie')}
                  onEnvoyer={() => envoyer(l)}
                  onModifier={champs => avec(() => r.modifier(l, champs), 'Facturation corrigée')}
                  onAnnulerFacturation={() => void avec(() => r.annulerFacturation(l), '« Facturé » annulé')}
                  onAnnulerReglement={() => void avec(() => r.annulerReglement(l), 'Règlement annulé')} />
              );
            })}
          </ul>
        )}
      </section>
      {enAttente.length > 0 && (
        <p className="m-0 -mt-1 px-1 text-xs text-[#5A6B7A]">
          Un virement regroupe plusieurs factures ? « J'ai reçu un virement » : saisissez son montant, Horizon retrouve lesquelles.
        </p>
      )}

      <CarteCoursCollectifs mois={mois} aujourdhui={aujourdhui} nomDe={nomDe} />

      {reglement && (
        <FenetreReglement enAttente={enAttente} preselection={reglement} moyenPropose={moyenPropose} aujourdhui={aujourdhui}
          nomDe={nomDe} enCours={enCours}
          onValider={(ids, date, moyen) => void (async () => {
            const choix = lignes.filter(l => ids.includes(l.contratId));
            if (await avec(() => r.regler(choix, date, moyen), `${choix.length} règlement${choix.length > 1 ? 's' : ''} enregistré${choix.length > 1 ? 's' : ''}`)) setReglement(null);
          })()}
          onFermer={() => setReglement(null)} />
      )}

      {apercu && (
        <FenetreBrouillon factureId={apercu.factureId} nom={apercu.nom} validationPossible={termine}
          onChangement={() => { r.recharger(); void avant.rafraichir(); setRefus(null); }} onFermer={() => setApercu(null)} />
      )}

      {confirmation && (
        <DialogueConfirmation titre={confirmation.titre} message={confirmation.message} libelleConfirmer={confirmation.libelle} enCours={enCours}
          onConfirmer={() => void confirmation.action().then(() => setConfirmation(null))} onAnnuler={() => setConfirmation(null)} />
      )}
    </div>
  );
}
