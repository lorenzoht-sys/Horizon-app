import { describe, it, expect } from 'vitest';
import { bilanEntame, brouillonDejaEnregistre, plusRecent } from './brouillonBilan';

const VIDE = {
  date: '2026-12-24', trimestre: 0, type: 'initial' as const,
  equilibre: { droite: null, gauche: null }, chairStand30: null, handGrip: { droite: null, gauche: null }, tug3m: null,
  souplesse: { methode: 'assis' as const, valeur: null }, memoire: { scoreImmediat: null, scoreDiffere: null },
  tm6: { distanceMetres: null, dureeMode: 'fixe', dureeCibleSecondes: 360, nbPauses: 0, notesPauses: '' } as never,
  douleurEva: null, notesProfessionnelles: '', objectifsSuivants: '', pointsVigilance: '', messageClient: '', interpretationIA: null,
};

describe('bilanEntame', () => {
  it('un formulaire seulement ouvert n’est pas un bilan commencé', () => {
    expect(bilanEntame(VIDE)).toBe(false);
    expect(bilanEntame({ ...VIDE, bilanInitialData: { formulaireFlat: { data: {}, reponsesClés: { aBlessure: null } } } as never })).toBe(false);
  });
  it('un test, une note ou une réponse suffisent, y compris une valeur nulle au sens de zéro', () => {
    expect(bilanEntame({ ...VIDE, tug3m: 9.4 })).toBe(true);
    expect(bilanEntame({ ...VIDE, douleurEva: 0 })).toBe(true);
    expect(bilanEntame({ ...VIDE, pointsVigilance: 'vertiges' })).toBe(true);
    expect(bilanEntame({ ...VIDE, bilanInitialData: { formulaireFlat: { data: {}, reponsesClés: { aBlessure: 'non' } } } as never })).toBe(true);
  });
});

describe('brouillonDejaEnregistre', () => {
  const bilans = [{ date: '2026-09-22', trimestre: 0 }, { date: '2026-12-22T00:00:00', trimestre: 1 }];
  it('reconnaît la copie d’un bilan enregistré, pas un nouveau bilan du même jour', () => {
    expect(brouillonDejaEnregistre({ date: '2026-12-22', trimestre: 1 }, bilans)).toBe(true);
    expect(brouillonDejaEnregistre({ date: '2026-12-22', trimestre: 2 }, bilans)).toBe(false);
    expect(brouillonDejaEnregistre({ date: '2026-12-24', trimestre: 2 }, bilans)).toBe(false);
  });
});

describe('plusRecent', () => {
  it('compare des instants, pas des textes : la base écrit +00:00, l’appareil écrit Z', () => {
    const ici = { dateDerniereModif: '2026-12-24T09:00:00.000Z' }, enLigne = { dateDerniereModif: '2026-12-24T10:00:00+00:00' };
    expect(plusRecent(ici, enLigne)).toBe(enLigne);
    expect(plusRecent({ dateDerniereModif: '2026-12-24T11:00:00.000Z' }, enLigne)).not.toBe(enLigne);
    expect(plusRecent(null, enLigne)).toBe(enLigne);
    expect(plusRecent(ici, null)).toBe(ici);
  });
});
