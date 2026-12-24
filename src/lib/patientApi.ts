// Client fetch pour /api/patient/* (T3 — sécurisation Horizon).
// Remplace les appels Supabase directs (anon) de l'espace patient : toutes
// les requêtes passent par des endpoints serverless qui valident le code
// patient / le JWT côté serveur (clé service_role, jamais exposée ici).

import type { RaisonExercice, RaisonSeance } from './raisonsPatient';
import type { CoursPatientRecord, ReponseAnnonceeCours } from './coursPatient';
import type { FacturePatient } from './facturesPatient';

interface PatientMeResponse {
  participantId: string;
  participant: Record<string, unknown>;
  /** Prénom du praticien (seul), null s'il n'est pas renseigné. Optionnel : absent d'une ancienne réponse. */
  praticienPrenom?: string | null;
  bilans: Record<string, unknown>[];
  seances: Record<string, unknown>[];
  /**
   * Cours collectifs du bénéficiaire, déjà filtrés côté serveur (pas de note du
   * praticien, présence seulement sur un cours réalisé). Optionnel : une réponse
   * qui n'en porte pas s'affiche comme « aucun cours ».
   */
  coursCollectifs?: CoursPatientRecord[];
  programmes: Record<string, unknown>[];
  programmeSeances: Record<string, unknown>[];
  programmePlanning: Record<string, unknown>[];
  programmeExercices: Record<string, unknown>[];
  documentsPatient: { id: string; titre: string; contenu: string; date_creation: string }[];
  /** Factures et avoirs émis visibles du bénéficiaire (point D, D2). Optionnel : absent d'une ancienne réponse. */
  factures?: FacturePatient[];
  seancesPatient: Record<string, unknown>[];
  exercicesRealises: { seance_patient_id: string; realise: boolean }[];
  /** Décompte total des séances autonomes validées, par programme_id — non limité aux 15 dernières (cf. seancesPatient). */
  seancesAutonomesCount: Record<string, number>;
  /** Ids des tests étalons activés par le praticien pour ce patient — un test absent de cette liste n'existe pas pour le patient. */
  testsEtalonsActifs: string[];
  testsEtalonsResultats: { id: string; test_id: string; valeur: number; date_test: string }[];
  exercicesLibresActifs: { id: string; exercice_id: string; nom: string; description: string | null; consigne_securite: string | null; categorie: string | null }[];
  exercicesLibresValidations: { exercice_id: string; date: string; fait: boolean; note: string | null }[];
}

interface SeanceAEnregistrer {
  /** Le même à chaque essai : le serveur remplace l'essai précédent au lieu de refuser (api/_lib/seanceFaite.ts). */
  id?: string;
  programmeId: string;
  seanceId: string;
  dateSeance: string;
  statut: 'terminee' | 'partielle' | 'en_cours' | 'non_realisee';
  raison?: RaisonSeance;
  /** Combientième fois ce jour-là. */
  passage: number;
  commentairePatient?: string | null;
  dureeMinutes?: number;
  exercices: { id: string; realise: boolean; commentaire?: string; raison?: RaisonExercice }[];
}

// Connexion patient par code d'accès et accès délégué par le praticien
// (sans code) partagent le même endpoint fusionné /api/patient/session,
// dispatché côté serveur selon la présence de "code" dans le body vs un
// en-tête Authorization — voir api/patient/session.ts.

export async function patientLogin(code: string): Promise<{ token: string; participantId: string } | { error: string }> {
  try {
    const res = await fetch('/api/patient/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json();
    if (!res.ok) return { error: data?.error ?? 'Erreur de connexion.' };
    return data;
  } catch {
    return { error: 'Erreur de connexion. Vérifiez votre réseau et réessayez.' };
  }
}

// Accès praticien à l'espace patient sans saisie du code_acces : authHeader
// doit contenir le JWT Supabase du praticien (cf. getAuthHeader, lib/supabase.ts).
// Le serveur vérifie que le patient lui appartient avant de renvoyer un token.
export async function patientAccesPraticien(
  authHeader: Record<string, string>,
  participantId: string,
): Promise<{ token: string; participantId: string } | { error: string }> {
  try {
    const res = await fetch('/api/patient/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: JSON.stringify({ participantId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data?.error ?? 'Erreur de connexion.' };
    return data;
  } catch {
    return { error: 'Erreur de connexion. Vérifiez votre réseau et réessayez.' };
  }
}

export async function patientFetchMe(token: string): Promise<{ ok: true; data: PatientMeResponse } | { ok: false; status: number }> {
  try {
    const res = await fetch('/api/patient/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** En-tête des documents du praticien (nom, contact, logo). `null` si le réseau manque : le PDF sort sans lui. */
export async function patientEnteteDocuments(token: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch('/api/patient/me?partie=entete', { headers: { Authorization: `Bearer ${token}` } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export async function patientSauvegarderSeance(
  token: string,
  payload: SeanceAEnregistrer,
): Promise<{ ok: boolean; seancePatientId?: string; error?: string }> {
  try {
    const res = await fetch('/api/patient/seance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error };
    return { ok: true, seancePatientId: data.seancePatientId };
  } catch {
    return { ok: false };
  }
}

export async function patientEnvoyerRetour(
  token: string,
  payload: { seanceId?: string | null; borgRpe: number; bienEtre: number },
): Promise<boolean> {
  try {
    const res = await fetch('/api/patient/retour-seance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      console.error('[patientEnvoyerRetour] échec', res.status, body?.error);
    }
    return res.ok;
  } catch (err) {
    console.error('[patientEnvoyerRetour] erreur réseau', err);
    return false;
  }
}

export async function patientEnregistrerTestEtalon(
  token: string,
  payload: { testId: string; valeur: number },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/patient/activite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: 'test-etalon', ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error };
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function patientMarquerExerciceLibre(
  token: string,
  payload: { exerciceId: string; fait: boolean; note?: string },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/patient/activite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: 'exercice-libre', ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error };
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

// Enregistre un abonnement push (rappels-patients, T2).
export async function patientActiverRappels(token: string, subscription: PushSubscriptionJSON): Promise<boolean> {
  try {
    const res = await fetch('/api/patient/push-subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ subscription }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Supprime un abonnement push (désactive les rappels sur cet appareil).
export async function patientDesactiverRappels(token: string, endpoint: string): Promise<boolean> {
  try {
    const res = await fetch('/api/patient/push-subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ endpoint }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

type ResultatAnnoncePresence =
  | { ok: true; presenceAnnoncee: ReponseAnnonceeCours }
  | {
      ok: false;
      /** 0 = réseau injoignable (pas une réponse du serveur). 409 = le cours n'accepte plus de réponse. */
      status: number;
      /** Code lisible renvoyé par le serveur sur un 409 : cours_annule, cours_realise, deja_commence… */
      code?: string;
      error?: string;
    };

/**
 * « Je viens » / « Je ne viens pas » pour un cours collectif. Le participant vient du JETON,
 * jamais de cette requête : on n'envoie que l'identifiant du cours et la réponse.
 */
export async function patientAnnoncerPresence(
  token: string,
  coursId: string,
  reponse: ReponseAnnonceeCours,
): Promise<ResultatAnnoncePresence> {
  try {
    const res = await fetch('/api/patient/activite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: 'cours-presence', coursId, reponse }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, status: res.status, code: data?.code, error: data?.error };
    return { ok: true, presenceAnnoncee: data?.presenceAnnoncee ?? reponse };
  } catch {
    return { ok: false, status: 0, error: 'Connexion impossible. Vérifiez votre réseau et réessayez.' };
  }
}

type ResultatSignalementAbsence =
  | { ok: true; seanceId: string; absenceSignalee: boolean }
  | {
      ok: false;
      /** 0 = réseau injoignable (pas une réponse du serveur). 404 = aucune séance à venir. 409 = trop tard. 429 = trop de requêtes. */
      status: number;
      /** Code lisible renvoyé par le serveur sur un 409 : seance_realisee, deja_commencee… */
      code?: string;
      error?: string;
    };

/**
 * Signale (`signale: true`) ou annule le signalement (`signale: false`) d'une
 * absence pour la PROCHAINE séance planifiée du bénéficiaire. Le participant
 * vient du JETON ; aucune séance à désigner dans cette requête, elle porte
 * toujours sur la même séance que la carte « prochain rendez-vous ».
 */
export async function patientSignalerAbsence(
  token: string,
  signale: boolean,
  /** Séance affichée : le serveur choisit la prochaine lui-même et refuse si ce n'est pas celle-là. */
  seanceAffichee: string,
): Promise<ResultatSignalementAbsence> {
  try {
    const res = await fetch('/api/patient/activite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: 'seance-absence', signale, seanceAffichee }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, status: res.status, code: data?.code, error: data?.error };
    return { ok: true, seanceId: data?.seanceId, absenceSignalee: data?.absenceSignalee ?? signale };
  } catch {
    return { ok: false, status: 0, error: 'Connexion impossible. Vérifiez votre réseau et réessayez.' };
  }
}

type ResultatUrlPdfFacture =
  | { ok: true; url: string }
  /** 0 = réseau injoignable. 404 = facture inconnue ou non visible. 409 = PDF en préparation. 429 = trop de requêtes. */
  | { ok: false; status: number; error?: string };

/**
 * URL signée (60 s) du PDF d'une facture du bénéficiaire, demandée au moment du clic : le lien n'est
 * jamais conservé. Le serveur vérifie que la facture est bien dans SA liste (participant du jeton).
 */
export async function patientUrlPdfFacture(token: string, factureId: string): Promise<ResultatUrlPdfFacture> {
  try {
    const res = await fetch('/api/patient/activite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: 'facture-pdf', factureId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data?.url !== 'string') return { ok: false, status: res.ok ? 500 : res.status, error: data?.error };
    return { ok: true, url: data.url };
  } catch {
    return { ok: false, status: 0, error: 'Connexion impossible. Vérifiez votre réseau et réessayez.' };
  }
}
