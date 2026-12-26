import { describe, it, expect } from 'vitest';
import type { Bilan } from '../types';
import { nombreEnProgres, resultatsBeneficiaire } from './resultatsBeneficiaire';

/** Bilan tel que le bénéficiaire le reçoit : un test non partagé y vaut null (api/patient/me.ts). */
function bilan(over: Partial<Bilan> = {}): Bilan {
  return {
    id: 'b', date: '2026-01-01', type: 'initial', trimestre: 0,
    equilibre: { droite: null, gauche: null }, chairStand30: null, handGrip: { droite: null, gauche: null },
    tug3m: null, souplesse: { methode: 'assis', valeur: null },
    tm6: { distanceMetres: null, dureeReelleSecondes: 360 } as Bilan['tm6'],
    memoire: { scoreImmediat: null, scoreDiffere: null },
    ...over,
  } as Bilan;
}
const stepper = (pas: number, duree = 360) => ({ mode: 'stepper', repetitions: pas, distanceMetres: null, dureeReelleSecondes: duree }) as Bilan['tm6'];

describe('resultatsBeneficiaire', () => {
  it('montre les résultats dès le premier bilan, avec un niveau dit gentiment', () => {
    const [force] = resultatsBeneficiaire([bilan({ chairStand30: 7 })]);
    expect(force).toMatchObject({ test: 'force', niveau: { note: 2, libelle: 'Force à développer' } });
    expect(force.lignes).toMatchObject([{ detail: null, evolution: null, releves: [{ texte: '7 rép.' }] }]);
  });

  it('donne chaque côté, avec sa propre évolution', () => {
    const cartes = resultatsBeneficiaire([
      bilan({ id: 'b2', date: '2026-04-01', equilibre: { droite: 30, gauche: 11 }, handGrip: { droite: null, gauche: 21 } }),
      bilan({ equilibre: { droite: 21, gauche: 12 }, handGrip: { droite: 20, gauche: 18 } }),
    ]);
    expect(cartes[0].lignes).toMatchObject([
      { detail: 'Pied droit', releves: [{ valeur: 21 }, { valeur: 30 }], evolution: { sens: 'mieux', texte: '+9 s' } },
      { detail: 'Pied gauche', evolution: { sens: 'moins', texte: '−1 s' } },
    ]);
    // Main droite mesurée une seule fois : affichée, jamais comparée à la gauche.
    expect(cartes[1].lignes).toMatchObject([{ detail: 'Main droite', evolution: null }, { detail: 'Main gauche', evolution: { texte: '+3 kg' } }]);
    // Un côté en recul : ce test ne compte pas comme un progrès.
    expect(nombreEnProgres(cartes)).toBe(1);
  });

  it('montre le stepper et ses pas gagnés, même absent du bilan initial', () => {
    const cartes = resultatsBeneficiaire([
      bilan({ chairStand30: 9 }),
      bilan({ id: 'b2', date: '2026-04-01', tm6: stepper(210) }),
      bilan({ id: 'b3', date: '2026-07-01', tm6: stepper(240) }),
    ]);
    const endurance = cartes.find(c => c.test === 'endurance')!;
    expect(endurance.lignes).toMatchObject([{ detail: 'Stepper', evolution: { sens: 'mieux', texte: '+30 pas' } }]);
    // Aucune norme pour des pas : pas de niveau, surtout pas celui d'une ancienne marche.
    expect(endurance.niveau).toBeNull();
  });

  it('deux steppers de durées différentes s’affichent sans être comparés', () => {
    const [c] = resultatsBeneficiaire([bilan({ tm6: stepper(90, 120) }), bilan({ id: 'b2', date: '2026-04-01', tm6: stepper(240) })]);
    expect(c.lignes[0].evolution).toBeNull();
    expect(c.lignes[0].releves.map(r => r.precision)).toEqual(['en 2 min', null]);
  });

  it('une douleur qui baisse est un progrès', () => {
    const cartes = resultatsBeneficiaire([bilan({ douleurEva: 6 }), bilan({ id: 'b2', date: '2026-04-01', douleurEva: 4 })]);
    expect(cartes[0].lignes[0].evolution).toEqual({ sens: 'mieux', texte: '−2 points' });
  });
});
