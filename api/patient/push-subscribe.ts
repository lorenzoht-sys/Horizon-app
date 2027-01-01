// POST   /api/patient/push-subscribe — enregistre un abonnement push pour le
//        patient authentifié (rappels-patients, T2).
// DELETE /api/patient/push-subscribe — supprime un abonnement (désactivation
//        des rappels sur cet appareil).
//
// Le patient ne peut écrire que ses propres abonnements (participant_id issu
// du JWT, jamais fourni par le client) — clé service_role utilisée pour
// contourner RLS (les abonnements ne sont pas accessibles en écriture aux
// utilisateurs authentifiés Supabase, voir 20260615_rappels_patients.sql).

import { getServiceClient, lireJetonPatient, refusSession, MESSAGE_CONSULTATION_SEULE, type JetonPatient, extractBearerToken } from '../_lib/patientAuth.js';
import { withSentry } from '../_lib/sentry.js';
import { endpointPushAutorise } from '../_lib/pushEndpoint.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import { resumeErreur } from '../_lib/journal.js';

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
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

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[patient/push-subscribe] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const refus = await refusSession(supabase, jeton);
  if (refus) return res.status(refus.statut).json({ error: refus.error });

  if (req.method === 'POST') {
    // Forme attendue d'un PushSubscription sérialisé. Rien n'est garanti : le
    // chaînage optionnel et les `typeof` ci-dessous écartent toute autre forme.
    const subscription = req.body?.subscription as
      | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null }
      | null
      | undefined;
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const authKey = subscription?.keys?.auth;
    if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof authKey !== 'string') {
      return res.status(400).json({ error: 'Abonnement invalide' });
    }
    // Le serveur enverra une requête à cette adresse : seul un service push de navigateur est accepté
    // (api/_lib/pushEndpoint.ts, audit F105).
    if (!endpointPushAutorise(endpoint)) {
      return res.status(400).json({ error: 'Abonnement invalide' });
    }

    const userAgent = req.headers['user-agent'] ?? null;
    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        participant_id: participantId,
        endpoint,
        p256dh,
        auth_key: authKey,
        user_agent: typeof userAgent === 'string' ? userAgent : null,
      },
      { onConflict: 'participant_id,endpoint' },
    );

    if (error) return res.status(500).json({ error: 'Erreur serveur' });
    return res.status(200).json({ ok: true });
  }

  // DELETE
  const { endpoint } = req.body ?? {};
  if (typeof endpoint !== 'string' || !endpoint) {
    return res.status(400).json({ error: 'endpoint requis' });
  }
  await supabase.from('push_subscriptions').delete().eq('participant_id', participantId).eq('endpoint', endpoint);
  return res.status(200).json({ ok: true });
});
