// api/_lib/patientSession.ts
//
// Émission d'un token de session patient — deux chemins d'entrée, fusionnés
// dans api/patient/session.ts (auparavant deux endpoints séparés,
// api/patient/login.ts et api/patient/praticien-acces.ts, fusionnés pour
// rester sous la limite de fonctions serverless du plan Vercel Hobby) :
//   - connexionParCode    : connexion directe par code_acces (patient)
//   - accesViaPraticien   : accès délégué par le praticien propriétaire,
//                           sans code (JWT Supabase du praticien en entrée)
//
// Extrait en _lib pour rester testable sans mock HTTP, même approche que
// api/_lib/rappels.ts / api/_lib/planningIcs.ts.

import type { SupabaseClient } from '@supabase/supabase-js';
import { signPatientToken, consommerTentativeConnexion, logAuditEvent } from './patientAuth.js';
import { aAccesAuxDossiers, praticienDuJeton } from './praticienAuth.js';

export interface SessionResultat {
  status: number;
  body: { token: string; participantId: string } | { error: string };
}

// Connexion patient par code d'accès (code_acces, unique, 8 caractères).
// Rate limiting : 5 tentatives / 15 min / IP (identique à l'ancien
// api/patient/login.ts).
export async function connexionParCode(supabase: SupabaseClient, code: string, ip: string): Promise<SessionResultat> {
  // Normalisation : les codes sont générés en majuscules (src/utils/codeAcces.ts).
  const codeEntre = typeof code === 'string' ? code.trim().toUpperCase() : '';
  if (!codeEntre) {
    return { status: 400, body: { error: 'Code requis' } };
  }

  const tentative = await consommerTentativeConnexion(supabase, ip);
  if (tentative === 'indisponible') {
    return { status: 503, body: { error: 'Connexion momentanément indisponible. Réessayez dans quelques minutes.' } };
  }
  if (tentative === 'refuse') {
    await logAuditEvent(supabase, 'patient_login', null, ip, false);
    return { status: 429, body: { error: 'Trop de tentatives. Réessayez dans 15 minutes.' } };
  }

  // NULL = '<code>' est toujours faux en SQL : un participant sans
  // code_acces (pas encore backfillé) ne peut jamais matcher.
  const { data: patient, error } = await supabase
    .from('participants')
    .select('id')
    .eq('code_acces', codeEntre)
    .maybeSingle();

  if (error) {
    return { status: 500, body: { error: 'Erreur serveur' } };
  }

  if (!patient) {
    await logAuditEvent(supabase, 'patient_login', null, ip, false);
    return { status: 401, body: { error: 'Ce code ne correspond à aucun compte. Contactez votre enseignant APA.' } };
  }

  await logAuditEvent(supabase, 'patient_login', patient.id, ip, true);
  const token = await signPatientToken(patient.id);
  return { status: 200, body: { token, participantId: patient.id } };
}

// Accès délégué : le praticien authentifié (JWT Supabase standard, pas de
// code) ouvre l'espace patient d'un bénéficiaire lui appartenant. Même
// format de token/durée que connexionParCode (identique à l'ancien
// api/patient/praticien-acces.ts).
export async function accesViaPraticien(
  supabase: SupabaseClient,
  praticienToken: string,
  participantId: string,
  ip: string,
): Promise<SessionResultat> {
  if (!participantId || typeof participantId !== 'string') {
    return { status: 400, body: { error: 'participantId requis' } };
  }

  const praticien = await praticienDuJeton(supabase, praticienToken);
  if (!praticien.ok) return { status: praticien.status, body: { error: praticien.error } };

  const acces = await aAccesAuxDossiers(supabase, praticien.userId, [participantId]);
  if (acces === null) {
    return { status: 500, body: { error: 'Erreur serveur' } };
  }

  // Le journal dit QUEL professionnel a ouvert l'espace (2026-12-22) : il ne gardait que le dossier et l'IP.
  const auteur = { praticienId: praticien.userId };
  if (!acces) {
    await logAuditEvent(supabase, 'patient_access_via_praticien', participantId, ip, false, auteur);
    return { status: 403, body: { error: 'Ce patient ne fait pas partie de votre liste.' } };
  }

  await logAuditEvent(supabase, 'patient_access_via_praticien', participantId, ip, true, auteur);
  // Consultation seule (F202) : les routes d'écriture refusent ce jeton.
  const token = await signPatientToken(participantId, { consultation: true });
  return { status: 200, body: { token, participantId } };
}
