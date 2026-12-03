// Constantes visuelles de l'écran « Facturation » (2026-12-03), à part des composants pour le rechargement
// à chaud de Vite. Tons : ceux des pastilles de la charte (src/components/ui/Carte.tsx), plus le bleu d'info.

export type Ton = 'vert' | 'orange' | 'rouge' | 'bleu' | 'neutre';

export const TONS: Record<Ton, { fond: string; texte: string }> = {
  vert: { fond: '#E6F5F1', texte: '#147A64' },
  orange: { fond: '#FEF5E7', texte: '#8A5300' },
  rouge: { fond: '#FEF0EF', texte: '#B42318' },
  bleu: { fond: '#EAF2FA', texte: '#1A5F9E' },
  neutre: { fond: '#F2F6F8', texte: '#3D4C5A' },
};

export const BOUTON_PRINCIPAL = 'inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#147A64] text-white text-sm font-bold shadow-[0_6px_16px_-6px_rgba(20,122,100,0.55)] hover:bg-[#0F6E56] disabled:opacity-50 disabled:shadow-none transition-colors';
export const BOUTON_SECONDAIRE = 'inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-[#E2EEEE] bg-white text-sm font-bold text-[#1A2332] shadow-sm hover:border-[#BFE8DD] hover:bg-[#F5F9FB] disabled:opacity-50 transition-colors';
