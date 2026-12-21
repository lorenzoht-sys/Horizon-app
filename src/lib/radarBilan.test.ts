import { describe, it, expect } from 'vitest';
import type { Bilan } from '../types';
import { axeEvalue, planRadar } from './radarBilan';

/** Bilan sans aucun résultat, comme à l'ouverture du formulaire (BilanStepper, emptyBilan). */
function bilan(extra: Partial<Bilan> = {}): Bilan {
  return {
    id: 'b', date: '2026-12-01', type: 'trimestriel', trimestre: 1,
    equilibre: { droite: null, gauche: null },
    chairStand30: null,
    handGrip: { droite: null, gauche: null },
    tug3m: null,
    souplesse: { methode: 'assis', valeur: null },
    tm6: {
      distanceMetres: null, fcAvant: null, fcApres: null, fc2min: null,
      spo2Avant: null, spo2Apres: null, spo22min: null, borgRPE: null,
      dureeMode: 'fixe', dureeCibleSecondes: 360, dureeReelleSecondes: null,
      nbPauses: 0, dureePausesSecondes: 0, notesPauses: '',
    },
    memoire: { scoreImmediat: null, scoreDiffere: null },
    douleurEva: null,
    notesProfessionnelles: '', objectifsSuivants: '', pointsVigilance: '', messageClient: '',
    ...extra,
  } as Bilan;
}

// Le cas de Pierre : seulement équilibre, force des membres inférieurs, endurance et mobilité.
const quatreTests = bilan({
  equilibre: { droite: 12, gauche: null },
  chairStand30: 11,
  tug3m: 9.4,
  tm6: { ...bilan().tm6, distanceMetres: 420 },
});

describe('axeEvalue', () => {
  it("un test sans résultat n'est pas évalué, un résultat de 0 l'est", () => {
    expect(axeEvalue('chairStand', bilan())).toBe(false);
    expect(axeEvalue('chairStand', bilan({ chairStand30: 0 }))).toBe(true);
    expect(axeEvalue('adl', bilan())).toBe(false);
    expect(axeEvalue('souplesse', bilan({ souplesse: { methode: 'assis', valeur: -5 } }))).toBe(true);
  });
});

describe('planRadar', () => {
  it('seules les quatre dimensions évaluées apparaissent, aucune à 0 par défaut', () => {
    const plan = planRadar(quatreTests, null);
    expect(plan).toEqual({ mode: 'radar', axes: ['equilibre', 'chairStand', 'tug', 'tm6'], superposerInitial: false, absentsInitial: [] });
  });

  it("superpose le bilan initial seulement s'il est évalué sur tous les axes", () => {
    expect(planRadar(quatreTests, quatreTests)).toMatchObject({ superposerInitial: true });
    const initialSansTm6 = bilan({ equilibre: { droite: 8, gauche: 9 }, chairStand30: 8, tug3m: 12 });
    expect(planRadar(quatreTests, initialSansTm6)).toMatchObject({ superposerInitial: false, absentsInitial: ['tm6'] });
  });

  it('moins de 3 dimensions : barres au lieu du radar ; aucune : rien', () => {
    expect(planRadar(bilan({ chairStand30: 11, tug3m: 9 }), null)).toMatchObject({ mode: 'barres', axes: ['chairStand', 'tug'] });
    expect(planRadar(bilan(), null)).toEqual({ mode: 'vide' });
  });
});
