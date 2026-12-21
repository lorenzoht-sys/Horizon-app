import { describe, it, expect } from 'vitest';
import type { Bilan } from '../types';
import { calculerProgressions, autresResultatsPartages } from './progressionsBeneficiaire';

/** Bilan tel que le bénéficiaire le reçoit : un test non partagé y vaut null (api/patient/me.ts). */
function bilan(over: Partial<Bilan> = {}): Bilan {
  return {
    id: 'b', date: '2026-01-01', type: 'initial', trimestre: 0,
    equilibre: { droite: null, gauche: null }, chairStand30: null, handGrip: { droite: null, gauche: null },
    tug3m: null, souplesse: { methode: 'assis', valeur: null },
    tm6: { distanceMetres: null } as Bilan['tm6'],
    memoire: { scoreImmediat: null, scoreDiffere: null },
    ...over,
  } as Bilan;
}

describe('calculerProgressions', () => {
  it('une carte par test présent sur les deux bilans, nouveaux tests compris, dans l’ordre du catalogue', () => {
    const b0 = bilan({ chairStand30: 9, tug3m: 12.34, mocaScore: 22, douleurEva: 6, souplesse: { methode: 'assis', valeur: -8 } });
    const b1 = bilan({ id: 'b2', chairStand30: 12, tug3m: 10.5, mocaScore: 25, douleurEva: 3, souplesse: { methode: 'assis', valeur: null } });
    const items = calculerProgressions(b0, b1);
    expect(items.map(i => i.key)).toEqual(['force', 'mobilite', 'moca', 'eva']);
    expect(items.find(i => i.key === 'mobilite')).toMatchObject({ val0: 12.3, val1: 10.5, lowerBetter: true });
    expect(items.find(i => i.key === 'eva')).toMatchObject({ val0: 6, val1: 3, lowerBetter: true, unite: '/10' });
  });

  it('compare le même côté sur les deux bilans, jamais une droite à une gauche', () => {
    const b0 = bilan({ equilibre: { droite: null, gauche: 8 }, handGrip: { droite: 20, gauche: 18 } });
    const b1 = bilan({ id: 'b2', equilibre: { droite: 15, gauche: 11 }, handGrip: { droite: null, gauche: 21 } });
    const items = calculerProgressions(b0, b1);
    expect(items.find(i => i.key === 'equilibre')).toMatchObject({ val0: 8, val1: 11 });
    expect(items.find(i => i.key === 'handGrip')).toMatchObject({ val0: 18, val1: 21 });
  });

  it('Tinetti partiel et ADL sans IADL ne donnent pas de carte trompeuse', () => {
    const tinettiPartiel = { equilibre: { a: 1 }, marche: {} } as unknown as Bilan['tinetti'];
    const b0 = bilan({ tinetti: tinettiPartiel, adl: { bain: true } as Bilan['adl'] });
    const b1 = bilan({ id: 'b2', tinetti: tinettiPartiel, adl: { bain: true } as Bilan['adl'] });
    expect(calculerProgressions(b0, b1)).toEqual([]);
  });
});

describe('autresResultatsPartages', () => {
  it('seulement les tests cochés et remplis, au-delà des cinq historiques', () => {
    const b = bilan({
      mocaScore: 24, douleurEva: 2, souplesse: { methode: 'assis', valeur: -4.5 }, chairStand30: 10,
      visibleBeneficiaire: { moca: true, souplesse: true, force: true, berg: true },
    });
    expect(autresResultatsPartages(b)).toEqual([
      { cle: 'souplesse', label: 'Souplesse (doigts-sol)', valeur: '-4,5 cm' },
      { cle: 'moca', label: 'Attention et mémoire (MoCA)', valeur: '24/30' },
    ]);
  });
});
