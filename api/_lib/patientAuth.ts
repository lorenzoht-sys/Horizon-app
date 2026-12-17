// Fonctions partagées par les endpoints /api/patient/* (T3 — sécurisation Horizon).
// Utilisent la clé service_role (jamais exposée au client) pour accéder à
// Supabase en contournant RLS, après avoir validé le code/token côté serveur.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SignJWT, jwtVerify } from 'jose';
import { consommerLimiteDebit } from './limitesDebit.js';

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MINUTES = 15;
const SESSION_DURATION = '30d';

export function getServiceClient(): SupabaseClient {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Configuration Supabase manquante (VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

function getSecretKey(): Uint8Array {
  const secret = process.env.PATIENT_SESSION_SECRET;
  if (!secret) throw new Error('PATIENT_SESSION_SECRET non configuré');
  return new TextEncoder().encode(secret);
}

export async function signPatientToken(participantId: string): Promise<string> {
  return new SignJWT({ participant_id: participantId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(SESSION_DURATION)
    .sign(getSecretKey());
}

export async function verifyPatientToken(token: string): Promise<string> {
  // Algorithme épinglé (2026-11-12) : avec une clé symétrique, jose refuse déjà
  // `none` et les algorithmes asymétriques, mais accepterait HS384/HS512. Les
  // jetons sont émis en HS256 (signPatientToken) : rien d'autre n'est légitime.
  const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ['HS256'] });
  const participantId = payload.participant_id;
  if (typeof participantId !== 'string' || !participantId) {
    throw new Error('Token invalide');
  }
  return participantId;
}

export function extractBearerToken(req: { headers: Record<string, string | string[] | undefined> }): string | null {
  const header = req.headers.authorization ?? req.headers.Authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}

export function getClientIp(req: { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  if (Array.isArray(fwd) && fwd.length > 0) return fwd[0];
  return req.socket?.remoteAddress ?? 'unknown';
}

// Rate limiting : 5 tentatives / 15 min / IP. Table patient_login_attempts
// jusqu'au 2026-12-11, puis limites_debit, portée 'connexion_patient'
// (api/_lib/limitesDebit.ts, lot Q-8C2).
export async function checkRateLimit(supabase: SupabaseClient, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60_000).toISOString();
  const { count } = await supabase
    .from('limites_debit')
    .select('id', { count: 'exact', head: true })
    .eq('portee', 'connexion_patient')
    .eq('ip', ip)
    .gte('created_at', since);
  return (count ?? 0) < RATE_LIMIT_MAX;
}

export async function recordLoginAttempt(supabase: SupabaseClient, ip: string): Promise<void> {
  await supabase.from('limites_debit').insert({ portee: 'connexion_patient', ip });
}

/**
 * Compte une tentative de connexion de cette IP et dit si elle passe (audit du 2026-12-09, F204).
 * Une seule opération en base (consommer_limite_debit) : des tentatives simultanées ne passent plus
 * toutes. Échec FERMÉ, contrairement à l'ancien comptage (`count ?? 0` laissait passer sur une panne) :
 * sans compteur, la connexion par code n'a plus de limite, et ce code ouvre un dossier de santé.
 *   - 'accepte'      : tentative comptée, poursuivre ;
 *   - 'refuse'       : plafond atteint (429) ;
 *   - 'indisponible' : compteur en panne (503), rien n'est tenté.
 * Si la migration 20261220110000 n'est pas encore appliquée (fonction absente), repli sur l'ancien
 * comptage en deux requêtes, pour qu'un déploiement du code avant la migration ne coupe pas la
 * connexion des bénéficiaires. Repli à retirer une fois la migration appliquée en production.
 */
export async function consommerTentativeConnexion(
  supabase: SupabaseClient,
  ip: string,
): Promise<'accepte' | 'refuse' | 'indisponible'> {
  const issue = await consommerLimiteDebit(supabase, { portee: 'connexion_patient', ip }, {
    max: RATE_LIMIT_MAX,
    fenetreMinutes: RATE_LIMIT_WINDOW_MINUTES,
  });
  if (issue === 'accepte' || issue === 'refuse') return issue;
  if (issue === 'erreur') return 'indisponible';
  console.error('[patientAuth] consommer_limite_debit absente : ancien comptage (migration 20261220110000 à appliquer)');
  if (!(await checkRateLimit(supabase, ip))) return 'refuse';
  await recordLoginAttempt(supabase, ip);
  return 'accepte';
}

export type AuditEventType =
  | 'patient_login' | 'patient_data_access' | 'patient_seance_submit' | 'patient_retour_submit'
  | 'patient_test_etalon_submit' | 'patient_exercice_libre_submit' | 'patient_access_via_praticien'
  // Réponse « Je viens / Je ne viens pas » à un cours collectif (metadata : coursId, réponse ou motif du refus).
  | 'patient_cours_presence_submit'
  // Signalement (ou annulation du signalement) d'absence à la prochaine séance
  // planifiée (metadata : seanceId, signale, ou motif du refus).
  | 'patient_seance_absence_submit'
  // Demande d'URL signée (60 s) du PDF d'une facture (metadata : numero, ou motif du refus).
  | 'patient_facture_pdf'
  // Action praticien (pas patient) — même table : pas de raison de dupliquer
  // un mécanisme d'audit générique pour une différence d'origine de l'action.
  | 'praticien_seances_supprimees_fin_contrat'
  // Actions administrateur (étape 4 des rôles). Elles portent toujours
  // `participant_id = null` : elles ne concernent aucun patient, elles
  // concernent un COMPTE. Conséquence voulue et utile — les deux policies de
  // lecture de `audit_logs` exigent `participant_id IS NOT NULL`, donc ces
  // lignes sont invisibles à tout compte authentifié et ne sont lisibles que
  // par `service_role`. Un admin ne peut donc pas relire, ni a fortiori
  // effacer, la trace de ses propres actions (la table est en plus
  // append-only, cf. 20260817_securite_03_audit_logs_immuable.sql).
  | 'admin_comptes_consultes'
  | 'admin_praticien_desactive'
  | 'admin_praticien_reactive'
  | 'admin_praticien_invite';

// Journal d'audit des accès à l'espace patient (connexions et accès aux
// données de santé) et de certaines actions praticien sensibles, à des fins
// de conformité (table supabase/migrations/20260613_audit_logs.sql).
// metadata (colonne ajoutée par 20260715_audit_logs_metadata.sql) : détails
// structurés optionnels propres à l'événement (ex : contratId, nombre de
// séances supprimées, plage de dates) — absent pour les événements patient
// existants, qui n'en ont pas besoin.
export async function logAuditEvent(
  supabase: SupabaseClient,
  eventType: AuditEventType,
  participantId: string | null,
  ip: string,
  success: boolean,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await supabase.from('audit_logs').insert({ event_type: eventType, participant_id: participantId, ip, success, metadata: metadata ?? null });
}
