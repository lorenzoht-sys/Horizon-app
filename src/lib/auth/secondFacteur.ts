// Double authentification des praticiens (2027-01-04).
//
// Après le mot de passe, Supabase ouvre une session de premier niveau (aal1). Si le compte a une application de codes
// confirmée, il faut encore le code pour passer en aal2. L'écran qui le demande est une commodité : c'est la base
// qui refuse (migration 20270104100000_second_facteur.sql) et l'API (api/_lib/praticienAuth.ts).
import { supabase } from '../supabase';
import { FOURNISSEUR_AUTH } from './configAuth';
import type { SessionPraticien } from './keycloak';

/** Niveau d'un jeton, sans le vérifier : ne sert qu'à choisir l'écran. */
function niveauDuJeton(jeton: string): string | null {
  try {
    const corps = jeton.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(corps)) as { aal?: string }).aal ?? null;
  } catch {
    return null;
  }
}

/**
 * Vrai si cette session attend encore le code. Synchrone et sans appel à `supabase.auth` : elle est lue dans
 * le rappel d'onAuthStateChange, où un tel appel bloquerait la connexion.
 */
export function codeAttendu(session: SessionPraticien): boolean {
  return (session.user.factors ?? []).some(f => f.status === 'verified') && niveauDuJeton(session.access_token) !== 'aal2';
}

export interface AppareilDeCodes { id: string; nom: string; ajouteLe: string }

export const SECOND_FACTEUR_DISPONIBLE = FOURNISSEUR_AUTH === 'supabase';
/** Deux téléphones au plus : le second sert de secours si le premier est perdu. */
export const APPAREILS_MAX = 2;

/** Applications de codes confirmées. Lève une erreur si la lecture échoue : « aucune » serait faux. */
export async function lireAppareils(): Promise<AppareilDeCodes[]> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return data.totp.map(f => ({ id: f.id, nom: f.friendly_name || 'Téléphone', ajouteLe: f.created_at }));
}

/** Vérifie un code : ouvre la session complète (connexion) ou confirme un nouvel appareil (réglages). */
export async function verifierCode(appareilId: string, code: string): Promise<boolean> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: appareilId, code });
  if (error && error.code !== 'mfa_verification_failed') throw error;
  return !error;
}

/** Commence l'ajout d'un appareil. Les ajouts abandonnés sont retirés d'abord : ils bloqueraient le nom. */
export async function commencerAjout(): Promise<{ id: string; adresse: string; cle: string }> {
  const { data: liste, error: lecture } = await supabase.auth.mfa.listFactors();
  if (lecture) throw lecture;
  for (const f of liste.all.filter(x => x.status === 'unverified')) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const pris = new Set(liste.totp.map(f => f.friendly_name));
  const nom = ['Premier téléphone', 'Second téléphone'].find(n => !pris.has(n)) ?? `Téléphone ${Date.now()}`;
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'Horizon', friendlyName: nom });
  if (error) throw error;
  return { id: data.id, adresse: data.totp.uri, cle: data.totp.secret };
}

export async function retirerAppareil(id: string): Promise<void> {
  const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
  if (error) throw error;
  // Le jeton en cours garde l'ancienne liste d'appareils jusqu'à son renouvellement.
  await supabase.auth.refreshSession();
}
