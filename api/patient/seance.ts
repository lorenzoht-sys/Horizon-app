// POST /api/patient/seance
// Enregistre une séance réalisée par le patient (seances_patient +
// exercices_realises). Le participant_id provient exclusivement du JWT,
// jamais du corps de la requête.

import { getServiceClient, lireJetonPatient, refusSession, MESSAGE_CONSULTATION_SEULE, type JetonPatient, extractBearerToken, getClientIp, logAuditEvent } from '../_lib/patientAuth.js';
import { enregistrerSeanceFaite, identifiantSeance } from '../_lib/seanceFaite.js';
import { withSentry } from '../_lib/sentry.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import {
  dateCivileValide, texteDansLaBorne, MESSAGE_TEXTE_TROP_LONG,
  EXERCICES_PAR_SEANCE_MAX, DUREE_SEANCE_MAX_MINUTES, PASSAGES_MAX, raisonExercice, raisonSeance,
} from '../_lib/saisiePatient.js';
import { resumeErreur } from '../_lib/journal.js';

// Typée `unknown[]` parce qu'on y cherche une valeur du corps non encore validée.
const STATUTS_VALIDES: readonly unknown[] = ['terminee', 'partielle', 'en_cours', 'non_realisee'];

// Comparaison d'ENSEMBLES, pas de cardinalités — règle de méthode de
// docs/archive/PLAN-BETA.md (« un contrôle compare un ensemble exact »). Compter les
// lignes renvoyées suffirait à laisser passer un id étranger dès qu'un id
// légitime est envoyé deux fois. Exporté pour être testé seul : c'est la
// partie du contrôle F-14 qui peut être écrite juste et se tromper quand même.
export function tousExercicesAutorises(idsRecus: string[], idsAutorises: string[]): boolean {
  const autorises = new Set(idsAutorises);
  return idsRecus.every(id => autorises.has(id));
}

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = extractBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Token manquant' });

  let jeton: JetonPatient;
  try {
    jeton = await lireJetonPatient(token);
  } catch {
    return res.status(401).json({ error: 'Session invalide ou expirée' });
  }
  // Jeton ouvert par le praticien : consultation seule (F202, voir patientAuth.ts).
  if (jeton.consultation) return res.status(403).json({ error: MESSAGE_CONSULTATION_SEULE });
  const participantId = jeton.participantId;

  const body = req.body ?? {};
  const { id, programmeId, seanceId, dateSeance, statut, commentairePatient, dureeMinutes, exercices, raison, passage = 1 } = body;

  if (
    !programmeId || typeof programmeId !== 'string' ||
    !seanceId || typeof seanceId !== 'string' ||
    !dateCivileValide(dateSeance) ||
    !STATUTS_VALIDES.includes(statut) ||
    typeof passage !== 'number' || !Number.isInteger(passage) || passage < 1 || passage > PASSAGES_MAX ||
    !Array.isArray(exercices) || exercices.length > EXERCICES_PAR_SEANCE_MAX
  ) {
    return res.status(400).json({ error: 'Paramètres invalides' });
  }
  // Une séance « non faite » n'a pas d'exercice : sinon elle pèserait sur le taux de réalisation.
  if (statut === 'non_realisee' && exercices.length > 0) {
    return res.status(400).json({ error: 'Paramètres invalides' });
  }
  // Bornes des saisies libres : voir api/_lib/saisiePatient.ts.
  if (
    !texteDansLaBorne(commentairePatient) ||
    exercices.some((ex: { commentaire?: unknown } | null | undefined) => ex && !texteDansLaBorne(ex.commentaire))
  ) {
    return res.status(400).json({ error: MESSAGE_TEXTE_TROP_LONG });
  }

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[seance] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const refus = await refusSession(supabase, jeton);
  if (refus) return res.status(refus.statut).json({ error: refus.error });

  // ── Anti-IDOR ─────────────────────────────────────────────────────────
  // Cette route utilise service_role, qui contourne RLS. Les trois
  // identifiants ci-dessous viennent du body et ne sont contraints en base
  // que par des FK, qui prouvent l'EXISTENCE d'une ligne, jamais son
  // APPARTENANCE au participant du JWT. Chaîne vérifiée sur le schéma réel
  // le 2026-09-03 :
  //   programmes.participant_id      -> participants(id)
  //   programme_seances.programme_id -> programmes(id)
  //   programme_exercices.seance_id  -> programme_seances(id)
  //
  // 404 partout, jamais 403 : un 403 confirmerait l'existence de la ligne et
  // rouvrirait l'oracle que ces contrôles ferment.

  // (1) Le programme appartient-il au participant du JWT ?
  const { data: programme, error: programmeErr } = await supabase
    .from('programmes')
    .select('id')
    .eq('id', programmeId)
    .eq('participant_id', participantId)
    .maybeSingle();

  if (programmeErr || !programme) {
    console.error('[seance] programmeId refusé:', programmeId, 'participant:', participantId, resumeErreur(programmeErr));
    await logAuditEvent(supabase, 'patient_seance_submit', participantId, getClientIp(req), false);
    return res.status(404).json({ error: 'Programme introuvable' });
  }

  // (2) La séance appartient-elle à CE programme ?
  const { data: programmeSeance, error: programmeSeanceErr } = await supabase
    .from('programme_seances')
    .select('id')
    .eq('id', seanceId)
    .eq('programme_id', programmeId)
    .maybeSingle();

  if (programmeSeanceErr || !programmeSeance) {
    console.error('[seance] seanceId refusé:', seanceId, 'programme:', programmeId, resumeErreur(programmeSeanceErr));
    await logAuditEvent(supabase, 'patient_seance_submit', participantId, getClientIp(req), false);
    return res.status(404).json({ error: 'Séance introuvable' });
  }

  // (3) [F-14] Chaque exercice appartient-il à CETTE séance ?
  // Un seul aller-retour, jamais un .eq() par exercice : interroger les ids
  // un par un recréerait, par le patron des réponses, l'oracle d'existence
  // que ce contrôle ferme. Les ids circulent légitimement jusqu'au navigateur
  // (GET /api/patient/me) et restent valides après un changement de
  // programme — ce ne sont pas des secrets.
  const idsRecus: string[] = exercices
    .filter((ex: { id?: unknown } | null | undefined) => ex && typeof ex.id === 'string')
    .map((ex: { id: string }) => ex.id);

  if (idsRecus.length > 0) {
    const { data: exercicesAutorises, error: exercicesErr } = await supabase
      .from('programme_exercices')
      .select('id')
      .eq('seance_id', seanceId)
      .in('id', idsRecus);

    if (exercicesErr || !tousExercicesAutorises(idsRecus, (exercicesAutorises ?? []).map((e: { id: string }) => e.id))) {
      console.error('[seance] exercices refusés pour la séance:', seanceId, resumeErreur(exercicesErr));
      await logAuditEvent(supabase, 'patient_seance_submit', participantId, getClientIp(req), false);
      return res.status(404).json({ error: 'Exercice introuvable' });
    }
  }

  // « Pas faite » ce matin, faite cet après-midi : la vraie séance remplace la note. Une seule ligne par séance, jour
  // et passage en base ; sans ce retrait, le bénéficiaire lisait « déjà validée ». Jamais l'inverse.
  if (statut !== 'non_realisee') {
    const { error: retraitErr } = await supabase
      .from('seances_patient')
      .delete()
      .eq('participant_id', participantId)
      .eq('seance_id', seanceId)
      .eq('date_seance', dateSeance)
      .eq('passage', passage)
      .eq('statut', 'non_realisee');
    if (retraitErr) console.error('[seance] note « non faite » non retirée:', resumeErreur(retraitErr));
  }

  const resultat = await enregistrerSeanceFaite(supabase, {
    ...(identifiantSeance(id) ? { id: identifiantSeance(id) } : {}),
    participant_id: participantId,
    programme_id: programmeId,
    seance_id: seanceId,
    date_seance: dateSeance,
    passage,
    statut: statut as string,
    ...(statut === 'non_realisee' ? { raison: raisonSeance(statut, raison) } : {}),
    commentaire_patient: typeof commentairePatient === 'string' && commentairePatient.trim() ? commentairePatient.trim() : null,
    // Hors bornes ou non entier : ignoré plutôt que refusé, la durée est une
    // information d'appoint et ne doit pas faire perdre la séance validée.
    duree_minutes: typeof dureeMinutes === 'number' && Number.isInteger(dureeMinutes) && dureeMinutes >= 0 && dureeMinutes <= DUREE_SEANCE_MAX_MINUTES ? dureeMinutes : null,
  }, exercices.filter((ex: { id?: unknown } | null | undefined) => ex && typeof ex.id === 'string').map((ex: { id: string; realise?: unknown; commentaire?: unknown }) => ({
    exercice_id: ex.id,
    realise: ex.realise === true,
    raison: raisonExercice(ex),
    commentaire: typeof ex.commentaire === 'string' && ex.commentaire.trim() ? ex.commentaire.trim() : null,
  })));

  if (!resultat.ok) {
    await logAuditEvent(supabase, 'patient_seance_submit', participantId, getClientIp(req), false);
    return resultat.motif === 'deja_validee'
      ? res.status(409).json({ error: 'Vous avez déjà validé cette séance aujourd\'hui.' })
      : res.status(500).json({ error: 'Erreur enregistrement séance' });
  }

  await logAuditEvent(supabase, 'patient_seance_submit', participantId, getClientIp(req), true);
  return res.status(200).json({ ok: true, seancePatientId: resultat.id });
});
