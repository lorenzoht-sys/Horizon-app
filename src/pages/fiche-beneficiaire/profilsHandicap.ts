import type { ProfilHandicap } from '../../types';

// Partagé par le badge (IdentiteBeneficiaire) et le sélecteur (MenusFiche) ; hors de
// communs.tsx, qui n'exporte que des composants (react-refresh/only-export-components).
export const PROFILS_HANDICAP: { id: ProfilHandicap; label: string; emoji: string }[] = [
  { id: 'fauteuil_roulant', label: 'Fauteuil roulant',    emoji: '♿' },
  { id: 'avc_hemiplegie',   label: 'AVC / Hémiplégie',    emoji: '🧠' },
  { id: 'parkinson',        label: 'Parkinson',            emoji: '🫸' },
  { id: 'sep',              label: 'Sclérose en plaques',  emoji: '🎗️' },
];
