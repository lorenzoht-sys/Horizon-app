import { describe, it, expect } from 'vitest';
import { libelleBilan } from './libelleBilan';

describe('libelleBilan', () => {
  it('distingue le premier bilan des suivants', () => {
    expect(libelleBilan({ type: 'initial', trimestre: 0 })).toBe('Bilan initial');
    expect(libelleBilan({ type: 'trimestriel', trimestre: 2 })).toBe('Bilan de suivi n° 2');
  });
  it('ne montre pas un numéro absent', () => {
    expect(libelleBilan({ type: 'trimestriel', trimestre: 0 })).toBe('Bilan de suivi');
  });
  it('ne parle jamais de trimestre', () => {
    expect(libelleBilan({ type: 'trimestriel', trimestre: 1 })).not.toMatch(/trimestr|T1/i);
  });
});
