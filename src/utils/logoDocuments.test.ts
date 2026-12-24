import { describe, it, expect } from 'vitest';
import { vautFondBlanc } from './logoDocuments';

const pixels = (...points: [number, number, number, number][]) => new Uint8ClampedArray(points.flat());
const VIDE: [number, number, number, number] = [0, 0, 0, 0];

describe('vautFondBlanc : un logo doit se voir sur le bandeau vert foncé des PDF', () => {
  it('logo foncé à fond transparent : fond blanc (le cas de Pierre)', () => {
    expect(vautFondBlanc(pixels(VIDE, [13, 43, 43, 255], [20, 60, 60, 255]))).toBe(true);
  });
  it('logo blanc ou déjà posé sur du blanc : le bandeau suffit', () => {
    expect(vautFondBlanc(pixels(VIDE, [255, 255, 255, 255]))).toBe(false);
    expect(vautFondBlanc(pixels([255, 255, 255, 255], [255, 255, 255, 255], [13, 43, 43, 255]))).toBe(false);
  });
  it('couleur moyenne lisible sur le foncé : pas de fond', () => {
    expect(vautFondBlanc(pixels(VIDE, [43, 191, 191, 255]))).toBe(false);
  });
});
