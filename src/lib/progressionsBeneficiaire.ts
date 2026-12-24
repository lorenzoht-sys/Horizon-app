// Cartes « Mes progrès » de l'espace bénéficiaire : une par test partagé sur le bilan initial ET
// sur le dernier (21/12/2026 : tous les tests du catalogue, plus seulement cinq).
//
// Les valeurs arrivent déjà filtrées par le serveur (api/patient/me.ts) : un test non partagé y vaut
// null, il ne produit donc aucune carte. Rien ici ne décide de ce qui est partagé.
import type { Bilan } from '../types';
import { distanceTm6 } from './tm6';
import { BERG_ITEMS, computeBergScore } from '../data/berg';
import { computeTinettiScores } from '../data/tinetti';
import { CLES_PARTAGE, type ClePartage } from './colonnesPartage';

export type ProgItem = {
  key: ClePartage;
  label: string;
  emoji: string;
  val0: number;
  val1: number;
  unite: string;
  lowerBetter: boolean;
  /** Ce que ce test veut dire pour la vie de tous les jours (24/12/2026, textes à relire par Pierre). */
  aQuoiCaSert?: string;
};

type Mesure = { label: string; emoji: string; unite: string; lowerBetter: boolean; valeur: (b: Bilan) => number | null };

// Pas de texte pour la mémoire : un raccourci y serait vite inquiétant.
const A_QUOI_CA_SERT: Partial<Record<ClePartage, string>> = {
  equilibre: 'Un bon équilibre aide à éviter les chutes.',
  force: 'Des jambes fortes aident à se lever d’une chaise et à monter les escaliers.',
  handGrip: 'Des mains fortes aident à porter, à ouvrir et à se tenir.',
  mobilite: 'Se lever, marcher et se rasseoir : plus le temps est court, mieux c’est.',
  endurance: 'La distance parcourue en marchant : plus elle est longue, plus vous tenez l’effort.',
  souplesse: 'Être souple aide à se pencher et à mettre ses chaussures.',
  marche10m: 'Plus le temps est court, plus vous marchez facilement.',
  berg: 'Des gestes du quotidien qui font travailler l’équilibre.',
  tinetti: 'Votre équilibre et votre façon de marcher.',
  apley: 'Des épaules souples aident à s’habiller et à attraper en hauteur.',
  adl: 'Ce que vous faites sans aide au quotidien.',
  eva: 'Votre douleur, notée sur 10 : plus la note est basse, mieux c’est.',
};

function arrondi(v: number | null | undefined, decimales = 1): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const f = 10 ** decimales;
  return Math.round(v * f) / f;
}

function premiereMesure(...valeurs: (number | null | undefined)[]): number | null {
  for (const v of valeurs) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}

// Libellés en langage du bénéficiaire, dans l'ordre du catalogue. Les cinq premiers reprennent
// ceux qu'il voyait déjà.
const MESURES: Record<ClePartage, Mesure> = {
  // Équilibre et force des mains : le même côté sur les deux bilans (voir valeursComparees).
  equilibre: { label: 'Équilibre sur un pied', emoji: '🦵', unite: 's', lowerBetter: false, valeur: b => arrondi(premiereMesure(b.equilibre?.droite, b.equilibre?.gauche)) },
  force: { label: 'Force pour se lever', emoji: '💪', unite: ' rép.', lowerBetter: false, valeur: b => arrondi(b.chairStand30, 0) },
  handGrip: { label: 'Force des mains', emoji: '✊', unite: ' kg', lowerBetter: false, valeur: b => arrondi(premiereMesure(b.handGrip?.droite, b.handGrip?.gauche)) },
  mobilite: { label: 'Vitesse de marche', emoji: '🚶', unite: 's', lowerBetter: true, valeur: b => arrondi(b.tug3m) },
  endurance: { label: 'Endurance à la marche', emoji: '🏃', unite: ' m', lowerBetter: false, valeur: b => arrondi(distanceTm6(b.tm6), 0) },
  souplesse: { label: 'Souplesse (doigts-sol)', emoji: '🤸', unite: ' cm', lowerBetter: false, valeur: b => arrondi(b.souplesse?.valeur) },
  marche10m: { label: 'Marche sur 10 mètres', emoji: '👟', unite: 's', lowerBetter: true, valeur: b => arrondi(b.marche10m?.habituel) },
  // Seulement les 14 items saisis, comme le Tinetti : sinon un Berg partiel passerait pour une baisse.
  berg: {
    label: 'Équilibre (échelle de Berg)', emoji: '⚖️', unite: '/56', lowerBetter: false,
    valeur: b => (Array.isArray(b.berg?.items) && b.berg.items.length === BERG_ITEMS.length && b.berg.items.every(v => v !== null)) ? computeBergScore(b.berg) : null,
  },
  tinetti: {
    label: 'Équilibre et marche (Tinetti)', emoji: '⚖️', unite: '/28', lowerBetter: false,
    // Seulement un score complet : un score partiel ferait croire à une baisse.
    valeur: b => { const t = computeTinettiScores(b.tinetti); return t?.complet ? t.scoreTotal : null; },
  },
  apley: { label: 'Souplesse des épaules', emoji: '🙆', unite: '/4', lowerBetter: false, valeur: b => arrondi(b.apley?.score) },
  adl: {
    label: 'Autonomie au quotidien', emoji: '🏠', unite: '/14', lowerBetter: false,
    // ADL et IADL tous deux saisis : sinon le total sur 14 ne veut rien dire.
    valeur: b => (b.adl && b.iadl)
      ? Object.values(b.adl).filter(Boolean).length + Object.values(b.iadl).filter(Boolean).length
      : null,
  },
  memoire: { label: 'Mémoire', emoji: '🧠', unite: '/10', lowerBetter: false, valeur: b => arrondi(b.memoire?.dubois?.scoreMIS) },
  moca: { label: 'Attention et mémoire (MoCA)', emoji: '🧠', unite: '/30', lowerBetter: false, valeur: b => arrondi(b.mocaScore, 0) },
  eva: { label: 'Douleur', emoji: '🌡️', unite: '/10', lowerBetter: true, valeur: b => arrondi(b.douleurEva, 0) },
};

/** Côté mesuré sur les DEUX bilans (droite d'abord), pour ne jamais comparer une droite à une gauche. */
function memeCote(c0: { droite: number | null; gauche: number | null } | undefined, c1: { droite: number | null; gauche: number | null } | undefined): [number | null, number | null] {
  if (c0?.droite != null && c1?.droite != null) return [arrondi(c0.droite), arrondi(c1.droite)];
  if (c0?.gauche != null && c1?.gauche != null) return [arrondi(c0.gauche), arrondi(c1.gauche)];
  return [null, null];
}

function valeursComparees(key: ClePartage, b0: Bilan, b1: Bilan): [number | null, number | null] {
  if (key === 'equilibre') return memeCote(b0.equilibre, b1.equilibre);
  if (key === 'handGrip') return memeCote(b0.handGrip, b1.handGrip);
  return [MESURES[key].valeur(b0), MESURES[key].valeur(b1)];
}

/** Une carte par test qui a une valeur sur les deux bilans (donc partagé sur les deux). */
export function calculerProgressions(bilanInitial: Bilan, dernierBilan: Bilan): ProgItem[] {
  const items: ProgItem[] = [];
  for (const key of CLES_PARTAGE) {
    const m = MESURES[key];
    const [val0, val1] = valeursComparees(key, bilanInitial, dernierBilan);
    if (val0 == null || val1 == null) continue;
    items.push({ key, aQuoiCaSert: A_QUOI_CA_SERT[key], label: m.label, emoji: m.emoji, val0, val1, unite: m.unite, lowerBetter: m.lowerBetter });
  }
  return items;
}

/**
 * Résultats des tests ajoutés au partage le 21/12/2026 (au-delà des cinq historiques), cochés sur
 * ce bilan et remplis, en langage du bénéficiaire : pour la fiche bilan qu'on lui remet. Le PDF
 * étant produit côté praticien avec le bilan complet, la case de partage est relue ici.
 */
export function autresResultatsPartages(bilan: Bilan): { cle: ClePartage; label: string; valeur: string }[] {
  const visible = bilan.visibleBeneficiaire ?? {};
  const sortie: { cle: ClePartage; label: string; valeur: string }[] = [];
  for (const cle of CLES_PARTAGE.slice(5)) {
    if (visible[cle] !== true) continue;
    const m = MESURES[cle];
    const v = m.valeur(bilan);
    if (v == null) continue;
    sortie.push({ cle, label: m.label, valeur: `${String(v).replace('.', ',')}${m.unite}` });
  }
  return sortie;
}
