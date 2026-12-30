import type { CSSProperties } from 'react';
import { format } from 'date-fns';
import { resumeAnnonces, libelleCompactAnnonces } from './coursCollectifs';
import { estAbsence, periodesAbsence } from './absences';
import { notesApresReport } from './memoSeance';
import { genererDatesSeances, datesManquantes } from '../utils/horaires';
import {
  LABEL_TYPE, LABEL_TYPE_EVENEMENT, getCouleurEvenement, couleurCategorieDe, titreEvenementSeance, heureToDate, formatDate,
  CLE_JOUR_PAR_DOW, CLE_JOUR_CAPITALISE_PAR_DOW, windowsDispoPourJour,
  type CalEvent, type DropPendant,
} from './agendaCommun';
import type {
  Seance, Participant, Contrat, Indisponibilite, EvenementAgenda, CoursCollectif, ParticipationCoursCollectif, OrganisationData,
} from '../types';

// Logique pure de l'agenda desktop (AgendaV2Page.tsx), sortie du composant
// en décembre 2026 (lots Q-11/Q-71) pour être testée sans react-big-calendar.
// Copie exacte des calculs qui vivaient dans la page : aucun changement de
// comportement, en particulier sur les dates (date-fns `format`, heure locale).

type PersonneNommee = Pick<Participant, 'prenom' | 'nom'>;

/** Liste des bénéficiaires de la colonne de gauche : recherche, filtre par zone, tri par nom. */
export function filtrerBeneficiaires<P extends Pick<Participant, 'id' | 'prenom' | 'nom'>>(
  participantsActifs: P[],
  recherche: string,
  zonesFiltreIds: Set<string>,
  zoneDePatient: (participantId: string) => { id: string } | undefined,
): P[] {
  const q = recherche.toLowerCase().trim();
  return [...participantsActifs]
    .filter(p => !q || `${p.prenom} ${p.nom}`.toLowerCase().includes(q))
    // Aucune zone cochée = toutes les zones (pas de filtrage).
    .filter(p => zonesFiltreIds.size === 0 || (() => {
      const zone = zoneDePatient(p.id);
      return !!zone && zonesFiltreIds.has(zone.id);
    })())
    .sort((a, b) => a.nom.localeCompare(b.nom));
}

export function libelleFiltreZones(nbZones: number): string {
  return nbZones === 0
    ? 'Toutes les zones'
    : `${nbZones} zone${nbZones > 1 ? 's' : ''} sélectionnée${nbZones > 1 ? 's' : ''}`;
}

/** Séances, événements d'agenda et cours collectifs (non annulés) mis au format du calendrier. */
export function construireEvenementsCalendrier(
  seances: Seance[],
  evenements: EvenementAgenda[],
  coursCollectifs: CoursCollectif[],
  participations: ParticipationCoursCollectif[],
  participantMap: Map<string, PersonneNommee>,
): CalEvent[] {
  const eventsSeances: CalEvent[] = seances.map(s => {
    const p = participantMap.get(s.participantId);
    return {
      id: s.id,
      title: titreEvenementSeance(s, p),
      start: heureToDate(s.date, s.heureDebut),
      end: heureToDate(s.date, s.heureFin),
      kind: 'seance',
      resource: s,
    };
  });
  // Une absence est une bande au-dessus des jours, pas un bloc de 24 h qui cacherait les séances.
  const eventsAbsences: CalEvent[] = periodesAbsence(evenements).map(p => ({
    id: p[0].id,
    title: `Absent : ${p[0].titre}`,
    start: heureToDate(p[0].date, '00:00'),
    end: heureToDate(p[p.length - 1].date, '23:59'),
    allDay: true,
    kind: 'evenement',
    resource: p[0],
  }));
  const eventsAgenda: CalEvent[] = evenements.filter(e => !estAbsence(e)).map(e => ({
    id: e.id,
    title: `${LABEL_TYPE_EVENEMENT[e.type]} — ${e.titre}`,
    start: heureToDate(e.date, e.heureDebut),
    end: heureToDate(e.date, e.heureFin),
    kind: 'evenement',
    resource: e,
  }));
  const eventsCoursCollectifs: CalEvent[] = coursCollectifs
    .filter(c => c.statut !== 'annule')
    .map(c => {
      const fin = new Date(heureToDate(c.date, c.heureDebut).getTime() + c.dureeMinutes * 60000);
      const participantsDuCours = participations.filter(p => p.coursId === c.id);
      const nbParticipants = participantsDuCours.length;
      // Cours à venir : où en sont les réponses des bénéficiaires (✓ viennent, ✗ ne viennent pas,
      // ? sans réponse), pour anticiper sans ouvrir chaque cours.
      const annonces = c.statut === 'planifie' ? libelleCompactAnnonces(resumeAnnonces(participantsDuCours)) : '';
      return {
        id: c.id,
        title: `${c.titre} — ${nbParticipants} participant${nbParticipants > 1 ? 's' : ''}${annonces ? ` · ${annonces}` : ''}`,
        start: heureToDate(c.date, c.heureDebut),
        end: fin,
        kind: 'cours_collectif',
        resource: c,
      };
    });
  return [...eventsSeances, ...eventsAbsences, ...eventsAgenda, ...eventsCoursCollectifs];
}

export function nomBeneficiaireDe(s: Seance, participantMap: Map<string, PersonneNommee>): string {
  const p = participantMap.get(s.participantId);
  return p ? `${p.prenom} ${p.nom}` : LABEL_TYPE[s.type];
}

// Conflits présentés avant un déplacement ou une modification (23/12/2026, retour de Pierre) : avant, l'action
// était refusée alors que la création, elle, laissait passer outre.
export function messageConflits(
  conflits: { date: string; occupePar: string }[],
  participantMap: Map<string, Pick<Participant, 'prenom'>>,
): string {
  const detail = conflits.slice(0, 5)
    .map(c => `${formatDate(c.date)} (${participantMap.get(c.occupePar)?.prenom ?? 'une autre séance'})`)
    .join(', ');
  const reste = conflits.length > 5 ? ` et ${conflits.length - 5} autre${conflits.length > 6 ? 's' : ''}` : '';
  return conflits.length === 1
    ? `Ce créneau est déjà pris le ${detail}.`
    : `Le créneau est déjà pris à ${conflits.length} dates : ${detail}${reste}.`;
}

// Événement fantôme affiché pendant le survol du calendrier par un
// bénéficiaire glissé — doit être un vrai objet Seance pour que
// eventPropGetter/getCouleurEvenement fonctionnent sans cas particulier.
// `debut` est l'heure courante, passée par l'appelant.
export function evenementFantome(
  beneficiaire: Pick<Participant, 'id' | 'prenom' | 'nom'> | null,
  contrat: Pick<Contrat, 'id' | 'dureeMinutes'> | undefined,
  debut: Date,
): CalEvent {
  const duree = contrat?.dureeMinutes ?? 45;
  const fin = new Date(debut.getTime() + duree * 60000);
  const seanceFantome: Seance = {
    id: 'apercu-externe',
    participantId: beneficiaire?.id ?? '',
    contratId: contrat?.id,
    date: format(debut, 'yyyy-MM-dd'),
    heureDebut: format(debut, 'HH:mm'),
    heureFin: format(fin, 'HH:mm'),
    dureeMinutes: duree,
    type: 'seance',
    statut: 'planifiee',
    adresse: '',
  };
  return {
    id: 'apercu-externe',
    title: beneficiaire ? `${beneficiaire.prenom} ${beneficiaire.nom}` : '…',
    start: debut,
    end: fin,
    kind: 'seance',
    resource: seanceFantome,
  };
}

// Fond de grille horaire (étape 5, voir l'en-tête d'AgendaV2Page.tsx) :
// disponibilités du bénéficiaire sélectionné (teal clair de la charte,
// #0d9488 à faible opacité — pas le vert générique de FrisePlanningJour.tsx,
// trop pâle pour être vraiment visible ici) + indisponibilités de Pierre
// (hachuré, couleurs identiques à l'ancienne grille). Les deux peuvent se
// superposer (ex : Pierre indisponible sur une plage où le bénéficiaire a
// déclaré une dispo) : backgroundColor et backgroundImage sont deux
// propriétés CSS distinctes qui se superposent nativement, reproduisant le
// même empilement que les deux calques absolus de l'ancienne grille — pas
// besoin de choisir une priorité entre les deux.
export function styleCreneau(
  date: Date,
  indisposDuJour: (jour: Indisponibilite['jour']) => Pick<Indisponibilite, 'heureDebut' | 'heureFin'>[],
  orgSelectionne: OrganisationData | null,
): { style?: CSSProperties } {
  const dow = date.getDay();
  const heure = format(date, 'HH:mm');
  const style: CSSProperties = {};

  // Indisponibilités de Pierre — toujours affichées, indépendamment du
  // bénéficiaire sélectionné.
  const jourIndispo = CLE_JOUR_PAR_DOW[dow] as Indisponibilite['jour'];
  const enIndispo = indisposDuJour(jourIndispo).some(i => heure >= i.heureDebut && heure < i.heureFin);
  if (enIndispo) {
    style.backgroundImage = 'repeating-linear-gradient(45deg,#fee2e2,#fee2e2 3px,#fef2f2 3px,#fef2f2 9px)';
    style.opacity = 0.85;
  }

  // Disponibilités du bénéficiaire sélectionné — mode strict : rien si ce
  // jour n'a pas de créneau réellement saisi (windowsDispoPourJour).
  if (orgSelectionne) {
    const jourDispo = CLE_JOUR_CAPITALISE_PAR_DOW[dow];
    const windows = windowsDispoPourJour(orgSelectionne, jourDispo);
    const enDispo = windows.some(w => heure >= w.debut && heure < w.fin);
    if (enDispo) style.backgroundColor = 'rgba(13, 148, 136, 0.16)'; // #0d9488 (teal charte) à 16% d'opacité
  }

  return Object.keys(style).length > 0 ? { style } : {};
}

export function styleEvenementCalendrier(
  event: CalEvent,
  participantSelectionne: Pick<Participant, 'id'> | null,
  categories: { id: string; couleur: string }[],
): { style: CSSProperties } {
  // Événements d'agenda : couleur choisie librement par Pierre
  // (evenement.couleur), mais bordure en tirets systématique —
  // quelle que soit la couleur retenue, ce trait distinctif
  // suffit à ne jamais confondre le bloc avec une vraie séance
  // patient (bordure pleine) au premier coup d'œil.
  if (event.kind === 'evenement') {
    return {
      style: {
        backgroundColor: event.resource.couleur,
        border: '1px dashed rgba(0,0,0,0.45)',
        borderRadius: 6,
        color: 'white',
        fontSize: 12,
      },
    };
  }
  // Cours collectif : couleur dédiée (magenta), jamais utilisée
  // ailleurs dans ce calendrier — distinct au premier coup
  // d'œil d'une séance individuelle ou d'un événement d'agenda
  // (dont la couleur est libre mais toujours en tirets).
  if (event.kind === 'cours_collectif') {
    return {
      style: {
        backgroundColor: '#DB2777',
        opacity: event.resource.statut === 'realise' ? 1 : 0.85,
        borderRadius: 6,
        border: 'none',
        color: 'white',
        fontSize: 12,
        fontWeight: 600,
      },
    };
  }
  // Séances déjà existantes du bénéficiaire sélectionné :
  // remplacent la couleur habituelle par statut par un vert
  // (teal #0d9488) — choix assumé, repérer où est ce
  // bénéficiaire prime sur le statut visuel ici. Distinct du
  // fond de disponibilité (même teal, mais à 16% d'opacité sur
  // les créneaux vides — voir styleCreneau) grâce à
  // l'opacité pleine par défaut. Une séance annulée reste
  // néanmoins visuellement distincte (opacité réduite, voir
  // plus bas) même pour ce bénéficiaire — sinon une annulation
  // devient indiscernable d'une séance planifiée tant que sa
  // fiche reste sélectionnée (source de confusion constatée).
  // Uniquement du style, aucun élément ajouté : même prudence
  // que styleCreneau, zéro risque pour le glisser-déposer.
  const estDuBeneficiaireSelectionne = participantSelectionne && event.resource.participantId === participantSelectionne.id;
  return {
    style: {
      backgroundColor: estDuBeneficiaireSelectionne ? '#0d9488' : getCouleurEvenement(event.resource, couleurCategorieDe(event.resource, categories)),
      // L'opacité réduite d'une séance annulée s'applique
      // maintenant aussi au bénéficiaire sélectionné : avant ce
      // correctif, une séance annulée de ce bénéficiaire restait
      // teal plein, indiscernable d'une séance planifiée — ce
      // qui a fait croire à une annulation "qui ne prend pas"
      // alors que la donnée changeait bien en base.
      opacity: event.resource.statut === 'annulee' ? 0.5 : 1,
      borderRadius: 6,
      border: 'none',
      color: 'white',
      fontSize: 12,
    },
  };
}

/**
 * Dates visées par un bénéficiaire déposé sur le calendrier : ce jour seulement, ou le rythme du
 * contrat à partir de là. Jamais hors des dates du contrat.
 */
export function datesDuDepot({ contrat, date }: DropPendant, seulementCeJour: boolean): string[] {
  const jour = format(date, 'yyyy-MM-dd');
  if (seulementCeJour) return jour >= contrat.dateDebut && jour <= contrat.dateFin ? [jour] : [];
  return genererDatesSeances(jour, contrat.dateFin, CLE_JOUR_PAR_DOW[date.getDay()], contrat.periodicite ?? 'semaine', contrat.dateDebut);
}

/**
 * Séances à créer après un dépôt confirmé : dates de la série du contrat à
 * partir du jour déposé, moins celles déjà planifiées et celles écartées dans
 * la modale de confirmation.
 */
export function seancesACreerDepuisDepot(
  depot: DropPendant,
  seances: Seance[],
  heureDebut: string,
  heureFin: string,
  duree: number,
  datesExclues: string[],
  seulementCeJour: boolean,
): Omit<Seance, 'id'>[] {
  const { participant, contrat } = depot;
  const datesGenerees = datesDuDepot(depot, seulementCeJour);
  const exclues = new Set(datesExclues);
  const dates = datesManquantes(seances, participant.id, contrat.id, datesGenerees).filter(d => !exclues.has(d));
  const adresse = [participant.adresseRue, participant.adresseCodePostal, participant.adresseVille].filter(Boolean).join(', ');
  return dates.map(d => ({
    participantId: participant.id,
    contratId: contrat.id,
    date: d,
    heureDebut,
    heureFin,
    dureeMinutes: duree,
    type: 'seance' as const,
    statut: 'planifiee' as const,
    adresse,
    coordonnees: participant.coordonnees ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng } : undefined,
  }));
}

export function messageSeancesPlanifiees(nbSeances: number, prenom: string, nbExclues: number): string {
  const ecartees = nbExclues > 0 ? ` (${nbExclues} date${nbExclues > 1 ? 's' : ''} en conflit laissée${nbExclues > 1 ? 's' : ''} de côté)` : '';
  return `${nbSeances} séance${nbSeances > 1 ? 's' : ''} planifiée${nbSeances > 1 ? 's' : ''} pour ${prenom}${ecartees}`;
}

// Reproduit exactement confirmerReport (AgendaPage.tsx, ancien /agenda) : la
// nouvelle séance "planifiee" garde l'heure et l'adresse de l'originale, avec
// une note explicite sur son origine.
export function seanceReportee(
  seance: Seance,
  nouvelleDate: string,
  participant: Pick<Participant, 'coordonnees'> | undefined,
): Omit<Seance, 'id'> {
  return {
    participantId: seance.participantId,
    contratId: seance.contratId,
    type: seance.type,
    date: nouvelleDate,
    heureDebut: seance.heureDebut,
    heureFin: seance.heureFin,
    dureeMinutes: seance.dureeMinutes,
    statut: 'planifiee',
    // Le mémo suit la personne : il restait sur l'ancienne séance (30/12/2026, retour de Pierre).
    ...(seance.objectif ? { objectif: seance.objectif } : {}),
    notes: notesApresReport(seance),
    adresse: seance.adresse,
    coordonnees: seance.coordonnees ?? (participant?.coordonnees ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng } : undefined),
  };
}

/** Contrat affiché dans ModalEditSeance : celui de la séance, à défaut le contrat actif du bénéficiaire. */
export function contratDeSeance<C extends Pick<Contrat, 'id' | 'participantId' | 'statut'>>(
  contrats: C[],
  seance: Pick<Seance, 'contratId' | 'participantId'>,
): C | null {
  return contrats.find(c => c.id === seance.contratId)
    ?? contrats.find(c => c.participantId === seance.participantId && c.statut === 'actif')
    ?? null;
}

/** Titre de la vue Semaine : « 21 – 27 décembre 2026 » ; mois abrégés à cheval sur deux mois, pour tenir sur une ligne. */
export function titreSemaine(debut: Date, fin: Date): string {
  if (debut.getMonth() === fin.getMonth()) {
    return `${debut.getDate()} – ${fin.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  }
  const court = { day: 'numeric', month: 'short' } as const;
  const memeAnnee = debut.getFullYear() === fin.getFullYear();
  return `${debut.toLocaleDateString('fr-FR', memeAnnee ? court : { ...court, year: 'numeric' })} – ${fin.toLocaleDateString('fr-FR', { ...court, year: 'numeric' })}`;
}
