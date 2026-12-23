import { useState } from 'react';
import { Link } from 'react-router-dom';
import { format, addDays } from 'date-fns';
import { useContrats } from '../../hooks/useContrats';
import { useAgenda } from '../../hooks/useAgenda';
import { Plus, PauseCircle, XCircle, RefreshCw, FileText, Pencil, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import type { Contrat, Participant, Seance } from '../../types';
import ModalGenerationContrat from './ModalGenerationContrat';
import ModalProlongerContrat from './ModalProlongerContrat';
import { decrireRythme } from '../../lib/rythmeContrat';
import SectionTarifContrat from './SectionTarifContrat';
import SectionPayeurContrat from './SectionPayeurContrat';
import { evaluerReprise, calculerSeancesReprise, rythmeReelDuContrat } from '../../utils/repriseContrat';
import { ChevauchementError } from '../../utils/horaires';
import { aujourdhui } from '../../lib/dates';
import { getAuthHeader } from '../../lib/supabase';
import { PRESENTATIONS_FACTURE } from '../../lib/profilFacturation';
import { libelleProgression, progressionContrat } from '../../lib/progressionContrat';
import { agendaIncomplet, suiviContrat } from '../../lib/suiviContrat';
import ModalPlacerSeances from './ModalPlacerSeances';

const STATUT_BADGE: Record<string, { label: string; class: string }> = {
  actif:    { label: 'Actif',    class: 'bg-green-100 text-green-700' },
  termine:  { label: 'Terminé', class: 'bg-gray-100 text-gray-500' },
  suspendu: { label: 'Suspendu', class: 'bg-orange-100 text-orange-700' },
  a_venir:  { label: 'À venir',  class: 'bg-blue-100 text-blue-700' },
};

function formatDateCourt(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Modification de la date de fin d'un contrat — en deux temps : d'abord la
// saisie de la nouvelle date, puis (si des séances planifiées existent
// au-delà) un récapitulatif obligatoire avant toute suppression. Jamais
// automatique ni silencieux : si aucune séance n'est impactée, la date est
// appliquée directement sans étape supplémentaire (rien de destructif ne se
// produit dans ce cas).
//
// Suppression réelle, pas annulation (changement demandé le 15/07) : ces
// séances futures n'ont jamais eu lieu et n'auront jamais lieu — les garder
// indéfiniment visibles en "Annulée" pollue l'agenda sans valeur d'historique,
// contrairement à une annulation ponctuelle (maladie, etc.). Irréversible,
// d'où le récapitulatif obligatoire ci-dessous et la trace côté serveur
// (audit_logs, voir api/seances/supprimer-planifiees.ts).
function ModalModifierDateFin({ contrat, seancesImpacteesPour, onConfirmer, onCancel }: {
  contrat: Contrat;
  seancesImpacteesPour: (nouvelleDateFin: string) => Seance[];
  onConfirmer: (nouvelleDateFin: string, seancesASupprimer: Seance[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [dateFin, setDateFin] = useState(contrat.dateFin);
  const [etape, setEtape] = useState<'saisie' | 'recap'>('saisie');
  const [loading, setLoading] = useState(false);

  const dateInvalide = !dateFin || dateFin < contrat.dateDebut;
  const seancesASupprimer = seancesImpacteesPour(dateFin);

  function handleValiderSaisie() {
    if (dateInvalide) return;
    if (seancesASupprimer.length === 0) {
      handleConfirmer();
      return;
    }
    setEtape('recap');
  }

  async function handleConfirmer() {
    setLoading(true);
    try {
      await onConfirmer(dateFin, seancesASupprimer);
    } finally {
      setLoading(false);
    }
  }

  const datesTriees = [...seancesASupprimer].map(s => s.date).sort();

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
        {etape === 'saisie' ? (
          <>
            <h3 className="font-semibold text-dark">Modifier la date de fin</h3>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Nouvelle date de fin</label>
              <input
                type="date"
                value={dateFin}
                min={contrat.dateDebut}
                onChange={e => setDateFin(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary"
              />
              {dateInvalide && (
                <p className="text-xs text-red mt-1">La date de fin doit être après le début du contrat ({formatDateCourt(contrat.dateDebut)}).</p>
              )}
            </div>
            <div className="flex gap-3">
              <button onClick={onCancel} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors">
                Annuler
              </button>
              <button onClick={handleValiderSaisie} disabled={dateInvalide}
                className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark transition-colors disabled:opacity-50">
                Continuer
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-semibold text-dark">Confirmer la suppression</h3>
            <div className="bg-red-light border border-red/20 rounded-xl px-4 py-3">
              <p className="text-sm text-dark">
                <span className="font-semibold">{seancesASupprimer.length} séance{seancesASupprimer.length > 1 ? 's' : ''}</span>
                {' '}planifiée{seancesASupprimer.length > 1 ? 's' : ''} sera{seancesASupprimer.length > 1 ? 'ont' : ''}{' '}
                <span className="font-semibold">définitivement supprimée{seancesASupprimer.length > 1 ? 's' : ''}</span>, du{' '}
                <span className="font-medium">{formatDateCourt(datesTriees[0])}</span> au{' '}
                <span className="font-medium">{formatDateCourt(datesTriees[datesTriees.length - 1])}</span>.
              </p>
              <p className="text-xs text-gray-500 mt-1.5">Action irréversible — ces séances ne seront plus visibles dans l'agenda ni dans l'historique.</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setEtape('saisie')} disabled={loading} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50">
                Retour
              </button>
              <button onClick={handleConfirmer} disabled={loading}
                className="flex-1 py-2 rounded-xl text-sm font-semibold bg-red text-white hover:opacity-90 transition-opacity disabled:opacity-50">
                {loading ? 'Suppression…' : 'Confirmer la suppression'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Mise en pause d'un contrat : date de reprise prévue (facultative — pause
// "indéterminée" acceptée, voir Contrat.dateReprisePrevue) + suppression des
// séances planifiées strictement après aujourd'hui (celle du jour même, si
// elle existe, et tout le passé restent intacts — même fonction que
// "modifier date de fin", seancesImpacteesPourContrat, avec pour cutoff
// aujourd'hui plutôt qu'une date choisie). Jamais de suppression sans
// confirmation explicite du nombre de séances concernées.
function ModalMettreEnPause({ seancesASupprimer, onConfirmer, onCancel }: {
  seancesASupprimer: Seance[];
  onConfirmer: (dateReprisePrevue: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  const [dateReprise, setDateReprise] = useState('');
  const [loading, setLoading] = useState(false);

  const datesTriees = [...seancesASupprimer].map(s => s.date).sort();

  async function handleConfirmer() {
    setLoading(true);
    try {
      await onConfirmer(dateReprise || null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <h3 className="font-semibold text-dark">Mettre en pause ce contrat</h3>
        <div>
          <label className="block text-xs text-gray-500 mb-1">Date de reprise prévue (optionnel)</label>
          <input
            type="date"
            value={dateReprise}
            min={aujourdhui()}
            onChange={e => setDateReprise(e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary"
          />
          <p className="text-xs text-gray-400 mt-1">Laissez vide si vous ne savez pas encore quand le suivi reprendra.</p>
        </div>
        {seancesASupprimer.length > 0 && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">
            <p className="text-sm text-dark">
              <span className="font-semibold">{seancesASupprimer.length} séance{seancesASupprimer.length > 1 ? 's' : ''}</span>
              {' '}planifiée{seancesASupprimer.length > 1 ? 's' : ''} sera{seancesASupprimer.length > 1 ? 'ont' : ''}{' '}
              <span className="font-semibold">définitivement supprimée{seancesASupprimer.length > 1 ? 's' : ''}</span>, du{' '}
              <span className="font-medium">{formatDateCourt(datesTriees[0])}</span> au{' '}
              <span className="font-medium">{formatDateCourt(datesTriees[datesTriees.length - 1])}</span>.
            </p>
            <p className="text-xs text-gray-500 mt-1.5">Les séances déjà réalisées et celle d'aujourd'hui, s'il y en a une, restent intactes.</p>
          </div>
        )}
        <div className="flex gap-3">
          <button onClick={onCancel} disabled={loading} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50">
            Annuler
          </button>
          <button onClick={handleConfirmer} disabled={loading}
            className="flex-1 py-2 rounded-xl text-sm font-semibold bg-orange-500 text-white hover:opacity-90 transition-opacity disabled:opacity-50">
            {loading ? 'Mise en pause…' : 'Confirmer la pause'}
          </button>
        </div>
      </div>
    </div>
  );
}

function labelFrequence(contrat: Contrat): string {
  if (contrat.periodicite === 'deux_semaines') return '1 séance toutes les 2 semaines';
  if (contrat.periodicite === 'trois_semaines') return '1 séance toutes les 3 semaines';
  return `${contrat.nbSeancesSemaine} séance${contrat.nbSeancesSemaine > 1 ? 's' : ''}/semaine`;
}

interface Props {
  participant: Participant;
}

export default function ContratsTab({ participant }: Props) {
  const participantId = participant.id;
  const { contratsDeParticipant, terminerContrat, mettreEnPause, reprendreContrat, prolongerContrat, modifierDateFin, modifierPresentationFacture, supprimerContrat } = useContrats();
  const { seances, seancesChargees, bulkCreerSeances, retirerPlanifieesLocales } = useAgenda();
  const [modalPDF, setModalPDF] = useState<Contrat | null>(null);
  const [modalProlonger, setModalProlonger] = useState<Contrat | null>(null);
  const [aPlacer, setAPlacer] = useState<Contrat | null>(null);
  const [modalDateFin, setModalDateFin] = useState<Contrat | null>(null);
  const [modalPause, setModalPause] = useState<Contrat | null>(null);
  const [confirmSuppr, setConfirmSuppr] = useState<{ contratId: string; nbSeances: number } | null>(null);
  const [supprimant, setSupprimant] = useState(false);
  const [confirmTerminer, setConfirmTerminer] = useState<{ contratId: string; nbSeances: number } | null>(null);
  const [terminant, setTerminant] = useState(false);
  // Contrat à durée fixe dont l'échéance est passée pendant la pause : la
  // reprise est refusée, et cette modale est le SEUL chemin vers la
  // correction de la date de fin (le crayon de ModalModifierDateFin est
  // réservé aux contrats actif/a_venir — un contrat suspendu n'y a pas accès).
  const [blocageReprise, setBlocageReprise] = useState<{ contrat: Contrat; dateFinExpiree: string } | null>(null);
  const [reprenant, setReprenant] = useState(false);

  // Date de Paris : en UTC, une reprise ou une fin cliquée entre minuit et 1 h (2 h l'été) partait de la veille.
  const today = aujourdhui();

  const contrats = contratsDeParticipant(participantId);

  function prochaineSeance(contrat: Contrat): string | null {
    const prochaine = seances
      .filter(s => s.contratId === contrat.id && s.statut === 'planifiee' && s.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!prochaine) return null;
    return new Date(prochaine.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  // Reprise d'un contrat en pause. Ce qui décide du blocage est la date
  // RÉELLE du clic (today), jamais contrat.dateReprisePrevue : cette
  // dernière n'est qu'un pense-bête saisi au moment de la pause, qui peut
  // être largement dépassé. Voir evaluerReprise (utils/repriseContrat.ts).
  //
  // Ordre volontaire : les séances sont créées AVANT le passage en 'actif'.
  // Si l'insert échoue, le contrat reste suspendu et un nouveau clic
  // retentera proprement ; l'inverse laisserait un contrat actif sans
  // aucune séance, sans bouton pour rattraper (« Reprendre » disparaît dès
  // que le statut change).
  async function handleReprendre(contrat: Contrat) {
    const decision = evaluerReprise(contrat, today);

    if (decision.type === 'bloque') {
      setBlocageReprise({ contrat, dateFinExpiree: decision.dateFinExpiree });
      return;
    }

    setReprenant(true);
    try {
      // Dates déjà pourvues pour ce contrat, annulées exclues : reflète la
      // contrainte d'unicité seances_no_double_contrat_idx. Filtré ici,
      // avant l'insert, plutôt que de laisser la base rejeter l'opération.
      const dejaCouvertes = seances
        .filter(s => s.contratId === contrat.id && s.statut !== 'annulee')
        .map(s => s.date);

      // Rythme de l'agenda d'avant la pause (rythmeContrat.ts, 21/12/2026), écrit aussi sur le contrat.
      const seancesDuContrat = seances.filter(s => s.contratId === contrat.id);
      const rythme = rythmeReelDuContrat(contrat, seancesDuContrat, decision.debutGeneration);
      const nouvelles = calculerSeancesReprise({
        contrat,
        participant,
        debutGeneration: decision.debutGeneration,
        finGeneration: decision.finGeneration,
        datesDejaCouvertes: dejaCouvertes,
        seancesDuContrat,
      });

      if (nouvelles.length > 0) {
        await bulkCreerSeances(nouvelles);
      }

      const ok = await reprendreContrat(
        contrat.id,
        decision.type === 'prolonge' ? decision.nouvelleDateFin : undefined,
        rythme,
      );
      if (!ok) return;

      const nb = nouvelles.length;
      const partSeances = nb > 0
        ? ` — ${nb} séance${nb > 1 ? 's' : ''} replanifiée${nb > 1 ? 's' : ''}`
        : ' — aucune séance à replanifier';
      // Le rythme repris est dit au praticien : il est aussi écrit sur le contrat.
      const partRythme = rythme.source === 'agenda' && nb > 0 ? ` au rythme de votre agenda (${decrireRythme(rythme)})` : '';
      toast.success(
        decision.type === 'prolonge'
          ? `Contrat repris et prolongé jusqu'au ${formatDateCourt(decision.nouvelleDateFin)}${partSeances}${partRythme}`
          : `Contrat repris${partSeances}${partRythme}`
      );
    } catch (err) {
      // Un créneau libre avant la pause a pu être attribué à quelqu'un
      // d'autre pendant l'arrêt : on refuse plutôt que de superposer deux
      // bénéficiaires au même horaire. Le contrat reste en pause.
      if (err instanceof ChevauchementError) {
        toast.error(`Reprise impossible : ${err.conflits.length} créneau${err.conflits.length > 1 ? 'x' : ''} est déjà occupé par une autre séance. Libérez l'agenda, puis reprenez le contrat.`);
        return;
      }
      console.error('[handleReprendre]', err);
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la reprise du contrat');
    } finally {
      setReprenant(false);
    }
  }

  // Séances futures de ce contrat qui tombent au-delà de la date proposée —
  // scope volontairement restreint au contrat édité (contratId), pas à tout
  // le bénéficiaire : un bénéficiaire peut avoir un historique de plusieurs
  // contrats, et élargir au participantId risquerait de supprimer des séances
  // d'un autre contrat sans rapport avec ce changement. Uniquement
  // statut === 'planifiee' : une séance déjà réalisée n'est jamais concernée,
  // même si sa date tombe après la nouvelle date de fin.
  function seancesImpacteesPourContrat(contrat: Contrat, nouvelleDateFin: string): Seance[] {
    return seances.filter(s =>
      s.contratId === contrat.id && s.statut === 'planifiee' && s.date > nouvelleDateFin
    );
  }

  // Suppression réelle (pas annulation, changement du 15/07) via l'endpoint
  // déjà utilisé par handleSupprimerAvecSeances — même garde-fous côté
  // serveur (ownership du contrat, statut='planifiee' uniquement). dateMin
  // est le lendemain de la nouvelle date de fin : l'endpoint supprime tout ce
  // qui est >= dateMin, il faut donc décaler d'un jour pour obtenir la
  // sémantique "strictement après" attendue ici. raison: 'fin_de_contrat'
  // déclenche la trace audit_logs côté serveur.
  async function handleConfirmerDateFin(contrat: Contrat, nouvelleDateFin: string, seancesASupprimer: Seance[]) {
    if (seancesASupprimer.length > 0) {
      const dateMinSuppression = format(addDays(new Date(nouvelleDateFin + 'T12:00'), 1), 'yyyy-MM-dd');
      try {
        const authHeader = await getAuthHeader();
        const r = await fetch('/api/seances/supprimer-planifiees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeader },
          body: JSON.stringify({
            contratIds: [contrat.id],
            dateMin: dateMinSuppression,
            raison: 'fin_de_contrat',
            participantId: contrat.participantId,
          }),
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? 'Erreur suppression séances');
        retirerPlanifieesLocales([contrat.id], dateMinSuppression);
        const ok = await modifierDateFin(contrat.id, nouvelleDateFin);
        if (!ok) { setModalDateFin(null); return; }
        toast.success(`Date de fin modifiée — ${body.supprimees ?? seancesASupprimer.length} séance${(body.supprimees ?? seancesASupprimer.length) > 1 ? 's' : ''} supprimée${(body.supprimees ?? seancesASupprimer.length) > 1 ? 's' : ''}`);
        setModalDateFin(null);
      } catch (err) {
        console.error('[handleConfirmerDateFin]', err);
        toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression des séances');
      }
      return;
    }
    const ok = await modifierDateFin(contrat.id, nouvelleDateFin);
    if (!ok) { setModalDateFin(null); return; }
    toast.success('Date de fin modifiée');
    setModalDateFin(null);
  }

  // Mise en pause : ouvre le modal (date de reprise + récapitulatif des
  // séances impactées, calculées avec aujourd'hui comme cutoff — voir
  // ModalMettreEnPause). Aucune écriture avant confirmation explicite.
  function handleSuspendreClick(contrat: Contrat) {
    setModalPause(contrat);
  }

  // Même mécanisme que handleConfirmerDateFin (endpoint, garde-fous, trace
  // audit) mais cutoff fixe = aujourd'hui plutôt qu'une date choisie, et
  // statut='suspendu' + date_reprise_prevue au lieu de date_fin.
  async function handleConfirmerPause(contrat: Contrat, dateReprisePrevue: string | null) {
    const seancesASupprimer = seancesImpacteesPourContrat(contrat, today);
    if (seancesASupprimer.length > 0) {
      const dateMinSuppression = format(addDays(new Date(today + 'T12:00'), 1), 'yyyy-MM-dd');
      try {
        const authHeader = await getAuthHeader();
        const r = await fetch('/api/seances/supprimer-planifiees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeader },
          body: JSON.stringify({
            contratIds: [contrat.id],
            dateMin: dateMinSuppression,
            raison: 'pause',
            participantId: contrat.participantId,
          }),
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? 'Erreur suppression séances');
        retirerPlanifieesLocales([contrat.id], dateMinSuppression);
      } catch (err) {
        console.error('[handleConfirmerPause]', err);
        toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression des séances');
        return;
      }
    }
    const ok = await mettreEnPause(contrat.id, dateReprisePrevue);
    if (!ok) return;
    toast.success(seancesASupprimer.length > 0
      ? `Contrat mis en pause — ${seancesASupprimer.length} séance${seancesASupprimer.length > 1 ? 's' : ''} supprimée${seancesASupprimer.length > 1 ? 's' : ''}`
      : 'Contrat mis en pause');
    setModalPause(null);
  }

  // Terminer : mêmes garde-fous que la suppression de contrat (choix
  // explicite avec/sans séances futures) — jamais de suppression sans
  // confirmation si des séances planifiées existent à partir d'aujourd'hui.
  function handleTerminer(contratId: string) {
    const nbFutures = seances.filter(
      s => s.contratId === contratId && s.statut === 'planifiee' && s.date >= today
    ).length;
    if (nbFutures === 0) {
      void terminerContrat(contratId).then(ok => { if (ok) toast.success('Contrat terminé'); });
      return;
    }
    setConfirmTerminer({ contratId, nbSeances: nbFutures });
  }

  async function handleTerminerAvecSeances() {
    if (!confirmTerminer) return;
    setTerminant(true);
    try {
      const authHeader = await getAuthHeader();
      const r = await fetch('/api/seances/supprimer-planifiees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: JSON.stringify({ contratIds: [confirmTerminer.contratId], dateMin: today, raison: 'fin_de_contrat', participantId }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error ?? 'Erreur suppression séances');
      retirerPlanifieesLocales([confirmTerminer.contratId], today);
      if (!(await terminerContrat(confirmTerminer.contratId))) return;
      if ((body.supprimees ?? -1) === 0) {
        toast.warning('Contrat terminé mais aucune séance n\'a pu être retirée — vérifiez votre agenda manuellement');
      } else {
        toast.success('Contrat terminé et séances futures supprimées');
      }
      setConfirmTerminer(null);
    } catch (err) {
      console.error('[handleTerminerAvecSeances]', err);
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    } finally {
      setTerminant(false);
    }
  }

  function handleTerminerSansSeances() {
    if (!confirmTerminer) return;
    const contratId = confirmTerminer.contratId;
    setConfirmTerminer(null);
    void terminerContrat(contratId).then(ok => { if (ok) toast.success('Contrat terminé (séances futures conservées)'); });
  }

  async function handlePresentationFacture(contratId: string, valeur: string) {
    const mode = valeur === 'detaillee' || valeur === 'globale' ? valeur : null;
    if (await modifierPresentationFacture(contratId, mode)) {
      toast.success('Présentation des factures enregistrée : elle s\'applique aux factures validées à partir de maintenant');
    }
  }

  function handleSupprimer(contratId: string) {
    const nbFutures = seances.filter(
      s => s.contratId === contratId && s.statut === 'planifiee' && s.date >= today
    ).length;
    if (nbFutures === 0) {
      supprimerContrat(contratId);
      toast.success('Contrat supprimé');
      return;
    }
    setConfirmSuppr({ contratId, nbSeances: nbFutures });
  }

  async function handleSupprimerAvecSeances() {
    if (!confirmSuppr) return;
    setSupprimant(true);
    try {
      const authHeader = await getAuthHeader();
      const r = await fetch('/api/seances/supprimer-planifiees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: JSON.stringify({ contratIds: [confirmSuppr.contratId], dateMin: today }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(body.error ?? 'Erreur suppression séances');
      }
      supprimerContrat(confirmSuppr.contratId);
      if ((body.supprimees ?? -1) === 0) {
        toast.warning('Contrat supprimé mais aucune séance n\'a pu être retirée — vérifiez votre agenda manuellement');
      } else {
        toast.success('Contrat et séances futures supprimés');
      }
      setConfirmSuppr(null);
    } catch (err) {
      console.error('[handleSupprimerAvecSeances]', err);
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    } finally {
      setSupprimant(false);
    }
  }

  function handleSupprimerSansSeances() {
    if (!confirmSuppr) return;
    supprimerContrat(confirmSuppr.contratId);
    toast.success('Contrat supprimé (séances conservées)');
    setConfirmSuppr(null);
  }

  if (contrats.length === 0) {
    return (
      <div className="text-center py-10">
        <div className="text-4xl mb-3">📋</div>
        <p className="text-sm text-gray-400 mb-4">Aucun contrat de suivi</p>
        <Link
          to={`/participant/${participantId}/contrat/nouveau`}
          className="inline-flex items-center gap-2 bg-primary text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-dark transition-colors"
        >
          <Plus size={15} />
          Créer le premier contrat
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-heading font-semibold text-dark text-sm uppercase tracking-wide">Contrats de suivi</h2>
        <Link
          to={`/participant/${participantId}/contrat/nouveau`}
          className="flex items-center gap-1.5 bg-primary text-white px-4 py-2 rounded-xl text-xs font-semibold hover:bg-dark transition-colors"
        >
          <Plus size={13} />
          Nouveau contrat
        </Link>
      </div>

      {contrats.map(contrat => {
        const progression = progressionContrat(contrat, seances);
        const suivi = suiviContrat(contrat, seances, today);
        const badge = STATUT_BADGE[contrat.statut] ?? STATUT_BADGE.actif;
        const prochaine = prochaineSeance(contrat);

        return (
          <div key={contrat.id} className="bg-gray-50 border border-gray-200 rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badge.class}`}>
                    {badge.label}
                  </span>
                  {contrat.statut === 'actif' && contrat.dureeIndeterminee && (contrat.joursFixe?.length ?? 0) === 0 && (
                    <span
                      className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-700"
                      title="Sans jours de séance renseignés, ce contrat ne peut pas se renouveler automatiquement"
                    >
                      ⚠️ Jours non renseignés
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold text-dark flex items-center gap-1.5">
                  {new Date(contrat.dateDebut + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
                  {' → '}
                  {new Date(contrat.dateFin + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
                  {(contrat.statut === 'actif' || contrat.statut === 'a_venir') && (
                    <button
                      onClick={() => setModalDateFin(contrat)}
                      className="text-gray-300 hover:text-primary transition-colors"
                      title="Modifier la date de fin"
                    >
                      <Pencil size={12} />
                    </button>
                  )}
                </div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {labelFrequence(contrat)}
                  {/* Jours et heures réellement pratiqués : l'heure du contrat (souvent 8 h) était celle de la création. */}
                  {suivi.rythme.creneaux.length > 0 ? ` · ${decrireRythme(suivi.rythme)}` : ` · ${contrat.dureeMinutes} min`}
                </div>
              </div>
              <button
                onClick={() => handleSupprimer(contrat.id)}
                className="text-gray-300 hover:text-red-400 transition-colors flex-shrink-0"
                title="Supprimer"
              >
                <XCircle size={16} />
              </button>
            </div>

            {contrat.dureeIndeterminee ? (
              <div className="text-xs text-gray-400 mb-2">
                Suivi actif depuis {new Date(contrat.dateDebut + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} · sans date de fin
              </div>
            ) : (
              /* Temps écoulé, et non séances faites sur séances placées : voir lib/suiviContrat.ts. */
              <div className="mb-2">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>Contrat écoulé</span>
                  <span>{suivi.tempsEcoule} %</span>
                </div>
                <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${suivi.tempsEcoule}%`, background: contrat.statut === 'termine' ? '#3B6D11' : '#1A5F9E' }}
                  />
                </div>
              </div>
            )}

            <div className="text-xs text-gray-600 mb-3">
              {libelleProgression(progression)}
              {suivi.aConfirmer > 0 && <span className="text-amber-700"> dont {suivi.aConfirmer} passée{suivi.aConfirmer > 1 ? 's' : ''} à confirmer</span>}
            </div>

            {seancesChargees && agendaIncomplet(suivi) && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3 text-xs text-amber-800">
                <span>
                  {suivi.derniereSeance ? `Séances placées jusqu’au ${formatDateCourt(suivi.derniereSeance)}` : 'Aucune séance placée'}
                  {`, contrat jusqu’au ${formatDateCourt(contrat.dateFin)}.`}
                </span>
                <button onClick={() => setAPlacer(contrat)} className="font-semibold underline">Placer les {suivi.aPlacer.length} séances manquantes</button>
              </div>
            )}

            {prochaine && contrat.statut === 'actif' && (
              <div className="text-xs text-gray-500 mb-3">
                Prochain RDV : <span className="font-medium text-dark">{prochaine}</span>
              </div>
            )}

            {contrat.statut === 'suspendu' && (
              <div className="text-xs text-gray-500 mb-3">
                En pause{contrat.dateReprisePrevue
                  ? <> — reprise prévue le <span className="font-medium text-dark">{formatDateCourt(contrat.dateReprisePrevue)}</span></>
                  : ' — date de reprise non définie'}
              </div>
            )}

            {contrat.notes && (
              <div className="text-xs text-gray-400 italic mb-3">{contrat.notes}</div>
            )}

            <SectionTarifContrat contratId={contrat.id} dateDebutContrat={contrat.dateDebut} />
            <SectionPayeurContrat contratId={contrat.id} />

            {/* Point A : un contrat peut s'écarter du choix du profil de facturation (ex. une structure
                qui veut une ligne par mois). Figé sur chaque facture à sa validation (20261028100000). */}
            <label className="flex flex-wrap items-center gap-2 mb-3">
              <span className="text-xs text-gray-500">Présentation des factures</span>
              <select
                data-testid="contrat-presentation-facture"
                value={contrat.presentationFacture ?? ''}
                onChange={e => void handlePresentationFacture(contrat.id, e.target.value)}
                className="text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white focus:outline-none focus:border-primary"
              >
                <option value="">Par défaut (profil de facturation)</option>
                {PRESENTATIONS_FACTURE.map(o => <option key={o.valeur} value={o.valeur}>{o.titre}</option>)}
              </select>
            </label>

            {/* Actions */}
            <div className="flex gap-2 flex-wrap">
              {(contrat.statut === 'actif' || contrat.statut === 'a_venir') && (
                <button
                  onClick={() => setModalPDF(contrat)}
                  className="flex items-center gap-1.5 text-xs border border-primary text-primary px-3 py-1.5 rounded-lg hover:bg-primary/5 transition-colors font-medium"
                >
                  <FileText size={12} />
                  PDF
                </button>
              )}
              {contrat.statut === 'actif' && (
                <>
                  <button
                    onClick={() => handleSuspendreClick(contrat)}
                    className="flex items-center gap-1.5 text-xs border border-orange-200 text-orange-600 px-3 py-1.5 rounded-lg hover:bg-orange-50 transition-colors"
                  >
                    <PauseCircle size={12} />
                    Mettre en pause
                  </button>
                  <button
                    onClick={() => handleTerminer(contrat.id)}
                    className="flex items-center gap-1.5 text-xs border border-red-200 text-red-500 px-3 py-1.5 rounded-lg hover:bg-red-light transition-colors"
                  >
                    <XCircle size={12} />
                    Terminer
                  </button>
                  {/* « Prolonger » remplace « Renouveler » (21/12/2026) : même contrat, une seule facture par mois. */}
                  <button
                    onClick={() => setModalProlonger(contrat)}
                    className="flex items-center gap-1.5 text-xs border border-gray-200 text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-100 transition-colors"
                    title="Nouvelle date de fin sur ce même contrat, séances créées au rythme de votre agenda"
                  >
                    <RefreshCw size={12} />
                    Prolonger
                  </button>
                </>
              )}
              {contrat.statut === 'termine' && contrat.id === contrats[0]?.id && (
                <button
                  onClick={() => setModalProlonger(contrat)}
                  className="flex items-center gap-1.5 text-xs border border-gray-200 text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-100 transition-colors"
                  title="Reprendre le suivi sur ce même contrat, avec une nouvelle date de fin"
                >
                  <RefreshCw size={12} />
                  Prolonger
                </button>
              )}
              {contrat.statut === 'suspendu' && (
                <button
                  onClick={() => handleReprendre(contrat)}
                  disabled={reprenant}
                  className="flex items-center gap-1.5 text-xs border border-green-200 text-green-600 px-3 py-1.5 rounded-lg hover:bg-green-50 transition-colors disabled:opacity-50"
                  title="Replanifie les séances restantes à partir d'aujourd'hui (ou de la date de reprise prévue si elle est encore à venir)"
                >
                  <RefreshCw size={12} />
                  {reprenant ? 'Reprise…' : 'Reprendre'}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {modalProlonger && (
        <ModalProlongerContrat
          contrat={modalProlonger}
          participant={participant}
          seancesDuContrat={seances.filter(s => s.contratId === modalProlonger.id)}
          creerSeances={bulkCreerSeances}
          prolonger={prolongerContrat}
          onClose={() => setModalProlonger(null)}
        />
      )}

      {aPlacer && (
        <ModalPlacerSeances
          contrat={aPlacer}
          participant={participant}
          suivi={suiviContrat(aPlacer, seances, today)}
          creerSeances={bulkCreerSeances}
          onClose={() => setAPlacer(null)}
        />
      )}

      {/* Modal génération PDF */}
      {modalPDF && (
        <ModalGenerationContrat
          contrat={modalPDF}
          participant={participant}
          onClose={() => setModalPDF(null)}
        />
      )}

      {/* Modal modification date de fin — supprime réellement les séances
          futures planifiées du contrat au-delà de la nouvelle date, avec
          récapitulatif et confirmation obligatoires (voir ModalModifierDateFin). */}
      {modalDateFin && (
        <ModalModifierDateFin
          contrat={modalDateFin}
          seancesImpacteesPour={nouvelleDateFin => seancesImpacteesPourContrat(modalDateFin, nouvelleDateFin)}
          onConfirmer={(nouvelleDateFin, seancesASupprimer) => handleConfirmerDateFin(modalDateFin, nouvelleDateFin, seancesASupprimer)}
          onCancel={() => setModalDateFin(null)}
        />
      )}

      {/* Dialog confirmation suppression avec séances */}
      {confirmSuppr && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1001 }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <h3 className="font-semibold text-dark">Supprimer ce contrat ?</h3>
            <p className="text-sm text-gray-600">
              Ce contrat a{' '}
              <span className="font-semibold text-dark">
                {confirmSuppr.nbSeances} séance{confirmSuppr.nbSeances > 1 ? 's' : ''} planifiée{confirmSuppr.nbSeances > 1 ? 's' : ''}
              </span>{' '}
              à venir. Voulez-vous les supprimer également ?
            </p>
            <div className="space-y-2">
              <button
                onClick={handleSupprimerAvecSeances}
                disabled={supprimant}
                className="w-full py-2.5 bg-danger text-white rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-40"
              >
                {supprimant ? 'Suppression…' : 'Supprimer le contrat et les séances futures'}
              </button>
              <button
                onClick={handleSupprimerSansSeances}
                disabled={supprimant}
                className="w-full py-2.5 border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40"
              >
                Supprimer uniquement le contrat
              </button>
              <button
                onClick={() => setConfirmSuppr(null)}
                disabled={supprimant}
                className="w-full py-2 text-xs text-gray-400 hover:text-gray-600 transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal mise en pause — date de reprise + suppression des séances
          futures (cutoff aujourd'hui), avec récapitulatif obligatoire. */}
      {modalPause && (
        <ModalMettreEnPause
          seancesASupprimer={seancesImpacteesPourContrat(modalPause, today)}
          onConfirmer={dateReprisePrevue => handleConfirmerPause(modalPause, dateReprisePrevue)}
          onCancel={() => setModalPause(null)}
        />
      )}

      {/* Blocage de reprise — contrat à durée FIXE expiré pendant la pause.
          Refuser sans offrir la sortie serait un cul-de-sac : le crayon qui
          ouvre ModalModifierDateFin est réservé aux contrats actif/a_venir,
          donc un contrat suspendu n'a aucun autre chemin vers cette modale.
          Le bouton ci-dessous est cette sortie. */}
      {blocageReprise && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1005 }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle size={18} className="text-orange-500 flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="font-semibold text-dark">Reprise impossible</h3>
                <p className="text-sm text-gray-600 mt-1.5">
                  Ce contrat a expiré le{' '}
                  <span className="font-semibold text-dark">{formatDateCourt(blocageReprise.dateFinExpiree)}</span>,
                  pendant la pause. Sa date de fin a été fixée à la prescription : elle n'est pas
                  prolongée automatiquement.
                </p>
                <p className="text-xs text-gray-500 mt-2">
                  Corrigez la date de fin, puis reprenez le contrat.
                </p>
              </div>
            </div>
            <div className="space-y-2">
              <button
                onClick={() => { const c = blocageReprise.contrat; setBlocageReprise(null); setModalDateFin(c); }}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-dark transition-colors"
              >
                <Pencil size={13} />
                Corriger la date de fin
              </button>
              <button
                onClick={() => setBlocageReprise(null)}
                className="w-full py-2 text-xs text-gray-400 hover:text-gray-600 transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dialog confirmation "Terminer" avec séances — même mécanisme que la
          suppression de contrat (choix explicite avec/sans séances futures). */}
      {confirmTerminer && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1001 }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <h3 className="font-semibold text-dark">Terminer ce contrat ?</h3>
            <p className="text-sm text-gray-600">
              Ce contrat a{' '}
              <span className="font-semibold text-dark">
                {confirmTerminer.nbSeances} séance{confirmTerminer.nbSeances > 1 ? 's' : ''} planifiée{confirmTerminer.nbSeances > 1 ? 's' : ''}
              </span>{' '}
              à venir. Voulez-vous les supprimer également ?
            </p>
            <div className="space-y-2">
              <button
                onClick={handleTerminerAvecSeances}
                disabled={terminant}
                className="w-full py-2.5 bg-danger text-white rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-40"
              >
                {terminant ? 'Suppression…' : 'Terminer et supprimer les séances futures'}
              </button>
              <button
                onClick={handleTerminerSansSeances}
                disabled={terminant}
                className="w-full py-2.5 border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40"
              >
                Terminer en conservant les séances futures
              </button>
              <button
                onClick={() => setConfirmTerminer(null)}
                disabled={terminant}
                className="w-full py-2 text-xs text-gray-400 hover:text-gray-600 transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
