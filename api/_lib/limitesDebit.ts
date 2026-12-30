// Table unique des limites de débit (lot Q-8C2, 2026-12-11 ; migrations
// 20261211120000_limites_debit_creation.sql puis 20261211120100_limites_debit_retrait_anciennes.sql).
//
// Remplace patient_login_attempts, claude_rate_limit et patient_activite_rate_limit : une ligne par
// tentative, discriminée par `portee`. Chaque limiteur garde ses propres seuil, fenêtre et clé de
// comptage, dans son fichier :
//   connexion_patient  api/_lib/patientAuth.ts        (ip)
//   assistant          plus aucun limiteur : l'IA a été retirée le 2026-12-30. La portée reste acceptée par la base
//                      et purgée ci-dessous, le temps que ses dernières lignes expirent.
//   activite_patient   api/_lib/activiteRateLimit.ts  (participant_id, type)
// La base impose les colonnes de chaque portée (contrainte limites_debit_colonnes_par_portee).
// Le nom de table reste écrit en clair dans chaque `.from('limites_debit')` : scripts/cartographie.mjs
// repère les tables à ce motif.

import type { SupabaseClient } from '@supabase/supabase-js';
import { resumeErreur } from './journal.js';

export const PORTEES_LIMITES_DEBIT = ['connexion_patient', 'assistant', 'activite_patient'] as const;
export type PorteeLimiteDebit = (typeof PORTEES_LIMITES_DEBIT)[number];

// Les anciennes tables n'étaient jamais purgées. Un jour couvre très largement la plus longue fenêtre de
// comptage (15 min, connexion patient) : une ligne purgée ne compte plus pour aucune limite.
export const RETENTION_LIMITES_DEBIT_HEURES = 24;

/**
 * Supprime les tentatives de plus d'un jour, toutes portées confondues. Appelée à chaque exécution du
 * cron horaire (api/cron/rappels.ts). Un seul DELETE portant son propre filtre (portée ET date), sans
 * lecture préalable (CLAUDE.md : jamais de select suivi d'un delete). Lève en cas d'erreur, pour que la
 * tâche apparaisse en échec dans la réponse du cron.
 */
export async function purgerLimitesDebit(
  supabase: SupabaseClient,
  maintenant: Date,
): Promise<{ supprimees: number; avant: string }> {
  const avant = new Date(maintenant.getTime() - RETENTION_LIMITES_DEBIT_HEURES * 3_600_000).toISOString();
  const { count, error } = await supabase
    .from('limites_debit')
    .delete({ count: 'exact' })
    .in('portee', [...PORTEES_LIMITES_DEBIT])
    .lt('created_at', avant);
  if (error) throw new Error(`purge des limites de débit impossible : ${error.code} ${error.message}`);
  return { supprimees: count ?? 0, avant };
}

/**
 * Issue d'un appel à consommer_limite_debit (migration 20261220110000, audit du 2026-12-09, F204) :
 *   - accepte          : sous le plafond, tentative enregistrée dans la même transaction ;
 *   - refuse           : plafond atteint, rien d'enregistré ;
 *   - erreur           : toute panne, fonction absente comprise ; chaque appelant choisit d'échouer
 *                        ouvert ou fermé.
 * Le repli sur l'ancien comptage en deux requêtes (fonction absente, PGRST202) a été retiré le
 * 2026-12-17, une fois la migration appliquée en production.
 * Compter puis enregistrer en une seule opération verrouillée par clé est ce qui fait tenir le plafond
 * face à des requêtes simultanées : en deux requêtes, toutes lisaient le même compte et passaient.
 */
export type IssueLimiteDebit = 'accepte' | 'refuse' | 'erreur';

export type CleLimiteDebit =
  | { portee: 'connexion_patient'; ip: string }
  | { portee: 'activite_patient'; participantId: string; type: string };

export async function consommerLimiteDebit(
  supabase: SupabaseClient,
  cle: CleLimiteDebit,
  seuil: { max: number; fenetreMinutes: number },
): Promise<IssueLimiteDebit> {
  const { data, error } = await supabase.rpc('consommer_limite_debit', {
    p_portee: cle.portee,
    p_ip: cle.portee === 'connexion_patient' ? cle.ip : null,
    p_participant_id: cle.portee === 'activite_patient' ? cle.participantId : null,
    p_type: cle.portee === 'activite_patient' ? cle.type : null,
    p_max: seuil.max,
    p_fenetre_minutes: seuil.fenetreMinutes,
  });
  if (error) {
    console.error(`[limitesDebit] ${cle.portee} : comptage impossible :`, resumeErreur(error));
    return 'erreur';
  }
  if (data === true) return 'accepte';
  if (data === false) return 'refuse';
  console.error(`[limitesDebit] ${cle.portee} : réponse inattendue de consommer_limite_debit`);
  return 'erreur';
}
