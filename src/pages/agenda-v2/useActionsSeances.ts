import { useState } from 'react';
import { format } from 'date-fns';
import type { EventInteractionArgs } from 'react-big-calendar/lib/addons/dragAndDrop';
import { toast } from 'sonner';
import type { useAgenda } from '../../hooks/useAgenda';
import { trouveChevauchement, addMinutes } from '../../utils/horaires';
import {
  calculerFutures, estDeplacementNoop,
  planDeplacerUnique, planDeplacerSerie, planEditerUnique, planEditerSerie,
  planSupprimerUnique, planSupprimerSerie, planActionSurSelection, avecInfosDeLaReference, executerOperations,
  optionsPorteePourAction, type MiseAJourSeance, type OperationSeance, type PlanSerie,
} from '../../lib/planificationManuelle';
import { formatDate, type CalEvent, type DropPendant, type ChoixSerie } from '../../lib/agendaCommun';
import {
  messageConflits, seancesACreerDepuisDepot, messageSeancesPlanifiees, seanceReportee,
} from '../../lib/agendaV2';
import type { Seance, Participant } from '../../types';

// Une seule règle pour l'ordinateur et le téléphone depuis le 23/12/2026 (EcranAgenda en gardait une copie).
//
// Actions d'écriture sur les séances de l'agenda (création après
// dépôt, déplacement, édition, restauration, suppression, report), sorties
// d'AgendaV2Page.tsx en décembre 2026 (lots Q-11/Q-71) sans changement.
//
// Étape 3 — déplacement via onEventDrop (mécanisme interne de
// react-big-calendar basé sur de vrais événements souris, pas sur le
// glisser-déposer HTML5 natif : aucun risque de retomber sur le bug de
// dataTransfer décrit dans l'en-tête d'AgendaV2Page.tsx).
// Réutilise sans modification lib/planificationManuelle.ts + utils/horaires.ts :
// calculerFutures, estDeplacementNoop, planDeplacerUnique, planDeplacerSerie,
// planEditerUnique, planEditerSerie, planSupprimerUnique, planSupprimerSerie,
// executerOperations, trouveChevauchement, messageErreurSeance (déjà branché
// dans modifierSeance/supprimerSeance de useAgenda). Aucun INSERT possible sur
// ce chemin : OperationSeance n'a pas de variante 'create'.

/** Conflits à confirmer avant d'écrire : `confirmer` fait l'action quand même. */
interface ConflitAConfirmer { message: string; confirmer: () => Promise<void> }

type Agenda = ReturnType<typeof useAgenda>;

interface Options extends Pick<Agenda, 'seances' | 'bulkCreerSeances' | 'modifierSeance' | 'supprimerSeance' | 'creerSeance'> {
  participantMap: Map<string, Participant>;
}

export function useActionsSeances({
  seances, bulkCreerSeances, modifierSeance, supprimerSeance, creerSeance, participantMap,
}: Options) {
  const [dropPendant, setDropPendant] = useState<DropPendant | null>(null);
  const [choixSerie, setChoixSerie] = useState<ChoixSerie | null>(null);
  const [choixSerieLoading, setChoixSerieLoading] = useState(false);

  const [conflitAConfirmer, setConflitAConfirmer] = useState<ConflitAConfirmer | null>(null);

  /** Exécute le plan, ou présente ses conflits et le refait sans les bloquer si le praticien confirme. */
  async function appliquerPlan(
    planifier: (accepterConflits: boolean) => PlanSerie,
    message: (nb: number) => string,
    completer: (ops: OperationSeance[]) => OperationSeance[] = ops => ops,
    accepterConflits = false,
  ) {
    const plan = planifier(accepterConflits);
    if (!plan.ok) {
      setConflitAConfirmer({
        message: messageConflits(plan.conflits, participantMap),
        confirmer: () => appliquerPlan(planifier, message, completer, true),
      });
      return;
    }
    const nb = await executerOperations(completer(plan.operations), modifierSeance, supprimerSeance);
    if (nb > 0) toast.success(message(nb));
  }

  async function handleConfirmerCreation(heureDebut: string, duree: number, datesExclues: string[], seulementCeJour: boolean) {
    if (!dropPendant) return;
    const { participant } = dropPendant;
    const heureFin = addMinutes(heureDebut, duree);
    const data = seancesACreerDepuisDepot(dropPendant, seances, heureDebut, heureFin, duree, datesExclues, seulementCeJour);
    if (!data.length) { toast.error('Aucune séance à créer (déjà planifiées ou aucune date disponible).'); setDropPendant(null); return; }

    // Chevauchement déjà présenté dans la modale, qui laisse l'enseignant
    // créer malgré un conflit ou écarter les dates en conflit (retour de
    // Pierre, 28/11/2026) : ignorerChevauchements traduit ce choix explicite. bulkCreerSeances traduit déjà toute erreur
    // Postgres brute via messageErreurSeance (useAgenda.ts).
    await bulkCreerSeances(data, { ignorerChevauchements: true });
    toast.success(messageSeancesPlanifiees(data.length, participant.prenom, datesExclues.length));
    setDropPendant(null);
  }

  // Déplace une séance existante (glisser un événement du calendrier) — passe
  // par de vrais événements souris internes à react-big-calendar (Selection),
  // pas par le glisser-déposer HTML5 natif : le bug de dataTransfer (voir
  // l'en-tête d'AgendaV2Page.tsx) ne s'applique pas à ce chemin. Si le créneau a
  // d'autres occurrences futures (calculerFutures), demande la portée avant
  // d'appliquer quoi que ce soit — jamais de choix par défaut sur un
  // déplacement de masse. executerOperations n'accepte pas de fonction de
  // création : un INSERT est structurellement impossible ici.
  async function handleEventDrop({ event, start }: EventInteractionArgs<CalEvent>) {
    // Les événements d'agenda ne sont pas glissables (draggableAccessor du
    // calendrier) — ce garde-fou est une ceinture de sécurité, jamais censé se
    // déclencher.
    if (event.kind !== 'seance') return;
    const s = event.resource;
    const nouvelleDateObj = new Date(start);
    const nouvelleDate = format(nouvelleDateObj, 'yyyy-MM-dd');
    const heureDebut = format(nouvelleDateObj, 'HH:mm');
    const heureFin = addMinutes(heureDebut, s.dureeMinutes);
    if (estDeplacementNoop(s, nouvelleDate, heureDebut, heureFin)) return;

    const jourLabel = nouvelleDateObj.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
    const futures = calculerFutures(seances, s);

    const deplacerUnique = () => appliquerPlan(
      force => {
        const conflit = force ? null : trouveChevauchement(seances, { date: nouvelleDate, heureDebut, heureFin }, s.id);
        return conflit
          ? { ok: false, conflits: [{ date: nouvelleDate, occupePar: conflit.participantId }] }
          : { ok: true, operations: [planDeplacerUnique(s, nouvelleDate, heureDebut, heureFin)] };
      },
      () => `Séance déplacée au ${jourLabel} ${heureDebut}`,
    );

    if (futures.length <= 1) {
      await deplacerUnique();
      return;
    }

    const dowCible = nouvelleDateObj.getDay();
    setChoixSerie({
      titre: `Déplacer au ${jourLabel} ${heureDebut}`,
      futures,
      seanceRefId: s.id,
      optionsDisponibles: optionsPorteePourAction({ type: 'deplacer', dowCible, heureDebut }),
      onUnique: deplacerUnique,
      onSerie: () => appliquerPlan(
        force => planDeplacerSerie(seances, futures, dowCible, heureDebut, force),
        nb => `${nb} séances déplacées au ${jourLabel} ${heureDebut}`,
      ),
      onSelection: ids => appliquerPlan(
        force => planActionSurSelection(seances, ids, { type: 'deplacer', dowCible, heureDebut }, force),
        nb => `${nb} séance${nb > 1 ? 's' : ''} déplacée${nb > 1 ? 's' : ''} au ${jourLabel} ${heureDebut}`,
      ),
    });
  }

  // Enregistre les modifications saisies dans ModalEditSeance — même logique
  // de portée que le déplacement. Faux si l'écriture a échoué : la fenêtre reste ouverte, avec les notes saisies.
  async function handleEnregistrerSeance(seance: Seance, updates: MiseAJourSeance): Promise<boolean> {
    const futures = calculerFutures(seances, seance);

    const enregistrerUnique = async () => {
      if (await executerOperations([planEditerUnique(seance, updates)], modifierSeance, supprimerSeance) === 0) return false;
      toast.success('Séance modifiée');
      return true;
    };

    if (futures.length <= 1) return enregistrerUnique();

    const dowCible = new Date(updates.date + 'T12:00').getDay();
    setChoixSerie({
      titre: 'Modifier la séance',
      futures,
      seanceRefId: seance.id,
      // Annuler "et toutes les suivantes" a causé l'incident du 07/07/2026
      // (14 séances annulées d'un coup pour 2 voulues) :
      // optionsPorteePourAction retire 'serie' pour ce cas précis (voir
      // planificationManuelle.ts) — inchangé pour les autres statuts.
      optionsDisponibles: optionsPorteePourAction({ type: 'editer', dowCible, updates }),
      onUnique: async () => { await enregistrerUnique(); },
      onSerie: () => appliquerPlan(
        force => planEditerSerie(seances, futures, dowCible, updates, force),
        nb => `${nb} séances modifiées`,
        ops => avecInfosDeLaReference(ops, seance.id, updates),
      ),
      onSelection: ids => appliquerPlan(
        force => planActionSurSelection(seances, ids, { type: 'editer', dowCible, updates }, force),
        nb => `${nb} séance${nb > 1 ? 's' : ''} modifiée${nb > 1 ? 's' : ''}`,
        ops => avecInfosDeLaReference(ops, seance.id, updates),
      ),
    });
    return true;
  }

  // Raccourci "↩ Restaurer" (bouton dédié dans ModalEditSeance, séance déjà
  // annulée) — toujours "cette séance uniquement", jamais de choix série :
  // pas besoin de calculerFutures/choixSerie ici, donc structurellement
  // insensible au bug corrigé dans trouverSerieRecurrente.
  async function handleRestaurerSeance(seance: Seance) {
    const restaurees = await executerOperations(
      [planEditerUnique(seance, {
        date: seance.date, heureDebut: seance.heureDebut, heureFin: seance.heureFin, dureeMinutes: seance.dureeMinutes,
        statut: 'planifiee', motifAnnulation: undefined, motifAnnulationDetail: undefined,
      })],
      modifierSeance, supprimerSeance,
    );
    if (restaurees > 0) toast.success('Séance restaurée');
  }

  // Supprime une séance — même logique de portée. « Toutes les suivantes »
  // ne touche jamais l'historique (date < celle de l'occurrence supprimée).
  async function handleSupprimerSeance(seance: Seance) {
    const futures = calculerFutures(seances, seance);

    if (futures.length <= 1) {
      if (await executerOperations([planSupprimerUnique(seance)], modifierSeance, supprimerSeance) === 0) return;
      toast.success('Séance supprimée');
      return;
    }

    setChoixSerie({
      titre: 'Supprimer la séance',
      futures,
      seanceRefId: seance.id,
      optionsDisponibles: optionsPorteePourAction({ type: 'supprimer' }),
      onUnique: async () => {
        if (await executerOperations([planSupprimerUnique(seance)], modifierSeance, supprimerSeance) === 0) return;
        toast.success('Séance supprimée');
      },
      onSerie: async () => {
        const nb = await executerOperations(planSupprimerSerie(futures), modifierSeance, supprimerSeance);
        if (nb === 0) return;
        toast.success(`${nb} séances supprimées`);
      },
      onSelection: ids => appliquerPlan(
        () => planActionSurSelection(seances, ids, { type: 'supprimer' }),
        nb => `${nb} séance${nb > 1 ? 's' : ''} supprimée${nb > 1 ? 's' : ''}`,
      ),
    });
  }

  // Reporter une séance — toujours "cette occurrence seule", jamais de choix
  // série (voir le commentaire sur ModalEditSeance.onReporter). Reproduit
  // exactement confirmerReport (AgendaPage.tsx, ancien /agenda) : la séance
  // d'origine passe en statut "reportee" sans changer de date/heure (garde
  // une trace historique fidèle), et une nouvelle séance "planifiee" est
  // créée à la date choisie, avec une note explicite sur son origine.
  //
  // La nouvelle séance D'ABORD (23/12/2026) : si elle est refusée, l'originale reste planifiée au lieu de
  // disparaître du planning. Vrai si le report est complet ; sinon l'erreur a été affichée.
  async function reporterSeance(seance: Seance, nouvelleDate: string): Promise<boolean> {
    try {
      await creerSeance(seanceReportee(seance, nouvelleDate, participantMap.get(seance.participantId)));
    } catch {
      return false;
    }
    return modifierSeance(seance.id, { statut: 'reportee' });
  }

  async function handleReporterSeance(seance: Seance, nouvelleDate: string) {
    if (await reporterSeance(seance, nouvelleDate)) toast.success(`Séance reportée au ${formatDate(nouvelleDate)}`);
  }

  return {
    dropPendant, setDropPendant, choixSerie, setChoixSerie, choixSerieLoading, setChoixSerieLoading,
    conflitAConfirmer, setConflitAConfirmer,
    handleConfirmerCreation, handleEventDrop, handleEnregistrerSeance, handleRestaurerSeance,
    handleSupprimerSeance, handleReporterSeance, reporterSeance,
  };
}
