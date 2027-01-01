// api/cron/rappels.ts
//
// POST|GET /api/cron/rappels — POINT D'ENTRÉE CRON UNIQUE, déclenché toutes
// les heures par un job pg_cron (Supabase, via pg_net).
//
// ⚠️ Le nom du fichier ne dit plus tout ce qu'il fait. Cet endpoint porte
// désormais CINQ traitements sans rapport les uns avec les autres :
//
//   - les rappels patients, à chaque exécution (toutes les heures) ;
//   - le statut des contrats d'après leurs dates, à chaque exécution
//     (voir api/_lib/statutsContrats.ts, migration 20261201120000) ;
//   - la purge des limites de débit de plus d'un jour, à chaque exécution
//     (voir api/_lib/limitesDebit.ts, lot Q-8C2 du 2026-12-11) ;
//   - le renouvellement des contrats à durée indéterminée, une seule fois
//     par jour, à HEURE_RENOUVELLEMENT_UTC (voir api/_lib/cronTaches.ts) ;
//   - la vérification quotidienne de la facturation : à HEURE_FACTURATION_UTC,
//     génère les brouillons manquants du mois écoulé (voir
//     api/_lib/facturationMensuelle.ts).
//
// Le nom `rappels` est conservé volontairement : l'URL /api/cron/rappels est
// déjà câblée dans les jobs pg_cron de production ET de staging. La renommer
// ferait tomber les rappels en 404 tant que le script SQL n'est pas rejoué à
// la main sur les deux projets Supabase — un mode de panne bien pire que ce
// nom devenu imprécis.
//
// Pourquoi cette fusion : le plan Vercel Hobby plafonne à 12 fonctions
// serverless. L'ajout de api/cron/renouveler-contrats.ts portait le projet à
// 13 et faisait échouer le build staging. Les deux endpoints partageaient
// déjà la même protection (CRON_SECRET) et le même déclencheur pg_cron.
//
// Protection : l'appelant doit fournir l'en-tête `x-cron-secret` avec la
// valeur de la variable d'environnement CRON_SECRET (jamais exposée au
// client, configurée uniquement sur Vercel).
//
// Les traitements s'exécutent l'un après l'autre et sont ISOLÉS : un
// contrat mal formé qui fait lever le renouvellement n'empêche pas l'envoi
// des rappels du jour, et inversement (voir api/_lib/cronTaches.ts). La
// réponse HTTP est 207 dès qu'au moins un des deux a échoué, 200 sinon — un
// 200 franc ne doit jamais masquer une tâche tombée.
//
// ── Rappels patients ────────────────────────────────────────────────────────
// Deux traitements indépendants, tous deux basés sur les séances ENCADRÉES
// (table seances, statut 'planifiee') :
//   - rappel de séance : l'heure de début tombe dans la fenêtre configurée
//     (rappel_seance_delai_heures) → push + entrée dans rappels_envoyes.
//   - rappel veille de séance : une séance existe DEMAIN pour ce patient et
//     l'heure civile Paris a atteint l'heure configurée
//     (rappel_jour_seance_heure, défaut 19h) → push la veille au soir +
//     entrée dans rappels_envoyes (au plus un par jour, quel que soit le
//     nombre de séances le lendemain).
// Le journal rappels_envoyes garantit qu'un même rappel n'est jamais envoyé
// deux fois, même si le cron tourne plusieurs fois dans la fenêtre.
// Voir docs/archive/RAPPORT_RAPPELS.md pour la configuration complète côté Supabase.
//
// ── Renouvellement des contrats ─────────────────────────────────────────────
// Prolonge silencieusement (aucune notification à Pierre) les contrats à
// durée indéterminée dont l'échéance approche : date_fin + 1 an et génération
// des séances de la nouvelle période, d'après le motif déclaré sur le contrat
// — jamais d'après les séances déjà générées. Toute la logique est dans
// api/_lib/renouvellementContrats.ts, inchangée par la fusion.
//
// ── Facturation mensuelle ───────────────────────────────────────────────────
// Chaque jour à 05h UTC : génère les BROUILLONS de facture du mois qui vient de se terminer pour
// les contrats facturables qui n'en ont pas encore (un cron manqué le 1er est rattrapé le jour
// suivant), puis notifie chaque praticien concerné (push existant, un message par praticien). Ne valide rien : la validation est un
// geste du praticien sur l'écran « Mon mois ». Idempotente : un contrat déjà facturé
// pour le mois n'est pas retouché. Voir api/_lib/facturationMensuelle.ts.

import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, format } from 'date-fns';
import { getServiceClient } from '../_lib/patientAuth.js';
import { withSentry } from '../_lib/sentry.js';
import { secretsIdentiques } from '../_lib/secrets.js';
import { envoyerRappel } from '../_lib/notifications.js';
import {
  doitGenererFacturationMaintenant,
  doitRenouvelerMaintenant,
  executerTachesCron,
  HEURE_FACTURATION_UTC,
  HEURE_RENOUVELLEMENT_UTC,
  type ResultatTache,
  type Tache,
} from '../_lib/cronTaches.js';
import { MARGE_RENOUVELLEMENT_JOURS, renouvelerContratsEligibles } from '../_lib/renouvellementContrats.js';
import { actualiserStatutsFactures, executerFacturationMensuelle } from '../_lib/facturationMensuelle.js';
import { actualiserStatutsContrats } from '../_lib/statutsContrats.js';
import { purgerLimitesDebit } from '../_lib/limitesDebit.js';
import { chargerIdsParticipantsArchives, exclureBeneficiairesArchives } from '../_lib/participantsArchives.js';
import {
  resoudrePrefs,
  dateHeureParisVersUTC,
  seanceDansLaFenetreDeRappel,
  doitEnvoyerRappelVeilleSeance,
  messageRappelSeance,
  MESSAGE_RAPPEL_VEILLE_SEANCE,
  type RowPrefs,
} from '../_lib/rappels.js';
import { resumeErreur } from '../_lib/journal.js';
import { lireToutesLesPages } from '../../src/lib/acces/pagination.js';

export default withSentry(async function handler(req: any, res: any) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return res.status(500).json({ error: 'CRON_SECRET non configuré' });
  }

  const header = req.headers['x-cron-secret'];
  const fourni = Array.isArray(header) ? header[0] : header;
  // Comparaison a temps constant : un `!==` s'arrete au premier caractere
  // qui differe et fuite, par le temps de reponse, la longueur du prefixe
  // correct du secret devine. Voir api/_lib/secrets.ts.
  if (!secretsIdentiques(fourni ?? '', secret)) {
    return res.status(401).json({ error: 'Non autorisé' });
  }

  let supabase: SupabaseClient;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[cron/rappels] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const maintenant = new Date();
  const { resultats } = await executerTachesCron(construireTaches(supabase, maintenant));

  // Le renouvellement est absent des 23 exécutions horaires qui ne le
  // concernent pas : on le dit explicitement plutôt que de le laisser
  // manquant dans la réponse, pour qu'un coup d'oeil aux logs distingue
  // « ce n'était pas l'heure » de « tombé sans rien dire ».
  if (!doitRenouvelerMaintenant(maintenant)) {
    resultats.renouvellement = {
      statut: 'ignoree',
      raison: `hors fenêtre — renouvellement quotidien à ${HEURE_RENOUVELLEMENT_UTC}h UTC`,
    };
  }

  // Même principe pour la facturation : absente de la plupart des exécutions, on le dit.
  if (!doitGenererFacturationMaintenant(maintenant)) {
    resultats.facturation = {
      statut: 'ignoree',
      raison: `hors fenêtre — vérification quotidienne de la facturation à ${HEURE_FACTURATION_UTC}h UTC`,
    };
  }

  const enEchec = Object.values(resultats).some((r: ResultatTache) => r.statut === 'erreur');
  return res.status(enEchec ? 207 : 200).json(resultats);
});

/**
 * Liste des tâches de cette exécution, dans l'ordre où elles doivent
 * tourner. Les rappels d'abord : ils sont sensibles à l'heure (fenêtre de
 * rappel, 19h pour la veille de séance), alors que le renouvellement ne
 * l'est plus une fois sa fenêtre quotidienne atteinte.
 */
function construireTaches(supabase: SupabaseClient, maintenant: Date): Tache[] {
  const taches: Tache[] = [
    {
      nom: 'rappels',
      executer: async () => {
        const [rappelsSeance, rappelsVeilleSeance] = await Promise.all([
          traiterRappelsSeance(supabase),
          traiterRappelsVeilleSeance(supabase),
        ]);
        return { rappelsSeance, rappelsVeilleSeance };
      },
    },
    // À chaque exécution : une date de début ou de fin qui passe ne déclenche aucune écriture
    // (statut déduit des dates, 20261201120000). Avant le renouvellement et la facturation.
    { nom: 'statuts_contrats', executer: () => actualiserStatutsContrats(supabase) },
    // À chaque exécution, en dernier des tâches horaires : de la plomberie, jamais avant ce qui
    // compte pour un patient. Rien d'autre n'efface ces lignes (les trois anciennes tables
    // grossissaient sans fin avant la fusion du 2026-12-11).
    { nom: 'purge_limites_debit', executer: () => purgerLimitesDebit(supabase, maintenant) },
  ];

  if (doitRenouvelerMaintenant(maintenant)) {
    taches.push({
      nom: 'renouvellement',
      executer: () => traiterRenouvellementContrats(supabase, maintenant),
    });
  }

  if (doitGenererFacturationMaintenant(maintenant)) {
    taches.push({
      nom: 'facturation',
      executer: () => executerFacturationMensuelle(supabase, maintenant),
    });
    // Statuts des factures émises (PR 7) : « en retard » le lendemain de l'échéance, « payée » une fois
    // soldée. Même créneau quotidien que la facturation.
    taches.push({
      nom: 'statuts-factures',
      executer: () => actualiserStatutsFactures(supabase),
    });
  }

  return taches;
}

/**
 * Renouvellement des contrats à durée indéterminée — corps repris tel quel
 * de l'ancien api/cron/renouveler-contrats.ts, sans changement de logique.
 */
async function traiterRenouvellementContrats(supabase: SupabaseClient, maintenant: Date) {
  const aujourdhuiStr = format(maintenant, 'yyyy-MM-dd');
  const seuilDateFin = format(addDays(maintenant, MARGE_RENOUVELLEMENT_JOURS), 'yyyy-MM-dd');

  const resultats = await renouvelerContratsEligibles(supabase, seuilDateFin, aujourdhuiStr);
  const seancesCreees = resultats.reduce((acc, r) => acc + ('seancesCreees' in r ? r.seancesCreees : 0), 0);
  const erreurs = resultats.filter((r): r is { contratId: string; erreur: string } => 'erreur' in r);
  return {
    examines: resultats.length,
    renouveles: resultats.length - erreurs.length,
    seancesCreees,
    erreurs,
  };
}

/**
 * Lecture ratée : la tâche échoue et sera reprise à l'heure suivante (24/12/2026). L'erreur était ignorée : des
 * préférences illisibles valaient « réglage par défaut », et un bénéficiaire qui avait coupé ses rappels en recevait.
 */
function lu<T>({ data, error }: { data: T; error: { message: string } | null }, quoi: string): T {
  if (error) throw new Error(`Lecture impossible (${quoi}) : ${error.message}`);
  return data;
}

/**
 * Note le rappel AVANT de l'envoyer et dit s'il reste à envoyer (2027-01-01). Noté après, sans contrôle, un échec
 * d'écriture faisait repartir le même rappel toutes les heures. Déjà noté par un autre passage (23505) : rien à envoyer.
 */
async function reserverRappel(supabase: SupabaseClient, ligne: { participant_id: string; type: string; reference_id?: string }): Promise<boolean> {
  const { error } = await supabase.from('rappels_envoyes').insert(ligne);
  if (!error) return true;
  if (error.code === '23505') return false;
  throw new Error(`Rappel non noté, donc non envoyé (code ${error.code ?? 'inconnu'})`);
}

async function chargerPrefsGlobales(supabase: SupabaseClient, praticienIds: string[]): Promise<Map<string, RowPrefs>> {
  if (praticienIds.length === 0) return new Map();
  const data = lu(await supabase
    .from('rappel_preferences')
    .select('*')
    .is('participant_id', null)
    .in('praticien_id', praticienIds), 'préférences de rappel');
  return new Map((data ?? []).map((r: any) => [r.praticien_id as string, r as RowPrefs]));
}

async function chargerPrefsParticipants(supabase: SupabaseClient, participantIds: string[]): Promise<Map<string, RowPrefs>> {
  if (participantIds.length === 0) return new Map();
  const data = lu(await supabase
    .from('rappel_preferences')
    .select('*')
    .in('participant_id', participantIds), 'préférences de rappel');
  return new Map((data ?? []).map((r: any) => [r.participant_id as string, r as RowPrefs]));
}

interface LigneSeanceRappel { id: string; participant_id: string; praticien_id: string | null; date: string; heure_debut: string }
interface LigneSeanceVeille { participant_id: string; praticien_id: string | null }

// Exportée pour être testée (api/_lib/cronRappelsArchives.test.ts) : le handler par défaut ne
// s'appelle que par HTTP avec le secret du cron.
//
// Un bénéficiaire ARCHIVÉ ne reçoit aucun rappel, même si une séance planifiée existe encore
// pour lui (l'archivage ne touche ni aux séances ni au contrat). La séance reste au planning ;
// seul l'envoi est supprimé. Si l'état d'archivage est illisible, la fonction lève (tâche en
// erreur, rien n'est envoyé) plutôt que d'envoyer par défaut.
export async function traiterRappelsSeance(
  supabase: SupabaseClient,
): Promise<{ examinees: number; envoyes: number; ignoreesArchivees: number }> {
  const maintenant = new Date();

  // Les séances "lointaines" sont écartées avant même de calculer la fenêtre
  // précise (qui dépend des préférences). Le délai va jusqu'à 48 h : il faut
  // aussi après-demain (2027-01-01). Sans lui, un rappel réglé au-delà de 24 h
  // partait dès que la séance entrait dans « demain », vers une heure du matin.
  // Le jour suivant couvre la marge du décalage horaire Europe/Paris.
  const jours = [0, 1, 2, 3].map(n => new Date(maintenant.getTime() + n * 86_400_000).toISOString().slice(0, 10));
  const seances = lu(await lireToutesLesPages((de, a) => supabase
    .from('seances')
    .select('id, participant_id, praticien_id, date, heure_debut')
    .eq('statut', 'planifiee')
    .in('date', jours)
    .order('id').range(de, a)), 'séances à rappeler');

  if (!seances || seances.length === 0) return { examinees: 0, envoyes: 0, ignoreesArchivees: 0 };

  const lignes = seances as LigneSeanceRappel[];
  const archives = await chargerIdsParticipantsArchives(supabase, lignes.map(s => s.participant_id));
  const seancesASuivre = exclureBeneficiairesArchives(lignes, archives);
  const ignoreesArchivees = lignes.length - seancesASuivre.length;
  if (seancesASuivre.length === 0) return { examinees: seances.length, envoyes: 0, ignoreesArchivees };

  const participantIds = [...new Set(seancesASuivre.map(s => s.participant_id))];
  const praticienIds = [...new Set(seancesASuivre.map(s => s.praticien_id).filter((id): id is string => !!id))];

  const [prefsGlobales, prefsParticipants] = await Promise.all([
    chargerPrefsGlobales(supabase, praticienIds),
    chargerPrefsParticipants(supabase, participantIds),
  ]);

  let envoyes = 0;
  for (const seance of seancesASuivre) {
    const prefs = resoudrePrefs(prefsParticipants.get(seance.participant_id), seance.praticien_id ? prefsGlobales.get(seance.praticien_id) : undefined);
    const dateHeure = dateHeureParisVersUTC(seance.date, seance.heure_debut);
    if (!seanceDansLaFenetreDeRappel(maintenant, dateHeure, prefs)) continue;

    const dejaEnvoye = lu(await supabase
      .from('rappels_envoyes')
      .select('id')
      .eq('participant_id', seance.participant_id)
      .eq('type', 'rappel_seance')
      .eq('reference_id', seance.id)
      .limit(1)
      .maybeSingle(), 'rappels déjà envoyés');
    if (dejaEnvoye) continue;

    if (!(await reserverRappel(supabase, { participant_id: seance.participant_id, type: 'rappel_seance', reference_id: seance.id }))) continue;
    await envoyerRappel(supabase, seance.participant_id, messageRappelSeance(maintenant, seance.date));
    envoyes++;
  }

  return { examinees: seances.length, envoyes, ignoreesArchivees };
}

// Exportée pour être testée, comme traiterRappelsSeance — même règle : aucun rappel à un
// bénéficiaire archivé, séances et contrat inchangés.
export async function traiterRappelsVeilleSeance(
  supabase: SupabaseClient,
): Promise<{ examines: number; envoyes: number; ignoreesArchivees: number }> {
  const maintenant = new Date();
  const aujourdhui = maintenant.toISOString().slice(0, 10);
  const demain = new Date(maintenant.getTime() + 86_400_000).toISOString().slice(0, 10);

  // Même table/filtre que traiterRappelsSeance (séances encadrées
  // "planifiee"), restreint à DEMAIN (le rappel part la veille au soir) : un
  // seul rappel par jour, quel que soit le nombre de séances le lendemain —
  // pas de fenêtre horaire à calculer par séance ici, contrairement à
  // rappel_seance.
  const seances = lu(await lireToutesLesPages((de, a) => supabase
    .from('seances')
    .select('participant_id, praticien_id')
    .eq('statut', 'planifiee')
    .eq('date', demain)
    .order('id').range(de, a)), 'séances de demain');

  if (!seances || seances.length === 0) return { examines: 0, envoyes: 0, ignoreesArchivees: 0 };

  const lignes = seances as LigneSeanceVeille[];
  const archives = await chargerIdsParticipantsArchives(supabase, lignes.map(s => s.participant_id));
  const seancesASuivre = exclureBeneficiairesArchives(lignes, archives);
  const participantsArchivesIgnores = new Set(lignes.map(s => s.participant_id).filter(id => archives.has(id))).size;
  if (seancesASuivre.length === 0) return { examines: 0, envoyes: 0, ignoreesArchivees: participantsArchivesIgnores };

  const praticienIdParParticipant = new Map<string, string | null>();
  for (const s of seancesASuivre) {
    if (!praticienIdParParticipant.has(s.participant_id)) {
      praticienIdParParticipant.set(s.participant_id, s.praticien_id ?? null);
    }
  }
  const participantIds = [...praticienIdParParticipant.keys()];
  const praticienIds = [...new Set([...praticienIdParParticipant.values()].filter((id): id is string => !!id))];

  const [prefsGlobales, prefsParticipants] = await Promise.all([
    chargerPrefsGlobales(supabase, praticienIds),
    chargerPrefsParticipants(supabase, participantIds),
  ]);

  // Dernier rappel "veille de séance" déjà envoyé par patient (au plus un
  // par jour). Le type en base reste 'rappel_jour_seance' (journal
  // rappels_envoyes inchangé) — seule la logique de déclenchement change.
  const derniersRappels = lu(await supabase
    .from('rappels_envoyes')
    .select('participant_id, envoye_le')
    .eq('type', 'rappel_jour_seance')
    .in('participant_id', participantIds)
    .order('envoye_le', { ascending: false }), 'rappels déjà envoyés');

  const dernierEnvoiParPatient = new Map<string, string>();
  for (const r of (derniersRappels ?? []) as any[]) {
    if (!dernierEnvoiParPatient.has(r.participant_id)) {
      dernierEnvoiParPatient.set(r.participant_id, r.envoye_le);
    }
  }

  let envoyes = 0;
  for (const participantId of participantIds) {
    const praticienId = praticienIdParParticipant.get(participantId) ?? null;
    const prefs = resoudrePrefs(prefsParticipants.get(participantId), praticienId ? prefsGlobales.get(praticienId) : undefined);

    const dernierEnvoiISO = dernierEnvoiParPatient.get(participantId) ?? null;
    const dejaEnvoyeAujourdhui = dernierEnvoiISO ? dernierEnvoiISO.slice(0, 10) === aujourdhui : false;

    if (!doitEnvoyerRappelVeilleSeance(maintenant, prefs, dejaEnvoyeAujourdhui)) continue;

    if (!(await reserverRappel(supabase, { participant_id: participantId, type: 'rappel_jour_seance' }))) continue;
    await envoyerRappel(supabase, participantId, MESSAGE_RAPPEL_VEILLE_SEANCE);
    envoyes++;
  }

  return { examines: participantIds.length, envoyes, ignoreesArchivees: participantsArchivesIgnores };
}
