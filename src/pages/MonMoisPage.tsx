import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useReleveMois } from '../hooks/useReleveMois';
import { ajouterMois, libelleMois, moisCourantParis } from '../lib/chiffreAffaires';
import { formaterEuro } from '../lib/facturesAValider';
import { dateCivileParis } from '../lib/tarifsContrats';
import { etatLigne, moisAFacturer, montantLigne, moyenParDefaut, totaux, type Etat, type LigneReleve, type MoyenReglement } from '../lib/releveMois';
import { LigneContrat } from './mon-mois/LigneContrat';
import { FenetreReglement } from './mon-mois/FenetreReglement';

// « Mon mois » (/factures/mois, facturation lot 3, 2026-12-03) : l'écran de fin de mois. Un contrat par ligne,
// son état (à facturer, facturé, réglé), des totaux et des gestes groupés : marquer facturé hors Horizon,
// enregistrer un règlement (avec rapprochement d'un virement reçu), copier les lignes de la facture pour
// l'autre logiciel. Réponses de Pierre du 2026-12-03 : suivre ses finances dans Horizon même quand ses
// factures sont faites ailleurs, sans doublon. Responsive d'emblée (une colonne, aucune barre fixe en bas),
// voir routesMobile.ts.

type Filtre = 'tous' | 'a_faire' | 'attente' | 'regles';
const FILTRES: { id: Filtre; libelle: string; garde: (e: Etat) => boolean }[] = [
  { id: 'tous', libelle: 'Tous', garde: () => true },
  { id: 'a_faire', libelle: 'À faire', garde: e => e === 'a_facturer' || e === 'a_valider' || e === 'bloque' || e === 'a_confirmer' },
  { id: 'attente', libelle: 'En attente', garde: e => e === 'facture' },
  { id: 'regles', libelle: 'Réglés', garde: e => e === 'regle' },
];

export default function MonMoisPage() {
  const aujourdhui = useMemo(() => dateCivileParis(), []);
  const courant = useMemo(() => moisCourantParis(), []);
  const [mois, setMois] = useState(() => moisAFacturer(aujourdhui));
  const { lignes, nomDe, chargement, erreur, marquerFacture, modifier, annulerFacturation, regler, annulerReglement, texteAColler } = useReleveMois(mois);

  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const [reglement, setReglement] = useState<string[] | null>(null);
  const [enCours, setEnCours] = useState(false);

  const etats = useMemo(() => new Map(lignes.map(l => [l.contratId, etatLigne(l)])), [lignes]);
  const etatDe = (l: LigneReleve) => etats.get(l.contratId) ?? 'a_facturer';
  const t = useMemo(() => totaux(lignes), [lignes]);
  const visibles = lignes.filter(l => FILTRES.find(f => f.id === filtre)!.garde(etatDe(l)))
    .sort((a, b) => nomDe(a.participantId).localeCompare(nomDe(b.participantId), 'fr'));
  const choisies = lignes.filter(l => coches.has(l.contratId));
  const aFacturer = choisies.filter(l => etatDe(l) === 'a_facturer');
  const enAttente = lignes.filter(l => etatDe(l) === 'facture');
  const bloquees = lignes.filter(l => etatDe(l) === 'bloque').length;
  const aConfirmer = lignes.reduce((n, l) => n + l.seancesAConfirmer, 0);

  function changerMois(m: string) { setMois(m); setCoches(new Set()); }
  const basculer = (id: string) => setCoches(c => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function avec(action: () => Promise<{ erreur?: string }>, succes: string): Promise<boolean> {
    setEnCours(true);
    const r = await action();
    setEnCours(false);
    if (r.erreur) { toast.error(r.erreur); return false; }
    toast.success(succes);
    return true;
  }

  async function marquerFactureSelection() {
    const ok = await avec(() => marquerFacture(aFacturer), `${aFacturer.length} facturation${aFacturer.length > 1 ? 's' : ''} hors Horizon enregistrée${aFacturer.length > 1 ? 's' : ''}`);
    if (ok) setCoches(new Set());
  }

  async function validerReglement(ids: string[], date: string, moyen: MoyenReglement) {
    const choix = lignes.filter(l => ids.includes(l.contratId));
    const ok = await avec(() => regler(choix, date, moyen), `${choix.length} règlement${choix.length > 1 ? 's' : ''} enregistré${choix.length > 1 ? 's' : ''}`);
    if (ok) { setReglement(null); setCoches(new Set()); }
  }

  async function copier(l: LigneReleve) {
    const r = await texteAColler(l);
    if ('erreur' in r) { toast.error(r.erreur ?? 'Lecture impossible'); return; }
    if (!('texte' in r)) return;
    try {
      await navigator.clipboard.writeText(r.texte);
    } catch {
      toast.error('Copie refusée par le navigateur');
      return;
    }
    // Le texte est recalculé depuis les séances : s'il diffère du relevé, mieux vaut le dire que coller faux.
    if (r.sansTarif > 0 || (l.montantCalcule !== null && Math.abs(r.total - l.montantCalcule) > 0.005)) {
      toast.warning(`Copié, mais à vérifier : ${formaterEuro(r.total)} au lieu de ${formaterEuro(l.montantCalcule ?? 0)}`);
    } else {
      toast.success(`Copié : ${formaterEuro(r.total)}. Collez-le dans votre logiciel de facturation.`);
    }
  }

  const moyenPropose: MoyenReglement = moyenParDefaut(choisies[0] ?? enAttente[0] ?? { reglement: 'facture_externe', sap: false });
  const carte = 'bg-white rounded-[20px] border border-[#E2EEEE] px-5 py-4';

  return (
    <PageWrapper>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5A6B7A]">Facturation</div>
          <h1 className="m-0 mt-1 text-2xl font-extrabold text-dark">Mon mois</h1>
          <nav aria-label="Autres écrans de facturation" className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[13px]">
            <Link to="/factures/a-valider" className="text-[#147A64] hover:underline">Factures à valider</Link>
            <Link to="/factures" className="text-[#147A64] hover:underline">Factures émises</Link>
            <Link to="/factures/ca" className="text-[#147A64] hover:underline">Chiffre d'affaires</Link>
            <Link to="/factures/seances" className="text-[#147A64] hover:underline">Contrôle des séances</Link>
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Mois précédent" onClick={() => changerMois(ajouterMois(mois, -1))}
            className="h-11 w-11 grid place-items-center rounded-xl border border-[#7C8DA0] bg-white text-dark"><ChevronLeft size={18} /></button>
          <div className="min-w-[150px] text-center text-base font-extrabold text-dark first-letter:uppercase" data-testid="mois-affiche">{libelleMois(mois)}</div>
          <button type="button" aria-label="Mois suivant" disabled={mois >= courant} onClick={() => changerMois(ajouterMois(mois, 1))}
            className="h-11 w-11 grid place-items-center rounded-xl border border-[#7C8DA0] bg-white text-dark disabled:opacity-30"><ChevronRight size={18} /></button>
        </div>
      </div>

      {erreur && <div role="alert" className="rounded-[20px] bg-[#FEF0EF] p-4 mb-4 text-sm text-[#B42318]">Impossible de charger le mois : {erreur}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4" data-testid="totaux-mois">
        <div className={carte}><div className="text-xs font-medium text-[#5A6B7A]">Réalisé</div>
          <div className="text-2xl font-extrabold text-dark tabular-nums mt-1">{chargement ? '…' : formaterEuro(t.realise)}</div>
          <div className="text-xs text-[#5A6B7A]">{t.nbSeances} séances · SAP {formaterEuro(t.realiseSap)}</div></div>
        <div className={carte}><div className="text-xs font-medium text-[#5A6B7A]">Facturé</div>
          <div className="text-2xl font-extrabold text-dark tabular-nums mt-1">{chargement ? '…' : formaterEuro(t.facture)}</div>
          <div className="text-xs text-[#5A6B7A]">{t.cesu > 0 ? `CESU à part : ${formaterEuro(t.cesu)}` : 'Horizon et autre logiciel'}</div></div>
        <div className={carte}><div className="text-xs font-medium text-[#5A6B7A]">Encaissé</div>
          <div className="text-2xl font-extrabold text-[#147A64] tabular-nums mt-1">{chargement ? '…' : formaterEuro(t.encaisse)}</div>
          <div className="text-xs text-[#5A6B7A]">règlements enregistrés</div></div>
        <div className={carte}><div className="text-xs font-medium text-[#5A6B7A]">En attente</div>
          <div className="text-2xl font-extrabold text-[#8A5300] tabular-nums mt-1">{chargement ? '…' : formaterEuro(t.enAttente)}</div>
          <div className="text-xs text-[#5A6B7A]">facturé, pas encore réglé</div></div>
      </div>

      {(bloquees > 0 || aConfirmer > 0) && (
        <div className="rounded-[20px] bg-[#FEF5E7] px-5 py-3 mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="anomalies-mois">
          <span className="inline-flex items-center gap-2 font-semibold text-[#8A5300]"><AlertTriangle size={16} aria-hidden="true" />À régler avant de facturer</span>
          {bloquees > 0 && <span className="text-dark">{bloquees} contrat{bloquees > 1 ? 's' : ''} sans tarif</span>}
          {aConfirmer > 0 && <Link to="/factures/seances" className="text-[#147A64] font-semibold hover:underline">{aConfirmer} séance{aConfirmer > 1 ? 's' : ''} passée{aConfirmer > 1 ? 's' : ''} à confirmer</Link>}
        </div>
      )}

      <section className="bg-white rounded-[20px] border border-[#E2EEEE] p-5" aria-label="Contrats du mois">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <div role="group" aria-label="Filtrer" className="flex flex-wrap gap-2">
            {FILTRES.map(f => {
              const n = lignes.filter(l => f.garde(etatDe(l))).length;
              const actif = f.id === filtre;
              return (
                <button key={f.id} type="button" aria-pressed={actif} onClick={() => setFiltre(f.id)}
                  className={`h-11 px-4 rounded-full text-[13px] font-semibold border ${actif ? 'bg-[#147A64] border-[#147A64] text-white' : 'bg-white border-[#7C8DA0] text-dark'}`}>
                  {f.libelle} · {n}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => setReglement(choisies.filter(l => etatDe(l) === 'facture').map(l => l.contratId))}
            disabled={enAttente.length === 0} data-testid="ouvrir-reglement"
            className="h-11 px-4 rounded-xl border border-[#7C8DA0] bg-white text-sm font-semibold text-dark disabled:opacity-40">J'ai reçu un règlement</button>
        </div>

        {!chargement && lignes.length === 0 && <p className="text-sm text-[#5A6B7A] py-6 text-center">Aucune séance réalisée ce mois-ci.</p>}
        <ul className="m-0 p-0 list-none">
          {visibles.map(l => (
            <LigneContrat key={l.contratId} ligne={l} etat={etatDe(l)} nom={nomDe(l.participantId)} coche={coches.has(l.contratId)}
              onCocher={() => basculer(l.contratId)} onCopier={() => void copier(l)}
              onModifier={champs => avec(() => modifier(l, champs), 'Facturation modifiée')}
              onAnnulerFacturation={() => void avec(() => annulerFacturation(l), 'Facturation hors Horizon annulée')}
              onAnnulerReglement={() => void avec(() => annulerReglement(l), 'Règlement annulé')} />
          ))}
        </ul>

        <div className="mt-4 rounded-xl bg-[#F5F9FB] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-[#5A6B7A]" aria-live="polite">
            {choisies.length
              ? `${choisies.length} sélectionnée${choisies.length > 1 ? 's' : ''} · ${formaterEuro(choisies.reduce((s, l) => s + montantLigne(l), 0))}`
              : 'Cochez des lignes pour agir sur plusieurs à la fois.'}
          </span>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={enCours || aFacturer.length === 0} onClick={() => void marquerFactureSelection()} data-testid="marquer-facture"
              className="h-11 px-4 rounded-xl bg-[#147A64] text-white text-sm font-semibold hover:bg-[#0F6E56] disabled:opacity-40">
              Marquer facturé hors Horizon{aFacturer.length ? ` (${aFacturer.length})` : ''}
            </button>
          </div>
        </div>
      </section>

      <p className="text-xs text-[#5A6B7A] mt-3">
        Montants HT calculés depuis les séances réalisées et les tarifs des contrats. Un mois ne se facture qu'une fois, dans Horizon ou
        ailleurs : la base refuse le doublon. Le CESU déclaratif, un salaire, est suivi à part du chiffre d'affaires.
      </p>

      {reglement && (
        <FenetreReglement enAttente={enAttente} preselection={reglement} moyenPropose={moyenPropose} aujourdhui={aujourdhui}
          nomDe={nomDe} enCours={enCours} onValider={(ids, date, moyen) => void validerReglement(ids, date, moyen)} onFermer={() => setReglement(null)} />
      )}
    </PageWrapper>
  );
}

