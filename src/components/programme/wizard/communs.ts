import type { CSSProperties } from 'react';
import type { JourProgramme } from '../../../types';

// Styles et libellés partagés par les étapes du wizard de programme et par
// ProgrammeIA.tsx, sortis de ProgrammeWizard.tsx en décembre 2026 (lots
// Q-11/Q-71) sans changement.

export const JOUR_COURT: Record<JourProgramme, string> = {
  lundi: 'Lun', mardi: 'Mar', mercredi: 'Mer', jeudi: 'Jeu',
  vendredi: 'Ven', samedi: 'Sam', dimanche: 'Dim',
};

export const inputStyle: CSSProperties = {
  width: '100%',
  border: '1px solid #E0EEEE',
  borderRadius: 8,
  padding: '9px 12px',
  fontSize: 14,
  outline: 'none',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
  background: 'white',
};

export const labelStyle: CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 700,
  color: '#0D2B2B',
  marginBottom: 6,
};

export const btnPrimary: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  background: 'var(--color-teal)',
  color: 'white',
  border: 'none',
  borderRadius: 10,
  padding: '9px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

export const btnSecondary: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  background: 'white',
  color: '#0D2B2B',
  border: '1px solid #E0EEEE',
  borderRadius: 10,
  padding: '8px 14px',
  fontSize: 13,
  fontWeight: 500,
  cursor: 'pointer',
};

export const btnDeleteSmall: CSSProperties = {
  background: '#FEE2E2',
  color: '#DC2626',
  border: 'none',
  borderRadius: 8,
  padding: '6px 8px',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
};

export const qtyLabelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  fontSize: 12,
};

export const qtySpanStyle: CSSProperties = {
  color: '#6B7280',
  fontSize: 11,
};

export const qtyInputStyle: CSSProperties = {
  width: 70,
  border: '1px solid #E0EEEE',
  borderRadius: 8,
  padding: '6px 8px',
  fontSize: 14,
  outline: 'none',
  fontFamily: 'inherit',
  textAlign: 'center',
};

export const NIVEAU_STYLE: Record<'1' | '2' | '3', { bg: string; color: string; label: string; emoji: string }> = {
  '1': { bg: '#E1F5EE', color: '#0F6E56', label: 'Facile',  emoji: '🟢' },
  '2': { bg: '#FAEEDA', color: '#BA7517', label: 'Modéré', emoji: '🟡' },
  '3': { bg: '#FCEBEB', color: '#A32D2D', label: 'Intense', emoji: '🔴' },
};
