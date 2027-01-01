// GET /api/patient/me
// Renvoie toutes les données de l'espace patient (participant, bilans,
// séances, cours collectifs, programmes, documents partagés, factures, historique de séances)
// filtrées par le participant_id du JWT — jamais par un id fourni par le
// client.
//
// GET /api/patient/me?partie=entete : ce que le praticien imprime en tête de SES documents, demandé
// au moment de composer un PDF (24/12/2026). À part, parce que le logo pèse jusqu'à 600 Ko.

import { getServiceClient, lireJetonPatient, refusSession, type JetonPatient, extractBearerToken, getClientIp, logAuditEvent } from '../_lib/patientAuth.js';
import { withSentry } from '../_lib/sentry.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import { COLONNES_SEANCE_EXPOSEE } from '../_lib/colonnesSeancesExposees.js';
import { lireLignesCoursPatient, construireCoursPatient } from '../_lib/coursPatient.js';
import { captureMessage } from '../_lib/sentry.js';
import { lireFacturesPatient } from '../_lib/facturesPatient.js';
import { CLES_PARTAGE, COLONNES_PAR_RESULTAT } from '../../src/lib/colonnesPartage.js';
import { resumeErreur } from '../_lib/journal.js';

// Contrôle de partage bénéficiaire — voir supabase/migrations/20260713_visibilite_beneficiaire.sql
// et src/types/index.ts (VisibiliteBeneficiaire, Bilan.visibleBeneficiaire).
// Appliqué ICI (avant l'envoi de la réponse), pas seulement côté React : un
// champ retiré ici n'atteint jamais le navigateur du bénéficiaire, contrairement
// à un filtre purement côté affichage.

export function normaliserPrenomPraticien(brut: unknown): string | null {
  if (typeof brut !== 'string') return null;
  const prenom = brut.trim();
  return prenom ? prenom : null;
}

/** Colonnes de l'en-tête des documents, celles d'un contrat ou d'une fiche remise en main propre. Liste FERMÉE :
 *  ni SIRET, ni adresse, ni réglage du compte. */
export const COLONNES_ENTETE = 'prenom, nom, titre, societe, email, telephone, logo_praticien';

async function envoyerEntete(supabase: ReturnType<typeof getServiceClient>, participantId: string, res: ReponseApi) {
  const { data: lien } = await supabase.from('participants').select('praticien_id').eq('id', participantId).maybeSingle();
  const { data, error } = lien?.praticien_id
    ? await supabase.from('praticiens').select(COLONNES_ENTETE).eq('id', lien.praticien_id).maybeSingle()
    : { data: null, error: null };
  if (error) console.error('[patient/me] en-tête des documents illisible:', resumeErreur(error));
  if (!data) return res.status(404).json({ error: 'En-tête indisponible' });
  return res.status(200).json(data);
}

async function lirePrenomPraticien(supabase: ReturnType<typeof getServiceClient>, praticienId: unknown): Promise<string | null> {
  if (typeof praticienId !== 'string' || !praticienId) return null;
  const { data, error } = await supabase.from('praticiens').select('prenom').eq('id', praticienId).maybeSingle();
  if (error) {
    console.error('[patient/me] lecture du prénom praticien impossible:', resumeErreur(error));
    return null;
  }
  return normaliserPrenomPraticien(data?.prenom);
}

export const VISIBILITE_DEFAULT = {
  bilans: true, rdv: true, programme: true, messagePraticien: true, messagePierre: true, carteSante: true,
};

// Colonnes DB d'un bilan à retirer quand le résultat correspondant n'est pas
// explicitement partagé (bilans.visible_beneficiaire, défaut : tout caché) :
// une case par test depuis le 21/12/2026, voir src/lib/colonnesPartage.ts.

// ── Colonnes internes, jamais envoyées au bénéficiaire (2026-11-12) ───────
// `participants` et `bilans` sont lus en select('*') : la carte santé et les
// écrans du bénéficiaire en consomment une grande partie, et une liste fermée
// de ce qui est PARTAGÉ relève d'une décision de produit (voir
// docs/SECURITE.md, point 11). En attendant, cette liste retire ce qu'aucun
// écran ni aucun PDF du bénéficiaire ne lit — relevé fait sur le code le
// 2026-11-12 : src/pages/EspacePatient.tsx, src/pages/espace-patient/,
// DossierPDF en mode « patient », ProgrammePDF, src/lib/anamnese.ts — et qui
// n'a rien à faire dans son navigateur : coordonnées bancaires, trace du
// consentement, étiquettes et contexte rédigés par le praticien, code de
// porte et personne à prévenir (utiles au praticien en tournée). Pour les
// bilans, voir COLONNES_BILAN_INTERNES et COLONNES_PAR_RESULTAT ci-dessous.
// Avant d'en retirer une : vérifier qu'elle est lue côté bénéficiaire.
// `profil_handicap` n'y figure PAS : le PDF du programme s'en sert.
export const COLONNES_PARTICIPANT_INTERNES = [
  'iban', 'bic', 'rgpd', 'droit_image', 'tags', 'contexte_clinic', 'tests_actifs',
  'code_portail', 'personne_contact', 'code_acces_change_le', 'coordonnees_lat', 'coordonnees_lng', 'beneficiaire_sap',
] as const;

// Depuis le 21/12/2026, les résultats des tests (mémoire, MoCA, Berg, ADL…) ne sont plus
// dans cette liste : chacun suit la case de son test (COLONNES_PAR_RESULTAT), décochée par
// défaut. Y entrent en revanche les notes et l'interprétation rédigées pour le praticien et les
// notes de pauses du TM6 : la carte de santé du bénéficiaire les imprimait, le bénéficiaire voit
// désormais le message qui lui est destiné (message_client).
export const COLONNES_BILAN_INTERNES = [
  'points_vigilance', 'objectifs_suivants', 'notes_bilan', 'profil_enrichi',
  'notes_professionnelles', 'interpretation_ia', 'tm6_notes_pauses',
] as const;

/** Retire des colonnes d'une ligne DB brute. Mutation en place : la ligne
 *  d'origine ne doit plus exister sous sa forme complète après l'appel. */
export function retirerColonnes<T extends Record<string, unknown>>(ligne: T, colonnes: readonly string[]): T {
  for (const c of colonnes) delete (ligne as Record<string, unknown>)[c];
  return ligne;
}

const CLES_RESULTAT_GARDEES: Record<string, string[]> = {
  apley_data: ['haut_d', 'haut_g', 'bas_d', 'bas_g', 'score', 'cmDroiteDessus', 'cmGaucheDessus'],
  tinetti_data: ['equilibre', 'marche'],
};

/** Copie d'un objet réduite aux clés données ; tout ce qui n'est pas un objet devient null. */
function garderCles(v: unknown, cles: string[]): Record<string, unknown> | null {
  if (!v || typeof v !== 'object') return null;
  const source = v as Record<string, unknown>;
  return Object.fromEntries(cles.filter(c => c in source).map(c => [c, source[c]]));
}
const COLONNES_SEDENTARITE = ['sedentarite_score', 'sedentarite_profil', 'sedentarite_reponses'];
const COLONNES_FATIGUE = ['fatigue_score', 'fatigue_profil', 'fatigue_reponses'];

/** Retire des clés d'un objet flat (formulaireFlat.data, à l'intérieur de
 *  bilan_initial_data) — même liste de clés que getTestsAutonomie() lit en
 *  repli côté frontend (src/lib/anamnese.ts), pour qu'un résultat caché ne
 *  fuite pas par ce chemin alternatif. */
function retirerClesFlat(flat: Record<string, unknown> | undefined, cles: string[]): void {
  if (!flat) return;
  for (const c of cles) delete flat[c];
}

/** Filtre un bilan (ligne DB brute) selon visible_beneficiaire (par résultat)
 *  et les flags sédentarité/fatigue de l'anamnèse du participant. Mutation
 *  en place — le bilan n'est jamais renvoyé tel quel, seulement sa version
 *  filtrée. */
export function filtrerBilan(bilan: any, sedentariteVisible: boolean, fatigueVisible: boolean): any {
  retirerColonnes(bilan, COLONNES_BILAN_INTERNES);
  const visible = bilan.visible_beneficiaire ?? {};
  for (const cle of CLES_PARTAGE) {
    const colonnes = COLONNES_PAR_RESULTAT[cle];
    if (visible[cle] !== true) {
      for (const col of colonnes) bilan[col] = null;
    }
  }
  // Les JSON de résultat portent aussi du texte saisi par le praticien (« Notes cliniques » de
  // l'Apley et du Tinetti, libellés des mesures minute par minute du TM6) : partager le résultat
  // ne partage jamais ce texte (relectures de la PR #335). Liste FERMÉE des clés gardées, pour
  // qu'une clé d'un ancien format ou ajoutée plus tard ne parte pas par défaut.
  for (const [col, cles] of Object.entries(CLES_RESULTAT_GARDEES)) {
    const v = bilan[col];
    if (v == null) continue;
    bilan[col] = typeof v === 'object' && !Array.isArray(v) ? { ...garderCles(v, cles), notes: '' } : null;
  }
  if (Array.isArray(bilan.tm6_mesures_par_minute)) {
    bilan.tm6_mesures_par_minute = bilan.tm6_mesures_par_minute.map((m: unknown) => garderCles(m, ['bpm', 'spo2', 'kind']));
  }
  const flat = bilan.bilan_initial_data?.formulaireFlat?.data;
  if (!sedentariteVisible) {
    for (const col of COLONNES_SEDENTARITE) bilan[col] = null;
    retirerClesFlat(flat, ['sedentariteScore', 'sedentariteProfil', 'sedentariteReponses']);
  }
  if (!fatigueVisible) {
    for (const col of COLONNES_FATIGUE) bilan[col] = null;
    retirerClesFlat(flat, ['fatigueScore', 'fatigueProfil', 'fatigueReponses']);
  }
  return bilan;
}

type LigneBrute = { id: string } & Record<string, unknown>;

/**
 * Lecture ratée : 503, jamais une liste vide (2027-01-01). L'erreur était ignorée ici : pendant une panne de la base, le
 * bénéficiaire lisait « aucun programme, aucun rendez-vous ». Codes seuls, jamais le message (il peut citer des valeurs).
 */
function lectureRatee(lectures: Record<string, { error: { code?: string } | null }>, res: ReponseApi): boolean {
  const ratees = Object.entries(lectures).filter(([, l]) => l.error);
  if (ratees.length === 0) return false;
  console.error(`[patient/me] lecture en échec : ${ratees.map(([nom, l]) => `${nom} (${l.error?.code ?? 'inconnu'})`).join(', ')}`);
  res.status(503).json({ error: 'Service momentanément indisponible. Réessayez dans un instant.' });
  return true;
}

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = extractBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token manquant' });

  // Lecture : un jeton de consultation (praticien, F202) est accepté, mais l'audit le distingue.
  let jeton: JetonPatient;
  try {
    jeton = await lireJetonPatient(token);
  } catch {
    return res.status(401).json({ error: 'Session invalide ou expirée' });
  }

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    console.error(`[patient/me] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const refus = await refusSession(supabase, jeton);
  if (refus) return res.status(refus.statut).json({ error: refus.error });
  const { participantId, consultation: viaPraticien } = jeton;

  if (req.query?.partie === 'entete') return envoyerEntete(supabase, participantId, res);

  const [participantRes, bilansRes, seancesRes, programmesRes, docsRes, testsActifsRes, testsResultatsRes, exLibresActifsRes, exLibresValidationsRes, coursRes] = await Promise.all([
    supabase.from('participants').select('*').eq('id', participantId).single(),
    supabase.from('bilans').select('*').eq('participant_id', participantId).order('date'),
    // Liste commune et FERMÉE (pas select('*')) : `notes` et
    // motif_annulation* sont internes au praticien et ne doivent jamais
    // atteindre la réponse envoyée au bénéficiaire — voir
    // api/_lib/colonnesSeancesExposees.ts.
    supabase.from('seances')
      .select(COLONNES_SEANCE_EXPOSEE)
      .eq('participant_id', participantId).order('date'),
    supabase.from('programmes').select('*').eq('participant_id', participantId),
    supabase.from('documents_patient')
      .select('id, titre, contenu, date_creation')
      .eq('participant_id', participantId)
      .order('date_creation', { ascending: false }),
    // Activités hors programme (tests étalons + exercices libres) : ne
    // jamais exposer un test/exercice non explicitement activé pour ce
    // participant (sécurité non négociable). Les noms d'avant 20261224100000 sont gardés dans la
    // réponse (test_id, exercice_id…) : l'application déjà installée chez le bénéficiaire les attend.
    supabase.from('activites_autonomes')
      .select('test_id:reference').eq('participant_id', participantId).eq('type', 'test').eq('actif', true),
    supabase.from('activites_autonomes_resultats')
      .select('id, test_id:reference, valeur, date_test:date').eq('participant_id', participantId).eq('type', 'test')
      .order('date', { ascending: false }).limit(200),
    supabase.from('activites_autonomes')
      .select('id, exercice_id:reference, nom, description, consigne_securite, categorie')
      .eq('participant_id', participantId).eq('type', 'exercice').eq('actif', true),
    supabase.from('activites_autonomes_resultats')
      .select('exercice_id:reference, date, fait, note').eq('participant_id', participantId).eq('type', 'exercice')
      .order('date', { ascending: false }).limit(200),
    // Cours collectifs de CE bénéficiaire (participant_id du JWT), colonnes listées
    // explicitement : la note du praticien et la facturation n'en font jamais
    // partie — voir api/_lib/coursPatient.ts.
    // Si la colonne presence_annoncee n'existe pas encore (migration pas appliquée), la
    // lecture retente sans elle et le signale : le bénéficiaire ne perd pas ses cours.
    lireLignesCoursPatient(supabase, participantId, async (erreur) => {
      console.error('[patient/me] presence_annoncee absente — migration non appliquée ? repli sans la colonne:', resumeErreur(erreur));
      await captureMessage('[api/patient/me] colonne presence_annoncee absente : migration non appliquée', { level: 'error' });
    }),
  ]);

  if (lectureRatee({
    bilans: bilansRes, seances: seancesRes, programmes: programmesRes, documents: docsRes, tests: testsActifsRes,
    resultats: testsResultatsRes, exercices: exLibresActifsRes, validations: exLibresValidationsRes,
  }, res)) return;

  if (participantRes.error || !participantRes.data) {
    await logAuditEvent(supabase, 'patient_data_access', participantId, getClientIp(req), false, { via_praticien: viaPraticien });
    return res.status(404).json({ error: 'Patient introuvable' });
  }

  await logAuditEvent(supabase, 'patient_data_access', participantId, getClientIp(req), true, { via_praticien: viaPraticien });

  // Prénom SEUL du praticien (ni nom, ni contact) : le bouton de signalement
  // d'absence devient « Prévenir Pierre de mon absence » — retour terrain
  // 2026-10, l'ancien « Je ne serai pas disponible » a été lu comme un
  // message du praticien. Lecture non bloquante : en cas d'échec, le front
  // retombe sur « mon praticien ».
  const praticienPrenom = await lirePrenomPraticien(supabase, participantRes.data.praticien_id);

  // Factures et avoirs émis visibles du bénéficiaire (point D, D2) : règle de documents_du_beneficiaire,
  // jamais le chemin du PDF (voir api/_lib/facturesPatient.ts). Une panne donne une liste vide.
  const factures = await lireFacturesPatient(supabase, participantId);

  // Après la lecture de praticien_id ci-dessus, avant tout envoi.
  const participant = retirerColonnes(participantRes.data, COLONNES_PARTICIPANT_INTERNES);
  const brut = (participant.visibilite_beneficiaire ?? {}) as Record<string, unknown>;
  const visibilite = { ...VISIBILITE_DEFAULT, ...brut };

  // Lu sur `brut`, PAS sur `visibilite` : le spread ci-dessus remplit
  // `messagePraticien` avec le defaut `true` des que la ligne ne le porte
  // pas. Une ligne pas encore migree, avec `messagePierre: false`,
  // ressortirait alors « visible » — et le message qu'un praticien avait
  // masque partirait chez son beneficiaire.
  const messageAutorise =
    (brut.messagePraticien ?? brut.messagePierre ?? true) as boolean;
  if (!messageAutorise) participant.message_beneficiaire = null;

  const sedentariteVisible = participant.anamnese?.sedentariteVisibleBeneficiaire === true;
  const fatigueVisible = participant.anamnese?.fatigueVisibleBeneficiaire === true;
  if (!sedentariteVisible && participant.anamnese) {
    delete participant.anamnese.sedentariteScore;
    delete participant.anamnese.sedentariteProfil;
    delete participant.anamnese.sedentariteReponses;
  }
  if (!fatigueVisible && participant.anamnese) {
    delete participant.anamnese.fatigueScore;
    delete participant.anamnese.fatigueProfil;
    delete participant.anamnese.fatigueReponses;
  }

  const bilans = visibilite.bilans
    ? (bilansRes.data ?? []).map((b) => filtrerBilan(b, sedentariteVisible, fatigueVisible))
    : [];
  const seances = visibilite.rdv ? (seancesRes.data ?? []) : [];
  // Les cours suivent le réglage « rendez-vous ». Une erreur sur CETTE lecture ne doit
  // pas faire tomber tout l'espace patient : on la journalise et on renvoie une liste
  // vide, les cours manquent mais le reste de la réponse est intact.
  if (coursRes.error) {
    console.error('[patient/me] lecture des cours collectifs impossible:', resumeErreur(coursRes.error));
  }
  const coursCollectifs = visibilite.rdv && !coursRes.error ? construireCoursPatient(coursRes.data ?? []) : [];

  const programmes = visibilite.programme ? (programmesRes.data ?? []) : [];
  const programmeIds = programmes.map((p: { id: string }) => p.id);

  // Lignes select('*') renvoyées telles quelles au front : seul `id` est lu ici.
  let programmeSeances: LigneBrute[] = [];
  let programmePlanning: LigneBrute[] = [];
  let programmeExercices: LigneBrute[] = [];

  if (programmeIds.length > 0) {
    const [seancesV2Res, planningRes] = await Promise.all([
      supabase.from('programme_seances').select('*').in('programme_id', programmeIds).is('retire_le', null).order('ordre'),
      supabase.from('programme_planning').select('*').in('programme_id', programmeIds).order('ordre'),
    ]);
    if (lectureRatee({ programme_seances: seancesV2Res, programme_planning: planningRes }, res)) return;
    programmeSeances = seancesV2Res.data ?? [];
    programmePlanning = planningRes.data ?? [];

    const seanceIds = programmeSeances.map((s) => s.id);
    if (seanceIds.length > 0) {
      const exRes = await supabase
        .from('programme_exercices')
        .select('*')
        .in('seance_id', seanceIds)
        .is('retire_le', null)
        .order('ordre');
      if (lectureRatee({ programme_exercices: exRes }, res)) return;
      programmeExercices = exRes.data ?? [];
    }
  }

  const spRes = await supabase
    .from('seances_patient')
    .select('id, programme_id, seance_id, date_seance, passage, statut, commentaire_patient, duree_minutes')
    .eq('participant_id', participantId)
    .order('date_seance', { ascending: false })
    .limit(40);   // une semaine complète, même avec plusieurs séances par jour

  const seancesPatient = spRes.data ?? [];
  let exercicesRealises: { seance_patient_id: string | null; realise: boolean | null }[] = [];

  if (seancesPatient.length > 0) {
    const erRes = await supabase
      .from('exercices_realises')
      .select('seance_patient_id, realise')
      .in('seance_patient_id', seancesPatient.map((s: { id: string }) => s.id));
    exercicesRealises = erRes.data ?? [];
  }

  // Décompte total des séances autonomes validées par programme (non limité
  // à 40, contrairement à l'historique ci-dessus) — alimente la progression
  // "X / objectif" affichée au patient, distincte des séances ENCADRÉES.
  const allSpRes = await supabase
    .from('seances_patient')
    .select('programme_id, statut')
    .eq('participant_id', participantId);

  const seancesAutonomesCount: Record<string, number> = {};
  for (const row of allSpRes.data ?? []) {
    if (row.statut === 'non_realisee') continue;   // notée « pas faite » par le bénéficiaire
    const progId = (row as { programme_id: string | null }).programme_id as string;
    seancesAutonomesCount[progId] = (seancesAutonomesCount[progId] ?? 0) + 1;
  }

  return res.status(200).json({
    participantId,
    participant,
    praticienPrenom,
    bilans,
    seances,
    coursCollectifs,
    programmes,
    programmeSeances,
    programmePlanning,
    programmeExercices,
    documentsPatient: docsRes.data ?? [],
    factures,
    seancesPatient,
    exercicesRealises,
    seancesAutonomesCount,
    testsEtalonsActifs: (testsActifsRes.data ?? []).map((r: { test_id: string }) => r.test_id),
    testsEtalonsResultats: testsResultatsRes.data ?? [],
    exercicesLibresActifs: exLibresActifsRes.data ?? [],
    exercicesLibresValidations: exLibresValidationsRes.data ?? [],
  });
});
