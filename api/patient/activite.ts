// POST /api/patient/activite
// Enregistre une activité autonome du patient. Le champ `type` discrimine :
//   'test-etalon'    → résultat chronométré (insert non modifiable)
//   'exercice-libre' → case togglable (une ligne par exercice et par jour)
//   'cours-presence' → réponse « Je viens / Je ne viens pas » à un cours collectif
//   'seance-absence' → signale (ou annule le signalement d') une absence pour
//                       la prochaine séance individuelle planifiée
//   'facture-pdf'    → URL signée (60 s) du PDF d'une de SES factures (lecture seule,
//                       point D, D2 ; voir api/_lib/facturesPatient.ts)
//
// ── Pourquoi tout vit dans le même fichier ──────────────────────────────────
// Ce n'est pas un choix de conception, c'est une contrainte de plan : Vercel Hobby
// plafonne à 12 fonctions serverless et api/ en compte exactement 12 (voir
// api/admin.ts, api/patient/session.ts). Une route dédiée serait la
// treizième et casserait le déploiement. À reprendre dans un fichier à part le jour
// du passage au plan Pro. La logique métier est dans api/_lib/presenceAnnoncee.ts
// et api/_lib/absenceSignalee.ts.
//
// Fusionne les anciens /api/patient/test-etalon et /api/patient/exercice-libre.
// participant_id provient exclusivement du JWT, jamais du body.

import { getServiceClient, lireJetonPatient, refusSession, MESSAGE_CONSULTATION_SEULE, type JetonPatient, extractBearerToken, getClientIp, logAuditEvent, type AuditEventType } from '../_lib/patientAuth.js';
import { enregistrerValidationExercice } from '../_lib/activitesAutonomes.js';
import { withSentry } from '../_lib/sentry.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import {
  validerCorpsCoursPresence, evaluerReponse, rendezVousVisibles, reponseValide, MESSAGES_REFUS,
} from '../_lib/presenceAnnoncee.js';
import {
  validerCorpsSeanceAbsence, evaluerAbsence, prochaineAPrevenir, MESSAGES_REFUS_ABSENCE, type Evaluation,
  messageAbsenceSignaleePraticien, urlNotificationAbsencePraticien,
} from '../_lib/absenceSignalee.js';
import { consommerActivite } from '../_lib/activiteRateLimit.js';
import { dateParisCivile } from '../_lib/rappels.js';
import { envoyerAlertePraticien } from '../_lib/notifications.js';
import { urlPdfFacturePatient } from '../_lib/facturesPatient.js';
import { dateCivileValide, texteDansLaBorne, MESSAGE_TEXTE_TROP_LONG } from '../_lib/saisiePatient.js';
import { resumeErreur } from '../_lib/journal.js';

const TYPES_VALIDES = ['test-etalon', 'exercice-libre', 'cours-presence', 'seance-absence', 'facture-pdf'] as const;
type TypeActivite = (typeof TYPES_VALIDES)[number];

// Même test qu'un `TYPES_VALIDES.includes(type)` : le prédicat sert seulement
// au typage, pour que `type` (lu dans un corps non validé) soit connu comme
// valide après la vérification.
function estTypeActivite(v: unknown): v is TypeActivite {
  return (TYPES_VALIDES as readonly unknown[]).includes(v);
}

// Un événement d'audit par type, utilisé pour le refus par rate limit (avant
// même de savoir si l'action elle-même aurait réussi) et repris tel quel
// dans chaque branche pour ses propres refus/succès.
const EVENEMENT_PAR_TYPE: Record<TypeActivite, AuditEventType> = {
  'test-etalon': 'patient_test_etalon_submit',
  'exercice-libre': 'patient_exercice_libre_submit',
  'cours-presence': 'patient_cours_presence_submit',
  'seance-absence': 'patient_seance_absence_submit',
  'facture-pdf': 'patient_facture_pdf',
};

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const token = extractBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token manquant' });

  let jeton: JetonPatient;
  try {
    jeton = await lireJetonPatient(token);
  } catch {
    return res.status(401).json({ error: 'Session invalide ou expirée' });
  }
  const participantId = jeton.participantId;

  const body = req.body ?? {};
  const { type } = body;

  if (!estTypeActivite(type)) {
    return res.status(400).json({ error: `type requis : ${TYPES_VALIDES.map(t => `"${t}"`).join(', ')}` });
  }
  // Jeton ouvert par le praticien : consultation seule (F202, voir patientAuth.ts). Seule la lecture
  // d'un PDF de facture reste permise : c'est une consultation.
  if (jeton.consultation && type !== 'facture-pdf') {
    return res.status(403).json({ error: MESSAGE_CONSULTATION_SEULE });
  }

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[activite] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const refus = await refusSession(supabase, jeton);
  if (refus) return res.status(refus.statut).json({ error: refus.error });

  // Rate limit générique (api/_lib/activiteRateLimit.ts), un budget par
  // participant ET par type — un jeton compromis reste limité même utilisé
  // depuis des IP différentes, et un abus sur un type n'affame pas les autres.
  // Compté même sur une requête qui aurait de toute façon échoué plus loin
  // (même principe que consommerTentativeConnexion à la connexion) :
  // c'est le NOMBRE de requêtes qu'on borne, pas leur issue.
  const ipRateLimit = getClientIp(req);
  if (!(await consommerActivite(supabase, participantId, type))) {
    await logAuditEvent(supabase, EVENEMENT_PAR_TYPE[type], participantId, ipRateLimit, false, { motif: 'rate_limit' });
    return res.status(429).json({ error: 'Trop de requêtes. Réessayez dans quelques minutes.' });
  }

  // ── test-etalon ───────────────────────────────────────────────────────────
  if (type === 'test-etalon') {
    const { testId, valeur, dateTest } = body;

    if (
      !testId || typeof testId !== 'string' ||
      typeof valeur !== 'number' || !Number.isInteger(valeur) || valeur < 0 ||
      (dateTest !== undefined && !dateCivileValide(dateTest))
    ) {
      return res.status(400).json({ error: 'Paramètres invalides' });
    }

    const { data: activation } = await supabase
      .from('activites_autonomes')
      .select('actif')
      .eq('participant_id', participantId)
      .eq('type', 'test')
      .eq('reference', testId)
      .maybeSingle();

    if (!activation?.actif) {
      await logAuditEvent(supabase, 'patient_test_etalon_submit', participantId, getClientIp(req), false);
      return res.status(403).json({ error: 'Ce test n\'est pas activé pour ce patient' });
    }

    const { error: insErr } = await supabase.from('activites_autonomes_resultats').insert({
      participant_id: participantId,
      type: 'test',
      reference: testId,
      valeur,
      date: dateTest ?? dateParisCivile(new Date()),
    });

    if (insErr) {
      await logAuditEvent(supabase, 'patient_test_etalon_submit', participantId, getClientIp(req), false);
      return res.status(500).json({ error: 'Erreur enregistrement du résultat' });
    }

    await logAuditEvent(supabase, 'patient_test_etalon_submit', participantId, getClientIp(req), true);
    return res.status(200).json({ ok: true });
  }

  // ── cours-presence ────────────────────────────────────────────────────────
  // « Je viens » / « Je ne viens pas », modifiable jusqu'au DÉBUT du cours (aucune
  // tolérance). Distinct de la présence CONSTATÉE par le praticien (statut_presence).
  //
  // Anti-IDOR : le participant vient UNIQUEMENT du jeton. La participation est
  // retrouvée par (cours_id, participant DU JETON) — la contrainte UNIQUE de la table
  // le permet — donc aucun identifiant de participation n'est exposé, et un
  // bénéficiaire ne peut viser que sa propre ligne. Cours inconnu OU cours auquel il
  // n'est pas inscrit : même réponse 404 (un 403 confirmerait que l'id existe).
  if (type === 'cours-presence') {
    const corps = validerCorpsCoursPresence(body);
    if (!corps.ok) return res.status(400).json({ error: corps.erreur });
    const { coursId, reponse } = corps;
    const ip = getClientIp(req);

    // S'il ne voit pas ses rendez-vous (réglage du praticien), il ne voit pas ses cours :
    // il ne peut pas non plus y répondre. Même 404 que « introuvable ».
    const { data: participant } = await supabase
      .from('participants')
      .select('visibilite_beneficiaire')
      .eq('id', participantId)
      .maybeSingle();
    if (!participant || !rendezVousVisibles(participant.visibilite_beneficiaire)) {
      await logAuditEvent(supabase, 'patient_cours_presence_submit', participantId, ip, false, { coursId, motif: 'rdv_masques' });
      return res.status(404).json({ error: 'Cours introuvable' });
    }

    const { data: ligne, error: lecErr } = await supabase
      .from('participations_cours_collectifs')
      .select('id, presence_annoncee, cours_collectifs(id, statut, date, heure_debut)')
      .eq('cours_id', coursId)
      .eq('participant_id', participantId)
      .maybeSingle();
    if (lecErr) {
      console.error('[activite/cours-presence] lecture impossible:', resumeErreur(lecErr));
      await logAuditEvent(supabase, 'patient_cours_presence_submit', participantId, ip, false, { coursId, motif: 'lecture' });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
    // PostgREST renvoie un objet pour une relation « plusieurs-à-un » ; on tolère un tableau.
    const cours = ligne ? (Array.isArray(ligne.cours_collectifs) ? ligne.cours_collectifs[0] : ligne.cours_collectifs) : null;
    if (!ligne || !cours) {
      await logAuditEvent(supabase, 'patient_cours_presence_submit', participantId, ip, false, { coursId, motif: 'introuvable' });
      return res.status(404).json({ error: 'Cours introuvable' });
    }

    const evaluation = evaluerReponse(cours, new Date());
    if (!evaluation.ok) {
      await logAuditEvent(supabase, 'patient_cours_presence_submit', participantId, ip, false, { coursId, motif: evaluation.refus });
      return res.status(409).json({ error: MESSAGES_REFUS[evaluation.refus], code: evaluation.refus });
    }

    // Même réponse qu'avant : ni écriture ni audit. Rejouer la requête ne coûte rien.
    const precedente = reponseValide(ligne.presence_annoncee);
    if (precedente === reponse) {
      return res.status(200).json({ ok: true, presenceAnnoncee: reponse, inchange: true });
    }

    const { error: majErr } = await supabase
      .from('participations_cours_collectifs')
      .update({ presence_annoncee: reponse, presence_annoncee_le: new Date().toISOString() })
      .eq('id', ligne.id)
      .eq('participant_id', participantId);
    if (majErr) {
      console.error('[activite/cours-presence] écriture impossible:', resumeErreur(majErr));
      await logAuditEvent(supabase, 'patient_cours_presence_submit', participantId, ip, false, { coursId, motif: 'ecriture' });
      return res.status(500).json({ error: 'Erreur enregistrement' });
    }

    await logAuditEvent(supabase, 'patient_cours_presence_submit', participantId, ip, true, { coursId, reponse, precedente });
    return res.status(200).json({ ok: true, presenceAnnoncee: reponse });
  }

  // ── seance-absence ───────────────────────────────────────────────────────
  // Signale (ou annule le signalement d') une absence pour la PROCHAINE
  // séance individuelle planifiée du bénéficiaire — jamais un id choisi par
  // le client (aucun paramètre d'identification dans le corps, voir
  // api/_lib/absenceSignalee.ts : zéro surface IDOR possible sur cette
  // action, contrairement à cours-presence qui doit désigner LEQUEL des
  // cours à venir). Même règle « jusqu'au début, aucune tolérance » que
  // cours-presence. N'écrit jamais `statut` : la séance reste 'planifiee'.
  if (type === 'seance-absence') {
    const corps = validerCorpsSeanceAbsence(body);
    if (!corps.ok) return res.status(400).json({ error: corps.erreur });
    const { signale, seanceAffichee } = corps;
    const ip = getClientIp(req);

    // Même garde que cours-presence : rendez-vous masqués (réglage du
    // praticien) → le bénéficiaire ne voit aucune séance, il ne peut pas non
    // plus signaler une absence sur une séance qu'il ne voit pas.
    const { data: participant } = await supabase
      .from('participants')
      .select('visibilite_beneficiaire, prenom')
      .eq('id', participantId)
      .maybeSingle();
    if (!participant || !rendezVousVisibles(participant.visibilite_beneficiaire)) {
      await logAuditEvent(supabase, 'patient_seance_absence_submit', participantId, ip, false, { motif: 'rdv_masques' });
      return res.status(404).json({ error: 'Aucune séance à venir' });
    }

    // La « prochaine séance », choisie ici et comparée à celle affichée (src/lib/prochaineSeance.ts, même
    // règle que l'écran). `aujourdHui` en Europe/Paris, pas le fuseau du serveur
    // (UTC en production) : une séance ce soir ne doit pas sortir de la
    // fenêtre parce qu'il est déjà minuit passé en UTC.
    const maintenant = new Date();
    const aujourdHui = dateParisCivile(maintenant);
    const { data: planifiees, error: lecErr } = await supabase
      .from('seances')
      .select('id, date, heure_debut, statut, absence_signalee_par_patient_le, praticien_id')
      .eq('participant_id', participantId)
      .eq('statut', 'planifiee')
      .gte('date', aujourdHui)
      .order('date', { ascending: true })
      .order('heure_debut', { ascending: true })
      .limit(20);
    if (lecErr) {
      console.error('[activite/seance-absence] lecture impossible:', resumeErreur(lecErr));
      await logAuditEvent(supabase, 'patient_seance_absence_submit', participantId, ip, false, { motif: 'lecture' });
      return res.status(500).json({ error: 'Erreur serveur' });
    }
    const seance = prochaineAPrevenir(planifiees ?? [], maintenant);
    if (!seance) {
      await logAuditEvent(supabase, 'patient_seance_absence_submit', participantId, ip, false, { motif: 'aucune_seance' });
      return res.status(404).json({ error: 'Aucune séance à venir' });
    }

    // Page restée ouverte pendant qu'une séance commençait : sans ce contrôle, l'absence partirait pour la suivante.
    const evaluation: Evaluation = seanceAffichee && seanceAffichee !== seance.id
      ? { ok: false, refus: 'autre_seance' }
      : evaluerAbsence(seance, maintenant);
    if (!evaluation.ok) {
      await logAuditEvent(supabase, 'patient_seance_absence_submit', participantId, ip, false, { seanceId: seance.id, motif: evaluation.refus });
      return res.status(409).json({ error: MESSAGES_REFUS_ABSENCE[evaluation.refus], code: evaluation.refus });
    }

    // Même réponse qu'avant : ni écriture ni audit. Rejouer la requête ne coûte rien.
    const dejaSignale = seance.absence_signalee_par_patient_le !== null;
    if (dejaSignale === signale) {
      return res.status(200).json({ ok: true, seanceId: seance.id, absenceSignalee: signale, inchange: true });
    }

    const { error: majErr } = await supabase
      .from('seances')
      .update({ absence_signalee_par_patient_le: signale ? new Date().toISOString() : null })
      .eq('id', seance.id)
      .eq('participant_id', participantId);
    if (majErr) {
      console.error('[activite/seance-absence] écriture impossible:', resumeErreur(majErr));
      await logAuditEvent(supabase, 'patient_seance_absence_submit', participantId, ip, false, { seanceId: seance.id, motif: 'ecriture' });
      return res.status(500).json({ error: 'Erreur enregistrement' });
    }

    // Alerte au praticien PROPRIÉTAIRE uniquement (seance.praticien_id), et
    // uniquement à la SIGNALISATION, jamais à la rétractation (décidé). Ne
    // doit jamais faire échouer l'action elle-même : le patient doit
    // toujours pouvoir signaler, même si l'envoi push échoue — déjà garanti
    // par envoyerAlertePraticien (ne lève jamais), ce try/catch est une
    // seconde ceinture, pas la protection principale.
    if (signale) {
      try {
        await envoyerAlertePraticien(supabase, seance.praticien_id, {
          ...messageAbsenceSignaleePraticien({ prenom: participant.prenom, heure_debut: seance.heure_debut }),
          url: urlNotificationAbsencePraticien(seance.date),
          // Une notification par séance sur l'appareil (voir MessagePraticien.tag).
          tag: `absence-${seance.id}`,
        });
      } catch (err) {
        console.error('[activite/seance-absence] envoi alerte praticien échoué (non bloquant):', resumeErreur(err));
      }
    }

    await logAuditEvent(supabase, 'patient_seance_absence_submit', participantId, ip, true, { seanceId: seance.id, signale });
    return res.status(200).json({ ok: true, seanceId: seance.id, absenceSignalee: signale });
  }

  // ── facture-pdf ──────────────────────────────────────────────────────────
  // Lecture seule. La facture doit être dans la liste du bénéficiaire DU JETON
  // (documents_du_beneficiaire : émise, la sienne, pas masquée par le réglage
  // « proche payeur ») ; sinon 404, comme cours-presence. L'URL expire en 60 s.
  if (type === 'facture-pdf') {
    const ip = getClientIp(req);
    const r = await urlPdfFacturePatient(supabase, participantId, body.factureId);
    if (!r.ok) {
      await logAuditEvent(supabase, 'patient_facture_pdf', participantId, ip, false, { motif: r.motif, via_praticien: jeton.consultation });
      return res.status(r.statut).json({ error: r.erreur });
    }
    // via_praticien : sans lui, l'audit attribuerait au bénéficiaire une consultation faite par le praticien.
    await logAuditEvent(supabase, 'patient_facture_pdf', participantId, ip, true, { numero: r.numero, via_praticien: jeton.consultation });
    return res.status(200).json({ ok: true, url: r.url });
  }

  // ── exercice-libre ────────────────────────────────────────────────────────
  const { exerciceId, date, fait, note } = body;

  if (
    !exerciceId || typeof exerciceId !== 'string' ||
    (date !== undefined && !dateCivileValide(date)) ||
    (fait !== undefined && typeof fait !== 'boolean') ||
    (note !== undefined && note !== null && typeof note !== 'string')
  ) {
    return res.status(400).json({ error: 'Paramètres invalides' });
  }

  if (!texteDansLaBorne(note)) {
    return res.status(400).json({ error: MESSAGE_TEXTE_TROP_LONG });
  }

  const { data: activation } = await supabase
    .from('activites_autonomes')
    .select('actif')
    .eq('participant_id', participantId)
    .eq('type', 'exercice')
    .eq('reference', exerciceId)
    .maybeSingle();

  if (!activation?.actif) {
    await logAuditEvent(supabase, 'patient_exercice_libre_submit', participantId, getClientIp(req), false);
    return res.status(403).json({ error: 'Cet exercice n\'est pas activé pour ce patient' });
  }

  const { error: enregistrementErr } = await enregistrerValidationExercice(supabase, {
    participant_id: participantId,
    reference: exerciceId,
    date: typeof date === 'string' ? date : dateParisCivile(new Date()),
    fait: fait ?? true,
    note: typeof note === 'string' && note.trim() ? note.trim() : null,
  });

  if (enregistrementErr) {
    await logAuditEvent(supabase, 'patient_exercice_libre_submit', participantId, getClientIp(req), false);
    return res.status(500).json({ error: 'Erreur enregistrement' });
  }

  await logAuditEvent(supabase, 'patient_exercice_libre_submit', participantId, getClientIp(req), true);
  return res.status(200).json({ ok: true });
});
