import { v4 as uuidv4 } from 'uuid';
import type { Bilan } from '../types';
import { supabase } from '../lib/supabase';
import { resultatTm6 } from '../lib/tm6';
import { bilanEntame, plusRecent } from '../lib/brouillonBilan';

type BilanForm = Omit<Bilan, 'id'>;

export interface BrouillonBilan {
  id: string;
  participantId: string;
  dateCreation: string;
  dateDerniereModif: string;
  etapeActuelle: number;
  data: Partial<BilanForm>;
  completionPct: number;
  estTermine: boolean;
}

// ── Isolation par utilisateur ─────────────────────────────────────────────────
let _currentUserId: string | null = null;

/** Praticien connecté, pour ranger sous son nom ce qui reste sur l'appareil. */
export const utilisateurDesBrouillons = () => _currentUserId ?? 'anon';

export function setCurrentUserId(id: string | null): void {
  _currentUserId = id;
}

const cle = (participantId: string) =>
  `brouillon_bilan_${utilisateurDesBrouillons()}_${participantId}`;

function calculerCompletion(data: Partial<BilanForm>): number {
  const vals = [
    data.equilibre?.droite, data.equilibre?.gauche,
    data.chairStand30,
    data.handGrip?.droite, data.handGrip?.gauche,
    data.tug3m,
    data.souplesse?.valeur,
    data.tm6 ? resultatTm6(data.tm6 as Bilan['tm6']).valeur : null,
    data.memoire?.scoreImmediat, data.memoire?.scoreDiffere,
  ];
  const filled = vals.filter(v => v !== null && v !== undefined).length;
  return Math.round((filled / vals.length) * 100);
}

export function getBrouillon(participantId: string): BrouillonBilan | null {
  try {
    const raw = localStorage.getItem(cle(participantId));
    if (!raw) return null;
    const b: BrouillonBilan = JSON.parse(raw);
    // Les bilans commencés vides laissés avant le 24/12/2026 ne se proposent plus.
    return b.estTermine || !bilanEntame(b.data) ? null : b;
  } catch { return null; }
}

export function sauvegarderBrouillon(
  participantId: string,
  etape: number,
  data: Partial<BilanForm>
): void {
  const existant = getBrouillon(participantId);
  // Rien de saisi : pas de « bilan commencé ». Un brouillon existant suit, lui, même quand on y efface tout.
  if (!existant && !bilanEntame(data)) return;
  const brouillon: BrouillonBilan = {
    id: existant?.id ?? uuidv4(),
    participantId,
    dateCreation: existant?.dateCreation ?? new Date().toISOString(),
    dateDerniereModif: new Date().toISOString(),
    etapeActuelle: etape,
    data,
    completionPct: calculerCompletion(data),
    estTermine: false,
  };
  localStorage.setItem(cle(participantId), JSON.stringify(brouillon));
}

// Horodatage de la dernière suppression, par clé. Un formulaire qui disparaît
// écrit sa sauvegarde en attente (voir BilanStepper) — sauf si le brouillon a
// été supprimé VOLONTAIREMENT depuis son ouverture (bilan enregistré,
// « Recommencer »), sinon il le ferait réapparaître.
const suppressions = new Map<string, number>();

export function supprimerBrouillon(participantId: string): void {
  localStorage.removeItem(cle(participantId));
  suppressions.set(cle(participantId), Date.now());
}

export function brouillonSupprimeDepuis(participantId: string, depuis: number): boolean {
  // Strictement après : « Recommencer » supprime puis rouvre le formulaire,
  // parfois dans la même milliseconde — ce formulaire-là doit être sauvegardé.
  return (suppressions.get(cle(participantId)) ?? 0) > depuis;
}

// ── Fonctions Supabase (cloud backup, fail silently si table absente) ─────────

export async function syncBrouillonToSupabase(
  participantId: string,
  brouillon: BrouillonBilan,
  praticienId: string
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('bilans_brouillons')
      .upsert(
        {
          participant_id: participantId,
          praticien_id:   praticienId,
          etape_actuelle: brouillon.etapeActuelle,
          donnees:        brouillon.data,
          completion_pct: brouillon.completionPct,
          updated_at:     new Date().toISOString(),
        },
        { onConflict: 'participant_id,praticien_id' }
      );
    return !error;
  } catch {
    return false;
  }
}

export async function loadBrouillonFromSupabase(
  participantId: string,
  praticienId: string
): Promise<BrouillonBilan | null> {
  try {
    const { data, error } = await supabase
      .from('bilans_brouillons')
      .select('*')
      .eq('participant_id', participantId)
      .eq('praticien_id', praticienId)
      .maybeSingle();
    if (error || !data || !bilanEntame(data.donnees as Partial<BilanForm>)) return null;
    return {
      id:                  data.id,
      participantId,
      dateCreation:        data.created_at,
      dateDerniereModif:   data.updated_at,
      etapeActuelle:       data.etape_actuelle,
      data:                data.donnees as Partial<BilanForm>,
      completionPct:       data.completion_pct,
      estTermine:          false,
    };
  } catch {
    return null;
  }
}

async function deleteBrouillonFromSupabase(
  participantId: string,
  praticienId: string
): Promise<void> {
  try {
    await supabase
      .from('bilans_brouillons')
      .delete()
      .eq('participant_id', participantId)
      .eq('praticien_id',   praticienId);
  } catch { /* non bloquant */ }
}

/** Efface le brouillon ici ET en ligne : « Recommencer » ne retirait que la copie de l'appareil, l'autre revenait. */
export async function oublierBrouillon(participantId: string): Promise<void> {
  supprimerBrouillon(participantId);
  if (_currentUserId) await deleteBrouillonFromSupabase(participantId, _currentUserId);
}

/** Charge TOUS les brouillons cloud d'un praticien et les restaure dans localStorage.
 *  Appelé après SIGNED_IN pour récupérer les drafts après logout ou changement d'appareil.
 *  Fail silently si la table bilans_brouillons n'existe pas encore. */
export async function loadAllBrouillonsFromSupabase(praticienId: string): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('bilans_brouillons')
      .select('*')
      .eq('praticien_id', praticienId);
    if (error || !data || data.length === 0) return;

    for (const row of data) {
      // Dates et avancement d'origine, pas ceux de la restauration : passer par
      // sauvegarderBrouillon datait chaque brouillon de la connexion, d'où « il y a 0 min »
      // sur tous les bilans en cours du tableau de bord (constaté le 23/11/2026).
      const donnees = row.donnees as Partial<BilanForm>;
      const enLigne: BrouillonBilan = {
        id: row.id ?? uuidv4(),
        participantId: row.participant_id,
        dateCreation: row.created_at ?? new Date().toISOString(),
        dateDerniereModif: row.updated_at ?? row.created_at ?? new Date().toISOString(),
        etapeActuelle: row.etape_actuelle ?? 0,
        data: donnees,
        completionPct: calculerCompletion(donnees),
        estTermine: false,
      };
      // Le plus récent gagne (24/12/2026). La copie de l'appareil était toujours gardée : un bilan commencé sur le
      // téléphone puis avancé sur l'ordinateur revenait à son début, et la saisie suivante écrasait le reste.
      if (plusRecent(getBrouillon(row.participant_id), enLigne) === enLigne) {
        localStorage.setItem(cle(row.participant_id), JSON.stringify(enLigne));
      }
    }
  } catch { /* non bloquant */ }
}

export function getAllBrouillons(): BrouillonBilan[] {
  const result: BrouillonBilan[] = [];
  const prefix = `brouillon_bilan_${_currentUserId ?? 'anon'}_`;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const b: BrouillonBilan = JSON.parse(raw);
      if (!b.estTermine && bilanEntame(b.data)) result.push(b);
    } catch { /* brouillon illisible : ignoré, les autres restent proposés */ }
  }
  return result.sort((a, b) => b.dateDerniereModif.localeCompare(a.dateDerniereModif));
}
