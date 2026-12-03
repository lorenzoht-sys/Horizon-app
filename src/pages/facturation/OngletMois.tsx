import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2 } from 'lucide-react';
import { DialogueConfirmation } from '../../components/ui/DialogueConfirmation';
import { useReleveMois } from '../../hooks/useReleveMois';
import { ajouterMois, libelleMois } from '../../lib/chiffreAffaires';
import { formaterEuro } from '../../lib/facturesAValider';
import {
  aFacturerDuMois, actionPrincipale, etatLigne, montantLigne, moisTermine, moyenParDefaut, totaux,
  type LigneReleve, type MoyenReglement,
} from '../../lib/releveMois';
import { CarteBlocages } from './CarteBlocages';
import { EtapesMois } from './EtapesMois';
import { FenetreReglement } from './FenetreReglement';
import { LigneContrat } from './LigneContrat';

// Onglet « Mon mois » de l'écran unique « Facturation » (2026-12-03). Une seule question : qu'est-ce qu'il
// me reste à faire ce mois-ci ? Dans l'ordre : ce qui bloque (réglé sur place), le mois prêt à facturer en
// un geste (« Tout facturer »), puis une ligne par contrat avec SON geste suivant (valider, marquer facturé,
// envoyer, marquer réglé). Réponses de Pierre du 2026-12-03 : la séance est la seule saisie, Horizon
// prépare, le professionnel valide, sans doublon (la base refuse une double facturation).

export function OngletMois({ mois, moisCourant, aujourdhui }: { mois: string; moisCourant: string; aujourdhui: string }) {
  const r = useReleveMois(mois);
  const { lignes, aConfirmer, nomDe, chargement, erreur } = r;
  const [enCours, setEnCours] = useState(false);
  const [reglement, setReglement] = useState<string[] | null>(null);
  const [confirmation, setConfirmation] = useState<{ titre: string; message: string; libelle: string; action: () => Promise<void> } | null>(null);

  const termine = moisTermine(mois, moisCourant);
  const etats = useMemo(() => new Map(lignes.map(l => [l.contratId, etatLigne(l)])), [lignes]);
  const etatDe = (l: LigneReleve) => etats.get(l.contratId) ?? 'a_facturer';
  const t = useMemo(() => totaux(lignes), [lignes]);
  const aFacturer = useMemo(() => aFacturerDuMois(lignes), [lignes]);
  const enAttente = lignes.filter(l => etatDe(l) === 'facture');
  const sansTarif = lignes.filter(l => etatDe(l) === 'bloque');
  const triees = [...lignes].sort((a, b) => nomDe(a.participantId).localeCompare(nomDe(b.participantId), 'fr'));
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

  function toutFacturer() {
    const { aValider, aMarquer, total } = aFacturer;
    const parties = [
      aValider.length ? `${aValider.length} facture${aValider.length > 1 ? 's' : ''} Horizon validée${aValider.length > 1 ? 's' : ''} (numéro définitif)` : '',
      aMarquer.length ? `${aMarquer.length} marquée${aMarquer.length > 1 ? 's' : ''} facturée${aMarquer.length > 1 ? 's' : ''} dans votre autre logiciel` : '',
    ].filter(Boolean);
    setConfirmation({
      titre: `Facturer ${libelleMois(mois)} : ${formaterEuro(total)}`,
      message: `${parties.join(' et ')}. Les lignes bloquées ne sont pas concernées.`,
      libelle: 'Tout facturer',
      action: async () => {
        await avec(async () => {
          const a = await r.marquerFacture(aMarquer);
          if (a.erreur) return a;
          return r.validerHorizon(aValider);
        }, `${libelleMois(mois)} facturé`);
      },
    });
  }

  function agir(l: LigneReleve) {
    const action = actionPrincipale(l, etatDe(l), termine);
    if (action === 'valider') {
      setConfirmation({
        titre: `Valider la facture de ${nomDe(l.participantId)}`,
        message: `${formaterEuro(montantLigne(l))}. La facture reçoit un numéro définitif et ne pourra plus être modifiée, seulement corrigée par un avoir.`,
        libelle: 'Valider',
        action: async () => { await avec(() => r.validerHorizon([l]), 'Facture validée'); },
      });
    } else if (action === 'marquer_facture') {
      void avec(() => r.marquerFacture([l]), 'Marqué facturé');
    } else if (action === 'envoyer') {
      void (async () => {
        setEnCours(true);
        const res = await r.envoyer(l);
        setEnCours(false);
        if (res.erreur) toast.error(res.erreur); else toast.success(`Envoyée à ${res.destinataire} (lien valable 30 jours)`);
      })();
    } else if (action === 'regler') {
      setReglement([l.contratId]);
    }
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

  const carte = 'bg-white rounded-[20px] border border-[#E2EEEE] px-5 py-4';
  const moyenPropose: MoyenReglement = moyenParDefaut(
    lignes.find(l => reglement?.includes(l.contratId)) ?? enAttente[0] ?? { reglement: 'facture_externe', sap: false });

  return (
    <div className="flex flex-col gap-4">
      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Impossible de charger le mois : {erreur}</div>}

      {termine && !chargement && lignes.length > 0 && (
        <EtapesMois faites={[aConfirmer.length === 0 && sansTarif.length === 0, nbAFacturer === 0, enAttente.length === 0]} />
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="totaux-mois">
        {[
          ['Réalisé', t.realise, `${t.nbSeances} séances · SAP ${formaterEuro(t.realiseSap)}`, 'text-dark'],
          ['Facturé', t.facture, t.cesu > 0 ? `CESU à part : ${formaterEuro(t.cesu)}` : 'dans Horizon ou ailleurs', 'text-dark'],
          ['Encaissé', t.encaisse, 'règlements reçus', 'text-[#147A64]'],
          ['En attente', t.enAttente, 'facturé, pas encore réglé', 'text-[#8A5300]'],
        ].map(([libelle, valeur, detail, couleur]) => (
          <div key={libelle as string} className={carte}>
            <div className="text-xs font-medium text-[#5A6B7A]">{libelle}</div>
            <div className={`text-2xl font-extrabold tabular-nums mt-1 ${couleur}`}>{chargement ? '…' : formaterEuro(valeur as number)}</div>
            <div className="text-xs text-[#5A6B7A]">{detail}</div>
          </div>
        ))}
      </div>

      <CarteBlocages seances={aConfirmer} sansTarif={sansTarif} nomDe={nomDe} enCours={enCours}
        onConfirmer={(id, statut) => void avec(() => r.confirmer(id, statut), statut === 'realisee' ? 'Séance confirmée' : 'Séance annulée')} />

      {!chargement && (
        <section className="rounded-[20px] bg-[#E6F5F1] px-5 py-4 flex flex-wrap items-center justify-between gap-3" data-testid="etat-du-mois">
          {!termine ? (
            <p className="m-0 text-sm text-dark">
              <strong>Mois en cours.</strong> {formaterEuro(t.realise)} réalisés à ce jour. La facturation s'ouvre le 1er {libelleMois(ajouterMois(mois, 1)).replace(/ \d+$/, '')}.
            </p>
          ) : nbAFacturer > 0 ? (
            <>
              <p className="m-0 text-sm text-dark">
                <strong className="text-base">Votre mois de {libelleMois(mois)} est prêt.</strong><br />
                {nbAFacturer} bénéficiaire{nbAFacturer > 1 ? 's' : ''} à facturer, {formaterEuro(aFacturer.total)}.
                {nbBloques > 0 && <> {nbBloques} autre{nbBloques > 1 ? 's seront facturés' : ' sera facturé'} une fois l'encadré orange réglé.</>}
              </p>
              <button type="button" onClick={toutFacturer} disabled={enCours} data-testid="tout-facturer"
                className="h-11 px-5 rounded-xl bg-[#147A64] text-white text-sm font-bold hover:bg-[#0F6E56] disabled:opacity-50">
                Tout facturer ({nbAFacturer})
              </button>
            </>
          ) : (
            <p className="m-0 inline-flex items-center gap-2 text-sm font-semibold text-[#147A64]">
              <CheckCircle2 size={18} aria-hidden="true" />
              {lignes.length ? `Tout ${libelleMois(mois)} est facturé.` : `Aucune séance réalisée en ${libelleMois(mois)}.`}
              {enAttente.length > 0 && <span className="font-normal text-dark"> {enAttente.length} en attente de règlement.</span>}
            </p>
          )}
        </section>
      )}

      {lignes.length > 0 && (
        <section className="bg-white rounded-[20px] border border-[#E2EEEE] px-5 py-2" aria-label="Bénéficiaires du mois">
          <ul className="m-0 p-0 list-none">
            {triees.map(l => {
              const etat = etatDe(l);
              return (
                <LigneContrat key={l.contratId} ligne={l} etat={etat} nom={nomDe(l.participantId)} action={actionPrincipale(l, etat, termine)} enCours={enCours}
                  onAgir={() => agir(l)} onCopier={() => void copier(l)}
                  onModifier={champs => avec(() => r.modifier(l, champs), 'Facturation corrigée')}
                  onAnnulerFacturation={() => void avec(() => r.annulerFacturation(l), '« Facturé » annulé')}
                  onAnnulerReglement={() => void avec(() => r.annulerReglement(l), 'Règlement annulé')} />
              );
            })}
          </ul>
          {enAttente.length > 0 && (
            <div className="border-t border-[#E2EEEE] py-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-[#5A6B7A]">Un virement regroupe plusieurs factures ? Saisissez son montant, Horizon retrouve lesquelles.</span>
              <button type="button" onClick={() => setReglement([])} data-testid="ouvrir-reglement"
                className="h-11 px-4 rounded-xl border border-[#7C8DA0] bg-white text-sm font-bold text-dark">J'ai reçu un virement</button>
            </div>
          )}
        </section>
      )}

      {reglement && (
        <FenetreReglement enAttente={enAttente} preselection={reglement} moyenPropose={moyenPropose} aujourdhui={aujourdhui}
          nomDe={nomDe} enCours={enCours}
          onValider={(ids, date, moyen) => void (async () => {
            const choix = lignes.filter(l => ids.includes(l.contratId));
            if (await avec(() => r.regler(choix, date, moyen), `${choix.length} règlement${choix.length > 1 ? 's' : ''} enregistré${choix.length > 1 ? 's' : ''}`)) setReglement(null);
          })()}
          onFermer={() => setReglement(null)} />
      )}

      {confirmation && (
        <DialogueConfirmation titre={confirmation.titre} message={confirmation.message} libelleConfirmer={confirmation.libelle} enCours={enCours}
          onConfirmer={() => void confirmation.action().then(() => setConfirmation(null))} onAnnuler={() => setConfirmation(null)} />
      )}
    </div>
  );
}
