import { describe, it, expect } from 'vitest';
import { dosageEnClair, dureeEnClair, rebours } from './dosage';

describe('dosageEnClair', () => {
  it('se lit comme une consigne', () => {
    expect(dosageEnClair({ series: 3, repetitions: 10 })).toBe('3 séries de 10 répétitions');
    expect(dosageEnClair({ series: 1, dureeSecondes: 30 })).toBe('1 série de 30 secondes');
    expect(dosageEnClair({ dureeSecondes: 600 })).toBe('10 minutes');
    expect(dosageEnClair({ series: 2 })).toBe('2 séries');
    expect(dosageEnClair({ series: 0, repetitions: null })).toBe('');
  });
  it('durées et compte à rebours', () => {
    expect([1, 45, 60, 90, 125].map(dureeEnClair)).toEqual(['1 seconde', '45 secondes', '1 minute', '1 min 30', '2 min 05']);
    expect([90, 8.2, 0, -1].map(rebours)).toEqual(['1:30', '0:09', '0:00', '0:00']);
  });
});
