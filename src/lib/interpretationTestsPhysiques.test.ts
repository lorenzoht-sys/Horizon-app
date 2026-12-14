// Fige le comportement ACTUEL des badges de l'étape 2 du bilan (lot Q-21).
// Les valeurs attendues sont celles que produit le code au moment de
// l'extraction, pas des valeurs jugées cliniquement correctes.
//
// Divergence connue : ces seuils diffèrent de ceux de DossierPDF.tsx et de
// src/data/norms.ts. L'arbitrage est une décision métier (lot Q-90) ; si ces
// tests doivent changer, c'est dans ce cadre-là, pas en passant.
import { describe, expect, it } from 'vitest';
import {
  b, bInv,
  PALIERS_EQUILIBRE, PALIERS_CHAIR_STAND, PALIERS_HAND_GRIP, PALIERS_TUG,
  PALIERS_SOUPLESSE, PALIERS_APLEY, PALIERS_TINETTI, PALIERS_EVA, PALIERS_BERG,
  PALIERS_MARCHE_10M, PALIERS_ADL,
  type BadgeCouleur, type PaliersBadge,
} from './interpretationTestsPhysiques';

type Cas = [number | null, BadgeCouleur | null, string | null];

function verifier(nom: string, fn: typeof b, paliers: PaliersBadge, cas: Cas[]) {
  describe(nom, () => {
    it.each(cas)('%s -> %s (%s)', (val, couleur, label) => {
      const r = fn(val, paliers);
      if (couleur === null) expect(r).toBeNull();
      else expect(r).toEqual({ couleur, label });
    });
  });
}

describe('b (plus haut = mieux, >=)', () => {
  const p: PaliersBadge = [[10, 'haut', 'vert'], [5, 'moyen', 'orange']];
  it('retourne le premier palier atteint, seuil inclus', () => {
    expect(b(10, p)).toEqual({ couleur: 'vert', label: 'haut' });
    expect(b(9.99, p)).toEqual({ couleur: 'orange', label: 'moyen' });
    expect(b(5, p)).toEqual({ couleur: 'orange', label: 'moyen' });
  });
  it('null sous le dernier palier, pour null et pour NaN', () => {
    expect(b(4.99, p)).toBeNull();
    expect(b(null, p)).toBeNull();
    expect(b(Number.NaN, p)).toBeNull();
  });
  it("l'ordre des paliers compte : le premier qui correspond l'emporte", () => {
    expect(b(10, [[5, 'moyen', 'orange'], [10, 'haut', 'vert']])).toEqual({ couleur: 'orange', label: 'moyen' });
  });
});

describe('bInv (plus bas = mieux, <=)', () => {
  const p: PaliersBadge = [[5, 'bas', 'vert'], [10, 'moyen', 'orange']];
  it('retourne le premier palier atteint, seuil inclus', () => {
    expect(bInv(5, p)).toEqual({ couleur: 'vert', label: 'bas' });
    expect(bInv(5.01, p)).toEqual({ couleur: 'orange', label: 'moyen' });
    expect(bInv(10, p)).toEqual({ couleur: 'orange', label: 'moyen' });
  });
  it('null au-dessus du dernier palier, pour null et pour NaN', () => {
    expect(bInv(10.01, p)).toBeNull();
    expect(bInv(null, p)).toBeNull();
    expect(bInv(Number.NaN, p)).toBeNull();
  });
});

// Dans Step2_Physical, l'équilibre est le meilleur des deux côtés (côté absent
// compté 0) et le badge n'est calculé que si au moins un côté est renseigné.
verifier('Équilibre unipodal (s, b)', b, PALIERS_EQUILIBRE, [
  [30, 'vert', 'Bon équilibre'],
  [20.01, 'vert', 'Bon équilibre'],
  [20, 'vert', 'Bon équilibre'],
  [19.99, 'orange', 'Équilibre réduit'],
  [10, 'orange', 'Équilibre réduit'],
  [9.99, 'rouge', 'Risque de chute'],
  [0, 'rouge', 'Risque de chute'],
  [-0.01, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

// BUG SUSPECT : seuils uniques, indépendants du sexe et de l'âge (les normes
// Chair Stand de Rikli & Jones dépendent des deux).
verifier('Chair Stand 30 s (levers, b)', b, PALIERS_CHAIR_STAND, [
  [15, 'vert', 'Force normale'],
  [16, 'vert', 'Force normale'],
  [14.99, 'orange', 'Force réduite'],
  [14, 'orange', 'Force réduite'],
  [11, 'orange', 'Force réduite'],
  [10.99, 'rouge', 'Force insuffisante'],
  [10, 'rouge', 'Force insuffisante'],
  [0, 'rouge', 'Force insuffisante'],
  [-1, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

// BUG SUSPECT : seuils uniques, indépendants du sexe, alors que le sous-titre
// de la carte cite EWGSOP2 (seuils différents hommes / femmes).
verifier('Hand Grip (kg, b)', b, PALIERS_HAND_GRIP, [
  [25, 'vert', 'Force normale'],
  [25.01, 'vert', 'Force normale'],
  [24.99, 'orange', 'Force réduite'],
  [20, 'orange', 'Force réduite'],
  [19.99, 'rouge', 'Sarcopénie probable'],
  [0, 'rouge', 'Sarcopénie probable'],
  [-0.01, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

verifier('TUG 3 m (s, bInv)', bInv, PALIERS_TUG, [
  // BUG SUSPECT : 0 s (ou toute valeur négative) donne « Mobilité normale ».
  [-1, 'vert', 'Mobilité normale'],
  [0, 'vert', 'Mobilité normale'],
  [9.99, 'vert', 'Mobilité normale'],
  [10, 'vert', 'Mobilité normale'],
  [10.01, 'orange', 'Risque modéré'],
  [14, 'orange', 'Risque modéré'],
  [14.01, 'rouge', 'Risque élevé'],
  [999, 'rouge', 'Risque élevé'],
  // BUG SUSPECT : au-delà de 999 s, plus aucun badge (au lieu de « Risque élevé »).
  [999.01, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

verifier('Souplesse (cm, b)', b, PALIERS_SOUPLESSE, [
  [5, 'vert', 'Bonne souplesse'],
  [0, 'vert', 'Bonne souplesse'],
  [-0.01, 'orange', 'Souplesse réduite'],
  [-10, 'orange', 'Souplesse réduite'],
  [-10.01, 'rouge', 'Très réduite'],
  [-100, 'rouge', 'Très réduite'],
  // BUG SUSPECT : sous -100 cm, plus aucun badge (au lieu de « Très réduite »).
  [-100.01, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

verifier('Apley (score, b)', b, PALIERS_APLEY, [
  [4, 'vert', 'Amplitude normale'],
  [3.5, 'vert', 'Amplitude normale'],
  [3.49, 'orange', 'Légèrement limité'],
  [2.5, 'orange', 'Légèrement limité'],
  [2.49, 'rouge', 'Très limité'],
  [0, 'rouge', 'Très limité'],
  [-0.01, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

// Dans Step2_Physical, le badge n'est calculé que si le Tinetti est complet.
verifier('Tinetti (score /28, b)', b, PALIERS_TINETTI, [
  [28, 'vert', 'Risque faible'],
  [24, 'vert', 'Risque faible'],
  [23, 'orange', 'Risque modéré'],
  [19, 'orange', 'Risque modéré'],
  [18, 'rouge', 'Risque élevé'],
  [0, 'rouge', 'Risque élevé'],
  [-1, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

verifier('Douleur EVA (0-10, bInv)', bInv, PALIERS_EVA, [
  [0, 'vert', 'Douleur faible'],
  [3, 'vert', 'Douleur faible'],
  [3.01, 'orange', 'Douleur modérée'],
  [4, 'orange', 'Douleur modérée'],
  [6, 'orange', 'Douleur modérée'],
  [6.01, 'rouge', 'Douleur forte'],
  [7, 'rouge', 'Douleur forte'],
  [10, 'rouge', 'Douleur forte'],
  [10.01, null, null],
  // BUG SUSPECT : une valeur négative (hors échelle) donne « Douleur faible ».
  [-1, 'vert', 'Douleur faible'],
  [Number.NaN, null, null],
  [null, null, null],
]);

verifier('Berg (score /56, b)', b, PALIERS_BERG, [
  [56, 'vert', 'Risque faible'],
  [49, 'vert', 'Risque faible'],
  [48, 'orange', 'Risque modéré'],
  [45, 'orange', 'Risque modéré'],
  [44, 'rouge', 'Risque élevé'],
  [0, 'rouge', 'Risque élevé'],
  [-1, null, null],
  [Number.NaN, null, null],
  [null, null, null],
]);

// Dans Step2_Physical, la vitesse vaut 10 / temps habituel (s), null si le
// temps est absent ou <= 0.
verifier('Marche 10 m (m/s, b)', b, PALIERS_MARCHE_10M, [
  [10 / 8, 'vert', 'Vitesse normale'],
  [1.0, 'vert', 'Vitesse normale'],
  [10 / 10.01, 'orange', 'Vitesse limite'],
  [0.8, 'orange', 'Vitesse limite'],
  [10 / 12.5, 'orange', 'Vitesse limite'],
  [0.79, 'rouge', 'Risque de chute'],
  [10 / 12.51, 'rouge', 'Risque de chute'],
  [0, 'rouge', 'Risque de chute'],
  [Number.NaN, null, null],
  [null, null, null],
]);

// Dans Step2_Physical, le total = items ADL cochés + items IADL cochés (14 max).
verifier('ADL / IADL (items, b)', b, PALIERS_ADL, [
  [14, 'vert', 'Autonomie préservée'],
  [12, 'vert', 'Autonomie préservée'],
  [11, 'orange', 'Dépendance partielle'],
  [8, 'orange', 'Dépendance partielle'],
  [7, 'rouge', 'Dépendance importante'],
  [0, 'rouge', 'Dépendance importante'],
  [Number.NaN, null, null],
  [null, null, null],
]);
