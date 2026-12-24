// api/_lib/renouvellementContrats.ts
//
// Renouvellement automatique et silencieux des contrats à durée
// indéterminée (contrats.duree_indeterminee = true) : prolonge date_fin d'un
// an et génère les séances de la nouvelle période. Décision produit :
// aucune notification à Pierre, le contrat existant est prolongé (même id,
// jamais de nouveau contrat créé).
//
// Rythme : lu dans l'agenda du contrat (deduireRythme, src/lib/rythmeContrat.ts)
// depuis le 21/12/2026. Jusque-là, il venait EXCLUSIVEMENT des colonnes du
// contrat (jours_fixe, durees_seances, heure_debut), saisies à la création et
// jamais mises à jour : le renouvellement recréait une année de séances sur des
// jours et à une heure (souvent 08:00) que le praticien n'utilisait plus
// (retour de Pierre du 20/12, « des jours qui sautent » ; 15 suivis sur 20
// concernés au 08/12). Une séance déplacée une seule fois ne compte toujours
// pas (un créneau doit revenir 3 semaines sur les 4 dernières) ; un agenda
// irrégulier laisse le contrat faire foi. Les colonnes du contrat
// restent le repli quand l'agenda ne dit rien de net, et sont remises d'accord
// avec le rythme lu. Si ni l'agenda ni jours_fixe ne donnent de rythme, le contrat est à jours variables (réponse de
// Pierre du 23/12/2026) : seule sa date de fin avance. Avant, il n'était jamais prolongé.
//
// L'adresse et les coordonnées d'une séance ne sont pas des colonnes du
// contrat : elles sont lues sur le PARTICIPANT au moment du renouvellement
// (participants.adresse_rue / adresse_code_postal / adresse_ville /
// coordonnees_lat / coordonnees_lng), exactement comme le fait la création
// manuelle (ModalInsererPatient.tsx, PlanningGrilleView.tsx) — l'adresse
// actuelle du bénéficiaire, jamais un instantané figé dans une séance
// passée.
//
// Réutilise genererDatesSeances (src/utils/horaires.ts), la même primitive
// que l'écran manuel, pour générer les dates de chaque jour du motif.
//
// Idempotence : chaque séance générée est vérifiée contre les séances déjà
// en base pour ce contrat (participant+contrat+date, hors annulées — voir
// supabase/migrations/20260622_unique_seances_patient.sql) avant insertion.
// L'extension de date_fin est elle-même sans effet si rejouée : une fois
// prolongée d'un an, le contrat sort immédiatement de la fenêtre de
// sélection et n'est plus resélectionné avant sa prochaine échéance réelle.

import type { SupabaseClient } from '@supabase/supabase-js';
import { ajouterJoursCalendaires } from '../../src/utils/horaires.js';
import { ajouterAns, aujourdhui } from '../../src/lib/dates.js';
import { deduireRythme, genererSeancesDuRythme, colonnesDuRythme, contratDiffereDuRythme, type Rythme } from '../../src/lib/rythmeContrat.js';
import { estAbsence } from '../../src/lib/absences.js';
import { ferieChome, lireReglagesFeries } from '../../src/lib/joursFeries.js';
import { chargerIdsParticipantsArchives, exclureBeneficiairesArchives } from './participantsArchives.js';

// Marge de sécurité avant l'échéance réelle : le job sélectionne les
// contrats à durée indéterminée dont date_fin tombe dans les N prochains
// jours (pas seulement ceux déjà à échéance), pour ne jamais dépendre d'une
// exécution au jour près (jour férié, incident, cron en retard...).
export const MARGE_RENOUVELLEMENT_JOURS = 5;

export type Periodicite = 'semaine' | 'deux_semaines' | 'trois_semaines';

export interface ContratEligible {
  id: string;
  participant_id: string;
  praticien_id: string | null;
  date_debut: string;
  date_fin: string;
  periodicite: string | null;
  jours_fixe: string[] | null;
  nb_seances_semaine: number;
  durees_seances: number[] | null;
  heure_debut: string | null;
  /** Heure de chaque jour ; null = heure_debut tous les jours. */
  heures_seances?: string[] | null;
}

export interface NouvelleSeance {
  participant_id: string;
  praticien_id: string | null;
  contrat_id: string;
  date: string;
  heure_debut: string;
  heure_fin: string;
  duree_minutes: number;
  type: 'seance';
  statut: 'planifiee';
  adresse: string | null;
  coordonnees: { lat: number; lng: number } | null;
}

export type ResultatRenouvellement =
  | {
      contratId: string;
      ancienneDateFin: string;
      nouvelleDateFin: string;
      seancesCreees: number;
      /** 'agenda' si le rythme a été lu dans les séances, 'contrat' sinon. */
      sourceRythme: 'agenda' | 'contrat';
    }
  | { contratId: string; erreur: string };

// Nouvelle échéance : +1 an, jour et mois identiques (cohérent avec la
// génération initiale du formulaire — voir ContratNouveauPage.tsx). Calcul de
// calendrier pur (src/lib/dates.ts, 20/12/2026) : `new Date('AAAA-MM-JJ')` relu
// à l'heure locale reculait d'un jour sur un serveur à l'ouest de Greenwich, et
// l'écran ne donnait pas la même échéance pour un 29/02.
export function calculerNouvelleDateFin(dateFinActuelle: string): string {
  return ajouterAns(dateFinActuelle, 1);
}

// Point de départ de la génération pour la nouvelle période : le lendemain
// de l'ancienne date_fin, sans jamais remonter avant aujourd'hui — un
// contrat déjà expiré depuis longtemps (remédiation) ne doit générer aucune
// séance dans le passé, seulement à partir de maintenant. Même principe que
// creerDatesRecurrentes (PlanningGrilleView.tsx) : `dateDebut > today ?
// dateDebut : today`.
export function calculerDebutGeneration(ancienneDateFin: string, aujourdhuiStr: string): string {
  const lendemain = ajouterJoursCalendaires(ancienneDateFin, 1);
  return lendemain > aujourdhuiStr ? lendemain : aujourdhuiStr;
}

// Fonction pure : séances à créer pour prolonger un contrat selon son rythme
// (deduireRythme), sans aucun accès réseau — testable directement (voir
// renouvellementContrats.test.ts).
export function calculerSeancesARenouveler(params: {
  datesCouvertes: Set<string> | string[];
  debutGeneration: string;
  finGeneration: string;
  periodicite: Periodicite;
  rythme: Rythme;
  participantId: string;
  praticienId: string | null;
  contratId: string;
  adresse: string | null;
  coordonnees: { lat: number; lng: number } | null;
}): NouvelleSeance[] {
  const { datesCouvertes, debutGeneration, finGeneration, periodicite, rythme, participantId, praticienId, contratId, adresse, coordonnees } = params;
  return genererSeancesDuRythme({ rythme, debut: debutGeneration, fin: finGeneration, periodicite, datesCouvertes })
    .map(s => ({
      participant_id: participantId,
      praticien_id: praticienId,
      contrat_id: contratId,
      date: s.date,
      heure_debut: s.heureDebut,
      heure_fin: s.heureFin,
      duree_minutes: s.dureeMinutes,
      type: 'seance' as const,
      statut: 'planifiee' as const,
      adresse,
      coordonnees,
    }));
}

// Jours où ce praticien ne travaille pas : fériés qu'il a décochés dans ses Paramètres, absences posées dans l'agenda
// (23/12/2026). Avant, le renouvellement de nuit y plaçait des séances sans que personne ne puisse le voir. Les autres
// fériés sont créés, comme à l'écran. Une lecture en échec arrête ce contrat : il sera repris au passage suivant.
async function chargerJoursNonTravailles(supabase: SupabaseClient, praticienId: string | null, depuis: string): Promise<(date: string) => boolean> {
  if (!praticienId) return () => false;
  const [reglages, evenements] = await Promise.all([
    supabase.from('praticiens').select('feries_territoire, feries_non_travailles').eq('id', praticienId),
    supabase.from('evenements_agenda').select('date, type, heure_debut, heure_fin').eq('praticien_id', praticienId).eq('type', 'indisponibilite').gte('date', depuis),
  ]);
  if (reglages.error) throw new Error(reglages.error.message);
  if (evenements.error) throw new Error(evenements.error.message);
  const feries = lireReglagesFeries(reglages.data?.[0]);
  const absents = new Set((evenements.data ?? [])
    .filter(e => estAbsence({ type: e.type, heureDebut: e.heure_debut ?? '', heureFin: e.heure_fin ?? '' }))
    .map(e => String(e.date)));
  return date => absents.has(date) || ferieChome(date, feries);
}

// Contrats candidats : durée indéterminée, actifs, dont date_fin tombe à ou
// avant seuilDateFin (le cron passe aujourd'hui+marge, le script de
// remédiation passe hier — voir les deux appelants).
//
// Les contrats d'un bénéficiaire ARCHIVÉ sont exclus : il n'est plus suivi, donc rien à
// prolonger ni à planifier. Le contrat lui-même n'est pas touché (il garde son statut
// et sa date de fin) : au désarchivage, le prochain passage du cron le prend en charge
// sans réparation. Si l'état d'archivage ne peut pas être lu, la fonction LÈVE — elle ne
// renvoie pas la liste complète (voir participantsArchives.ts).
export async function chargerContratsEligibles(supabase: SupabaseClient, seuilDateFin: string): Promise<ContratEligible[]> {
  const { data, error } = await supabase
    .from('contrats')
    .select('id, participant_id, praticien_id, date_debut, date_fin, periodicite, jours_fixe, nb_seances_semaine, durees_seances, heure_debut, heures_seances')
    .eq('duree_indeterminee', true)
    .eq('statut', 'actif')
    .lte('date_fin', seuilDateFin);

  // Rendait une liste vide : « rien à renouveler », et des contrats s'arrêtaient sans que personne le sache.
  if (error) throw new Error(`Contrats à renouveler illisibles : ${error.message}`);
  const contrats = (data ?? []) as ContratEligible[];
  if (contrats.length === 0) return [];

  const archives = await chargerIdsParticipantsArchives(supabase, contrats.map(c => c.participant_id));
  return exclureBeneficiairesArchives(contrats, archives);
}

interface AdresseParticipant {
  adresse: string | null;
  coordonnees: { lat: number; lng: number } | null;
}

async function chargerAdresseParticipant(supabase: SupabaseClient, participantId: string): Promise<AdresseParticipant> {
  const { data } = await supabase
    .from('participants')
    .select('adresse_rue, adresse_code_postal, adresse_ville, coordonnees_lat, coordonnees_lng')
    .eq('id', participantId);

  const row = data?.[0] as {
    adresse_rue: string | null;
    adresse_code_postal: string | null;
    adresse_ville: string | null;
    coordonnees_lat: number | null;
    coordonnees_lng: number | null;
  } | undefined;

  if (!row) return { adresse: null, coordonnees: null };

  const adresse = [row.adresse_rue, row.adresse_code_postal, row.adresse_ville].filter(Boolean).join(', ') || null;
  const coordonnees = row.coordonnees_lat != null && row.coordonnees_lng != null
    ? { lat: row.coordonnees_lat, lng: row.coordonnees_lng }
    : null;

  return { adresse, coordonnees };
}

// Renouvelle un seul contrat : insère d'abord les nouvelles séances (étape
// idempotente, sans effet si rejouée), puis prolonge date_fin — dans cet
// ordre précis pour qu'un échec entre les deux étapes laisse le contrat
// resélectionnable au prochain passage plutôt que "renouvelé" sans aucune
// séance pour la nouvelle période. Le rythme lu dans l'agenda est écrit sur
// le contrat dans la même mise à jour que date_fin. Sans rythme (ni agenda
// ni jours_fixe), seule date_fin avance.
export async function renouvelerUnContrat(
  supabase: SupabaseClient,
  contrat: ContratEligible,
  aujourdhuiStr: string,
): Promise<ResultatRenouvellement> {
  const nouvelleDateFin = calculerNouvelleDateFin(contrat.date_fin);
  const debutGeneration = calculerDebutGeneration(contrat.date_fin, aujourdhuiStr);

  const [seancesResult, adresseParticipant, nonTravaille] = await Promise.all([
    // Annulées comprises : elles comptent pour le rythme (deduireRythme), pas pour les dates déjà pourvues.
    supabase.from('seances').select('date, heure_debut, heure_fin, duree_minutes, statut, type').eq('contrat_id', contrat.id),
    chargerAdresseParticipant(supabase, contrat.participant_id),
    chargerJoursNonTravailles(supabase, contrat.praticien_id, debutGeneration),
  ]);

  if (seancesResult.error) return { contratId: contrat.id, erreur: seancesResult.error.message };

  type LigneSeance = { date: string; heure_debut: string | null; heure_fin: string | null; duree_minutes: number | null; statut: string; type: string | null };
  const lignes = (seancesResult.data ?? []) as LigneSeance[];
  const datesCouvertes = new Set(lignes.filter(r => r.statut !== 'annulee').map(r => r.date));

  const periodicite = (contrat.periodicite as Periodicite) ?? 'semaine';
  const contratRythme = {
    dateDebut: contrat.date_debut,
    joursFixe: (contrat.jours_fixe ?? []).filter((j): j is string => !!j),
    dureesSeances: contrat.durees_seances && contrat.durees_seances.length > 0 ? contrat.durees_seances : [45],
    heureDebut: contrat.heure_debut,
    heuresSeances: contrat.heures_seances,
    periodicite,
    nbSeancesSemaine: contrat.nb_seances_semaine,
  };
  const rythme = deduireRythme({
    contrat: contratRythme,
    seances: lignes.map(r => ({ date: r.date, heureDebut: r.heure_debut ?? '', heureFin: r.heure_fin, dureeMinutes: r.duree_minutes, statut: r.statut, type: r.type ?? 'seance' })),
    avant: debutGeneration,
  });
  // Aucun créneau : contrat à jours variables (23/12/2026). Il se prolonge, sans créer de séance : le praticien les place.

  const nouvellesSeances = calculerSeancesARenouveler({
    datesCouvertes,
    debutGeneration,
    finGeneration: nouvelleDateFin,
    periodicite,
    rythme,
    participantId: contrat.participant_id,
    praticienId: contrat.praticien_id,
    contratId: contrat.id,
    adresse: adresseParticipant.adresse,
    coordonnees: adresseParticipant.coordonnees,
  }).filter(s => !nonTravaille(s.date));

  if (nouvellesSeances.length > 0) {
    const { error: insertError } = await supabase.from('seances').insert(nouvellesSeances);
    if (insertError) return { contratId: contrat.id, erreur: insertError.message };
  }

  const colonnes = rythme.source === 'agenda' && contratDiffereDuRythme(contratRythme, rythme) ? colonnesDuRythme(rythme) : null;
  const { error: updateError } = await supabase
    .from('contrats')
    .update({ date_fin: nouvelleDateFin, ...(colonnes ?? {}) })
    .eq('id', contrat.id);
  if (updateError) return { contratId: contrat.id, erreur: updateError.message };

  return {
    contratId: contrat.id,
    ancienneDateFin: contrat.date_fin,
    nouvelleDateFin,
    seancesCreees: nouvellesSeances.length,
    sourceRythme: rythme.source,
  };
}

// Orchestrateur commun au cron et au script de remédiation : charge les
// contrats éligibles pour le seuil donné et les renouvelle un par un.
// Séquentiel plutôt qu'en parallèle : plus simple à raisonner pour
// l'idempotence, et le volume de contrats à durée indéterminée n'a aucune
// raison d'être assez grand pour que ça pose un problème de latence.
export async function renouvelerContratsEligibles(
  supabase: SupabaseClient,
  seuilDateFin: string,
  aujourdhuiStr: string = aujourdhui(),
): Promise<ResultatRenouvellement[]> {
  const contrats = await chargerContratsEligibles(supabase, seuilDateFin);
  const resultats: ResultatRenouvellement[] = [];
  for (const contrat of contrats) {
    try {
      resultats.push(await renouvelerUnContrat(supabase, contrat, aujourdhuiStr));
    } catch (err) {
      resultats.push({ contratId: contrat.id, erreur: err instanceof Error ? err.message : String(err) });
    }
  }
  return resultats;
}
