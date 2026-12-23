import { describe, expect, it } from 'vitest';
import { jourFerie } from './joursFeries';

describe('jourFerie', () => {
  it('fêtes fixes', () => {
    expect(jourFerie('2026-12-25')).toBe('Noël');
    expect(jourFerie('2027-01-01')).toBe('Jour de l’An');
    expect(jourFerie('2026-12-24')).toBeNull();
  });

  it.each([
    ['2024-04-01', '2024-05-09', '2024-05-20'],
    ['2026-04-06', '2026-05-14', '2026-05-25'],
    ['2027-03-29', '2027-05-06', '2027-05-17'],
    ['2038-04-26', '2038-06-03', '2038-06-14'],
  ])('fêtes mobiles autour de Pâques : %s', (lundi, ascension, pentecote) => {
    expect(jourFerie(lundi)).toBe('Lundi de Pâques');
    expect(jourFerie(ascension)).toBe('Ascension');
    expect(jourFerie(pentecote)).toBe('Lundi de Pentecôte');
  });

  it('onze jours fériés dans une année', () => {
    const jours = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
    expect(jours.filter(jourFerie)).toHaveLength(11);
  });
});
