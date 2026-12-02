// Palette et formats du portail structure (refonte du 02/12/2026), sur la charte d'Horizon
// (src/styles/tokens.css, proposition du 25/11/2026) : vert d'action #147A64 pour ce qui se clique
// et se lit en vert (5,3:1), encre #1A2332 / #5A6B7A, états rouge #B42318, ambre #8A5300, bleu
// #1A5F9E sur leurs fonds clairs, Plus Jakarta Sans, rayons 8 / 12 / 20, grille de 4 px.

import type { CSSProperties } from 'react';
import type { Niveau } from '../../lib/profilPortail';
import type { TonStatut } from '../../lib/portailStructure';

export const T = {
  fond: 'var(--color-bg)',
  surface: '#FFFFFF',
  surfaceDouce: 'var(--surface-douce)',
  trait: 'var(--trait)',
  encre: 'var(--encre)',
  encre2: 'var(--encre-2)',
  marque: 'var(--vert-horizon)',
  action: 'var(--vert-action)',
  actionFond: '#E6F5F1',
  ombre: 'var(--shadow-sm)',
  police: 'var(--font-sans)',
} as const;

export const COULEURS_NIVEAU: Record<Niveau, { texte: string; fond: string; point: string }> = {
  norme: { texte: '#147A64', fond: '#E6F5F1', point: '#1CA48C' },
  surveiller: { texte: '#8A5300', fond: '#FEF5E7', point: '#E8951A' },
  difficulte: { texte: '#B42318', fond: '#FEF0EF', point: '#E24B4A' },
};

export const COULEURS_TON: Record<TonStatut, { texte: string; fond: string }> = {
  vigilance: { texte: '#8A5300', fond: '#FEF5E7' },
  positif: { texte: '#147A64', fond: '#E6F5F1' },
  neutre: { texte: '#1A5F9E', fond: '#EAF2FA' },
};

const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function moisLong(mois: string): string {
  const [a, m] = mois.split('-').map(Number);
  const nom = MOIS_LONGS[m - 1] ?? '';
  return `${nom.charAt(0).toUpperCase()}${nom.slice(1)} ${a}`;
}

export function dateLongue(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function dateCourte(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function dureeTexte(minutes: number | null | undefined): string {
  if (!minutes) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

export function initiales(prenom: string, nom: string): string {
  return `${prenom.trim().charAt(0)}${nom.trim().charAt(0)}`.toUpperCase();
}

export const styleBoutonLien: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', padding: 0,
  color: T.action, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
};
