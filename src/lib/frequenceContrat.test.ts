import { describe, expect, it } from 'vitest';
import { frequenceContrat } from './frequenceContrat';

describe('frequenceContrat', () => {
  it.each([
    [1, 'semaine', '1 séance par semaine'],
    [3, undefined, '3 séances par semaine'],
    [1, 'deux_semaines', '1 séance toutes les 2 semaines'],
    [1, 'trois_semaines', '1 séance toutes les 3 semaines'],
  ] as const)('%s, %s', (nbSeancesSemaine, periodicite, attendu) => {
    expect(frequenceContrat({ nbSeancesSemaine, periodicite })).toBe(attendu);
  });
});
