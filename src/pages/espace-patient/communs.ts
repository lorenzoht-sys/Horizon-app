import type { PdfPraticienSettings } from '../../components/export/PdfShared';
import { patientEnteteDocuments } from '../../lib/patientApi';



// ── Helpers ───────────────────────────────────────────────────────────────────

export function fmt(iso: string, options?: Intl.DateTimeFormatOptions): string {
  return new Date(iso + 'T12:00').toLocaleDateString('fr-FR', options ?? {
    weekday: 'long', day: 'numeric', month: 'long',
  });
}

export function fmtCourt(iso: string): string {
  return new Date(iso + 'T12:00').toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

export function fmtMoisAnnee(iso: string): string {
  return new Date(iso + 'T12:00').toLocaleDateString('fr-FR', {
    month: 'long', year: 'numeric',
  });
}

export function fmtHeure(h: string): string { return h.slice(0, 5); }

export interface SeancePatientRecord {
  id: string;
  programmeId: string;
  seanceId: string;
  dateSeance: string;
  passage?: number;
  statut: 'terminee' | 'partielle' | 'en_cours' | 'non_realisee';
  commentairePatient: string | null;
  dureeMinutes: number | null;
  nbRealises: number;
  nbTotal: number;
}

// ── Activités hors programme : tests étalons & exercices libres ────────────

export interface TestEtalonResultatRecord {
  id: string;
  testId: string;
  valeur: number;
  dateTest: string;
}

export interface ExerciceLibreActifRecord {
  id: string;
  exerciceId: string;
  nom: string;
  description: string | null;
  consigneSecurite: string | null;
}

export interface ExerciceLibreValidationRecord {
  exerciceId: string;
  date: string;
  fait: boolean;
}

// Lecture BRUTE du cache, delibérement — contrairement au reste de
// l'application, qui passe par chargerSettingsPraticien().
//
// Cette page s'affiche sur l'appareil du BENEFICIAIRE, ou le cache
// `settings_praticien` n'existe pas et n'a aucune raison d'exister. Les
// valeurs par defaut du module partage (un titre professionnel, notamment)
// affirmeraient ici quelque chose qu'on ne sait pas : mieux vaut le repli
// explicite « votre enseignant APA » que l'identite supposee d'un praticien.
//
// Le prénom, lui, vient du serveur (praticienPrenom). Avant le 24/12/2026 il n'était pas repris ici, et l'écran
// affichait « Partagé par votre », premier mot de « votre enseignant APA ».
export function loadPraticien(prenomServeur?: string | null) {
  const INCONNU = 'votre enseignant APA';
  let s: { prenom?: string; nom?: string; societe?: string } = {};
  try { s = JSON.parse(localStorage.getItem('settings_praticien') ?? '{}') ?? {}; } catch { /* réglages illisibles : repli */ }
  const prenom = prenomServeur?.trim() || s.prenom?.trim() || '';
  return {
    nom: [prenom, s.nom].filter(Boolean).join(' ') || INCONNU,
    prenom: prenom || INCONNU,
    societe: s.societe || '',
  };
}

/** En-tête des PDF que le bénéficiaire compose sur son appareil : nom, contact et logo de son enseignant (24/12/2026).
 *  Avant, ses documents sortaient au nom d'Horizon, sans coordonnées. Hors connexion : le prénom seul. */
export async function enTeteDocuments(token: string, praticienPrenom: string | null): Promise<PdfPraticienSettings> {
  const l = await patientEnteteDocuments(token);
  const texte = (cle: string) => (typeof l?.[cle] === 'string' ? l[cle] : '');
  if (!l) return { prenom: loadPraticien(praticienPrenom).nom, nom: '', email: '', telephone: '' };
  return {
    prenom: texte('prenom'), nom: texte('nom'), titre: texte('titre'), societe: texte('societe'),
    email: texte('email'), telephone: texte('telephone'), logoPraticien: texte('logo_praticien') || undefined,
  };
}

// ── Couleurs ──────────────────────────────────────────────────────────────────

export const C = {
  dark:    'var(--color-ink)',
  teal:    'var(--color-teal)',
  /** Boutons et textes verts sur fond clair : le vert du logo n'y est pas assez lisible (2,5:1, minimum 4,5:1). */
  action:  'var(--vert-action)',
  bg:      'var(--color-bg)',
  border:  '#E0EEEE',
  muted:   'var(--encre-2)',
  text:    '#1A3A3A',
  white:   'white',
  green:   '#16A34A',
  orange:  '#EA580C',
  gray:    '#94A3B8',
};

// ── Navigation bas de page ────────────────────────────────────────────────────

export type Tab = 'accueil' | 'progres' | 'programme' | 'documents';
