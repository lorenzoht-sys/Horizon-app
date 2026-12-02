// Lecture d'un bilan pour le portail structure : un niveau par repère, jamais de résultat brut.
//
// Partagé par la route (api/structure/data.ts, qui CALCULE ces niveaux côté serveur et n'envoie
// qu'eux) et par la page (src/pages/PortailStructure.tsx, qui les affiche). D'où les imports en
// `.js` : la route est compilée en NodeNext (api/tsconfig.json).
//
// Avant le 02/12/2026, le portail recevait cinq mesures brutes et en tirait un « score de forme »
// sur 100 avec des plafonds arbitraires (600 m, 35 kg…) : tout le monde tournait autour de 50/100,
// lu « à moitié en forme » par une structure, même dans la norme. Les niveaux viennent désormais
// des mêmes repères que le profil fonctionnel de la fiche (src/data/norms.ts, NORMES_SCORING) :
// note de 1 à 5, lue « dans la norme » (4-5), « à surveiller » (3) ou « en difficulté » (1-2).

import { calculerNote, NORMES_SCORING } from '../data/norms.js';

export type CleRepere = 'equilibre' | 'jambes' | 'prehension' | 'endurance' | 'mobilite' | 'souplesse';
export type NoteRepere = 1 | 2 | 3 | 4 | 5;
/** Note de 1 à 5 par repère mesuré ; un repère absent n'a pas été mesuré à ce bilan. */
export type ProfilPortail = Partial<Record<CleRepere, NoteRepere>>;

/** Libellés en langage courant, dans l'ordre d'affichage. */
export const REPERES: readonly { cle: CleRepere; libelle: string }[] = [
  { cle: 'equilibre', libelle: 'Équilibre' },
  { cle: 'jambes', libelle: 'Force des jambes' },
  { cle: 'prehension', libelle: 'Force des mains' },
  { cle: 'endurance', libelle: 'Endurance à la marche' },
  { cle: 'mobilite', libelle: 'Aisance pour se lever et marcher' },
  { cle: 'souplesse', libelle: 'Souplesse' },
];

export type Niveau = 'norme' | 'surveiller' | 'difficulte';

export const LIBELLE_NIVEAU: Record<Niveau, string> = {
  norme: 'Dans la norme',
  surveiller: 'À surveiller',
  difficulte: 'En difficulté',
};

export function niveauDeNote(note: NoteRepere): Niveau {
  if (note >= 4) return 'norme';
  if (note === 3) return 'surveiller';
  return 'difficulte';
}

/** Colonnes de `bilans` lues par la route pour calculer le profil ; elles ne sortent jamais telles quelles. */
export const COLONNES_BILAN_PROFIL =
  'id, date, equilibre_droite, equilibre_gauche, chair_stand_30, hand_grip_droite, hand_grip_gauche, tug_3m, tm6_distance_metres, tm6_mode, souplesse_valeur';

export interface BilanBrut {
  id: string;
  date: string;
  equilibre_droite?: number | string | null;
  equilibre_gauche?: number | string | null;
  chair_stand_30?: number | string | null;
  hand_grip_droite?: number | string | null;
  hand_grip_gauche?: number | string | null;
  tug_3m?: number | string | null;
  tm6_distance_metres?: number | string | null;
  tm6_mode?: string | null;
  souplesse_valeur?: number | string | null;
}

/** Ce que la route envoie pour un bilan : la date et les niveaux. */
export interface BilanPortail { id: string; date: string; profil: ProfilPortail }

function nombre(v: number | string | null | undefined): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function noter(valeur: number | null, cleNorme: string): NoteRepere | undefined {
  const norme = NORMES_SCORING[cleNorme];
  return valeur != null && norme ? calculerNote(valeur, norme) : undefined;
}

/**
 * Profil d'un bilan. Côté droit d'abord pour l'équilibre et la préhension, comme le profil
 * fonctionnel de la fiche ; le gauche quand seul lui a été mesuré. Test de marche : seulement une
 * distance en mètres (un test en pas, stepper ou marche sur place, n'a pas de norme commune).
 */
export function profilDuBilan(b: BilanBrut): ProfilPortail {
  const profil: ProfilPortail = {};
  const poser = (cle: CleRepere, note: NoteRepere | undefined) => { if (note != null) profil[cle] = note; };
  poser('equilibre', noter(nombre(b.equilibre_droite) ?? nombre(b.equilibre_gauche), 'equilibreUnipodal'));
  poser('jambes', noter(nombre(b.chair_stand_30), 'chairStand30'));
  poser('prehension', noter(nombre(b.hand_grip_droite) ?? nombre(b.hand_grip_gauche), 'handGrip'));
  const enPas = b.tm6_mode === 'stepper' || b.tm6_mode === 'marche_sur_place';
  const distance = nombre(b.tm6_distance_metres);
  poser('endurance', !enPas && distance != null && distance > 0 ? noter(distance, 'tm6Distance') : undefined);
  poser('mobilite', noter(nombre(b.tug_3m), 'tug3m'));
  poser('souplesse', noter(nombre(b.souplesse_valeur), 'souplesse'));
  return profil;
}

export function bilanPourPortail(b: BilanBrut): BilanPortail {
  return { id: b.id, date: b.date, profil: profilDuBilan(b) };
}

/** Repères les plus faibles (note la plus basse), seulement s'ils ne sont pas dans la norme. */
export function pointsFaibles(profil: ProfilPortail): CleRepere[] {
  const notes = REPERES.map(r => profil[r.cle]).filter((n): n is NoteRepere => n != null);
  if (notes.length === 0) return [];
  const min = Math.min(...notes);
  if (min >= 4) return [];
  return REPERES.filter(r => profil[r.cle] === min).map(r => r.cle);
}

export type Evolution = 'mieux' | 'stable' | 'moins_bien';

/** Évolution de chaque repère mesuré aux deux bilans (note de 1 à 5 plus haute, égale ou plus basse). */
export function evolutionParRepere(initial: ProfilPortail, dernier: ProfilPortail): Partial<Record<CleRepere, Evolution>> {
  const evo: Partial<Record<CleRepere, Evolution>> = {};
  for (const { cle } of REPERES) {
    const a = initial[cle], b = dernier[cle];
    if (a == null || b == null) continue;
    evo[cle] = b > a ? 'mieux' : b < a ? 'moins_bien' : 'stable';
  }
  return evo;
}

/** Tendance d'ensemble : plus de repères en mieux qu'en moins bien, ou l'inverse ; null sans repère commun. */
export function tendanceGenerale(initial: ProfilPortail, dernier: ProfilPortail): 'progression' | 'stable' | 'vigilance' | null {
  const evo = Object.values(evolutionParRepere(initial, dernier));
  if (evo.length === 0) return null;
  const mieux = evo.filter(e => e === 'mieux').length;
  const moins = evo.filter(e => e === 'moins_bien').length;
  return mieux > moins ? 'progression' : moins > mieux ? 'vigilance' : 'stable';
}
