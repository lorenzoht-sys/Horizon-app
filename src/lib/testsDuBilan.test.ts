import { describe, it, expect } from 'vitest';
import type { Bilan } from '../types';
import { ALL_TESTS } from '../data/profiles';
import { testsAuDepart, testsRenseignes } from './testsDuBilan';

const bilan = (extra: Partial<Bilan> = {}) => ({
  id: 'b', date: '2026-12-22', type: 'trimestriel', trimestre: 1,
  equilibre: { droite: null, gauche: null }, chairStand30: null, handGrip: { droite: null, gauche: null }, tug3m: null,
  souplesse: { methode: 'assis', valeur: null }, tm6: { distanceMetres: null }, memoire: { scoreImmediat: null, scoreDiffere: null },
  ...extra,
}) as unknown as Bilan;

describe('testsRenseignes', () => {
  it('bilan vide : aucun', () => expect(testsRenseignes(bilan())).toEqual([]));
  it('traduit les noms du catalogue de partage', () => {
    expect(testsRenseignes(bilan({ chairStand30: 12, tug3m: 8, mocaScore: 27, tm6: { distanceMetres: 400 } as Bilan['tm6'] })))
      .toEqual(['chairStand', 'tug', 'tm6', 'moca']);
  });
  it('un résultat égal à zéro compte', () => expect(testsRenseignes(bilan({ douleurEva: 0 }))).toEqual(['eva']));
});

describe('testsAuDepart', () => {
  it('jamais choisis : tous', () => {
    expect(testsAuDepart(undefined, bilan(), null)).toEqual(ALL_TESTS);
    expect(testsAuDepart([], bilan(), null)).toEqual(ALL_TESTS);
  });
  it('jamais choisis, mais un bilan précédent : ses tests, et ceux déjà remplis dans celui-ci', () => {
    const avant = bilan({ tug3m: 9, chairStand30: 12 });
    expect(testsAuDepart(undefined, bilan({ mocaScore: 20 }), avant)).toEqual(['chairStand', 'tug', 'moca']);
    expect(testsAuDepart(undefined, bilan(), bilan())).toEqual(ALL_TESTS);
    expect(testsAuDepart(['equilibre'], bilan(), avant), 'le choix du praticien passe avant').toEqual(['equilibre']);
  });
  it('sélection habituelle, dans l’ordre du catalogue', () => {
    expect(testsAuDepart(['tug', 'equilibre'], bilan(), bilan())).toEqual(['equilibre', 'tug']);
  });
  it('mémoire mesurée au bilan précédent : le suivi continue', () => {
    expect(testsAuDepart(['tug'], bilan(), bilan({ memoire: { scoreImmediat: 4, scoreDiffere: null } as Bilan['memoire'] })))
      .toEqual(['tug', 'memoire']);
  });
  it('un test ponctuel déjà rempli reste affiché à la réouverture', () => {
    expect(testsAuDepart(['tug'], bilan({ mocaScore: 20 }), null)).toEqual(['tug', 'moca']);
  });
});
