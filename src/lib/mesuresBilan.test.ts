import { describe, it, expect } from 'vitest';
import type { Bilan } from '../types';
import { emptyTinettiData } from '../data/tinetti';
import { CLES_PARTAGE, type ClePartage } from './colonnesPartage';
import { ecartPrecedent, bilansDuRapport } from './evolutionBilans';
import { cellulesFiche } from './ficheBilan';
import { MESURES, memesConditions, mesuresPresentes, precisionMesure, texteEcart, texteMesure } from './mesuresBilan';
import { notesDuBilan } from './notesBilan';
import { testsRealises } from './partageBeneficiaire';
import { resultatsBeneficiaire } from './resultatsBeneficiaire';

function bilan(over: Partial<Bilan> = {}): Bilan {
  return {
    id: 'b', date: '2026-09-22', type: 'initial', trimestre: 0,
    equilibre: { droite: null, gauche: null }, chairStand30: null, handGrip: { droite: null, gauche: null },
    tug3m: null, souplesse: { methode: 'assis', valeur: null },
    tm6: { distanceMetres: null, dureeReelleSecondes: 360 } as Bilan['tm6'],
    memoire: { scoreImmediat: null, scoreDiffere: null },
    ...over,
  } as Bilan;
}
const mesure = (cle: string) => MESURES.find(m => m.cle === cle)!;
const tm6 = (t: Partial<Bilan['tm6']>) => ({ ...bilan().tm6, ...t });
const apley = (a: Partial<NonNullable<Bilan['apley']>>) => ({ haut_d: null, haut_g: null, bas_d: null, bas_g: null, score: null, notes: '', ...a });
const cocheTout = Object.fromEntries(CLES_PARTAGE.map(c => [c, true]));

// Chaque façon de remplir chaque test. Un test ajouté au catalogue sans mesure fait échouer la suite.
const REMPLIS: Record<ClePartage, Partial<Bilan>[]> = {
  equilibre: [{ equilibre: { droite: 21, gauche: null } }, { equilibre: { droite: null, gauche: 12 } }],
  force: [{ chairStand30: 9 }],
  handGrip: [{ handGrip: { droite: 18, gauche: null } }, { handGrip: { droite: null, gauche: 15.5 } }],
  mobilite: [{ tug3m: 11.2 }],
  endurance: [
    { tm6: tm6({ distanceMetres: 320 }) },
    { tm6: tm6({ mode: 'stepper', nbPas: 210, repetitions: 210 }) },
    { tm6: tm6({ mode: 'marche_sur_place', repetitions: 180 }) },
    // Ancien stepper, enregistré sans mode ; marche comptée en pas ; tours.
    { tm6: tm6({ repetitions: 650 }) },
    { tm6: tm6({ mode: 'standard', nbPas: 500 }) },
    { tm6: tm6({ mode: 'standard', nbTours: 12 }) },
  ],
  souplesse: [{ souplesse: { methode: 'assis', valeur: 0 } }],
  marche10m: [{ marche10m: { habituel: 9.4, max: null } }, { marche10m: { habituel: null, max: 7.1 } }],
  berg: [{ berg: { items: Array(14).fill(3) as never } }, { berg: { items: [3, ...Array(13).fill(null)] as never } }],
  tinetti: [{ tinetti: { ...emptyTinettiData(), equilibre: { ...emptyTinettiData().equilibre, assis: 1 } } }],
  apley: [{ apley: apley({ cmDroiteDessus: -8 }) }, { apley: apley({ cmGaucheDessus: 0 }) }, { apley: apley({ haut_d: 'neck', score: 3 }) }],
  adl: [{ adl: { bain: true } as Bilan['adl'] }, { iadl: { telephone: true } as Bilan['iadl'] }],
  memoire: [{ memoire: { scoreImmediat: 4, scoreDiffere: null } }, { memoire: { scoreImmediat: null, scoreDiffere: 3 } }, { memoire: { scoreImmediat: null, scoreDiffere: null, dubois: { scoreMIS: 8 } as never } }],
  moca: [{ mocaScore: 24 }],
  eva: [{ douleurEva: 0 }],
};

describe('aucun test réalisé et partagé ne se perd (retour de Pierre du 24/12/2026)', () => {
  for (const cle of CLES_PARTAGE) {
    it.each(REMPLIS[cle].map((r, i) => [i, r] as const))(`${cle}, façon %i : dans « Progrès » et dans les deux fiches PDF`, (_, rempli) => {
      const b = bilan({ ...rempli, visibleBeneficiaire: cocheTout });
      expect(testsRealises(b)).toEqual([cle]);
      expect(resultatsBeneficiaire([b]).map(c => c.test)).toEqual([cle]);
      for (const pour of ['praticien', 'beneficiaire'] as const) {
        const [cellule, ...reste] = cellulesFiche(b, pour);
        expect(reste).toEqual([]);
        expect(cellule.valeur ?? cellule.lignes[0]).toMatch(/\d|à terminer/);
      }
      const incomplet = resultatsBeneficiaire([b])[0].lignes.length === 0;
      expect(incomplet).toBe(cle === 'tinetti' || (cle === 'berg' && b.berg!.items.includes(null)));
    });
  }
});

describe('mesures', () => {
  it('écrit les valeurs et les écarts comme on les lit', () => {
    expect(texteMesure(mesure('tug'), 11.2)).toBe('11,2 s');
    expect(texteMesure(mesure('souplesse'), 4)).toBe('+4 cm');
    expect(texteEcart(mesure('tug'), -1.6)).toBe('−1,6 s');
    expect(texteEcart(mesure('memoire'), 2)).toBe('+2 points');
    expect(texteEcart(mesure('eva'), -1)).toBe('−1 point');
  });

  it('un stepper ne se compare ni à une marche ni à un test d’une autre durée', () => {
    const marche = bilan({ tm6: tm6({ distanceMetres: 320 }) });
    const stepper = bilan({ tm6: tm6({ mode: 'stepper', repetitions: 210 }) });
    expect(mesuresPresentes([marche, stepper]).map(m => m.cle)).toEqual(['tm6', 'tm6Stepper']);
    const court = bilan({ tm6: tm6({ mode: 'stepper', repetitions: 90, dureeReelleSecondes: 120 }) });
    expect(memesConditions(mesure('tm6Stepper'), stepper, court)).toBe(false);
    expect(precisionMesure(mesure('tm6Stepper'), court)).toBe('en 2 min');
    // Arrêté dix secondes trop tôt : toujours un test de 6 minutes.
    expect(memesConditions(mesure('tm6Stepper'), stepper, bilan({ tm6: tm6({ dureeReelleSecondes: 350 }) }))).toBe(true);
  });

  it('un seul rappel ne donne pas de niveau de mémoire', () => {
    expect(notesDuBilan(bilan({ memoire: { scoreImmediat: 5, scoreDiffere: null } }))).toEqual({});
    expect(notesDuBilan(bilan({ memoire: { scoreImmediat: 5, scoreDiffere: 5 } }))).toEqual({ memoire: 5 });
  });
});

describe('évolution', () => {
  it('compare au dernier bilan qui a fait le même test, même si un bilan l’a sauté', () => {
    const suite = [bilan({ chairStand30: 9 }), bilan({ id: 'b2' }), bilan({ id: 'b3', chairStand30: 12 })];
    expect(ecartPrecedent(mesure('chairStand'), suite, 0)).toBeNull();
    expect(ecartPrecedent(mesure('chairStand'), suite, 1)).toBeNull();
    expect(ecartPrecedent(mesure('chairStand'), suite, 2)).toEqual({ sens: 'mieux', texte: '+3 rép.' });
  });

  it('le rapport garde le premier bilan et les plus récents', () => {
    expect(bilansDuRapport([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([1, 4, 5, 6, 7, 8]);
    expect(bilansDuRapport([1, 2])).toEqual([1, 2]);
  });
});

describe('fiche bilan', () => {
  const b = bilan({
    equilibre: { droite: 30, gauche: 14 }, mocaScore: 24, apley: apley({ cmDroiteDessus: -5, cmGaucheDessus: -12, notes: 'note interne' }),
    tm6: tm6({ mode: 'stepper', repetitions: 240, fcAvant: 76, borgRPE: 12 }),
    visibleBeneficiaire: { equilibre: true, apley: true, endurance: true },
  });

  it('le bénéficiaire n’a que les tests cochés, sans les notes ni les mesures cliniques', () => {
    const cellules = cellulesFiche(b, 'beneficiaire');
    expect(cellules.map(c => c.test)).toEqual(['equilibre', 'endurance', 'apley']);
    expect(cellules[0].lignes).toEqual(['Pied droit : 30 s', 'Pied gauche : 14 s']);
    expect(cellules[1]).toMatchObject({ valeur: '240 pas', lignes: ['Stepper', 'Effort ressenti : effort modéré'] });
    expect(JSON.stringify(cellules)).not.toContain('note interne');
  });

  it('l’enseignant a tout, cochés ou non', () => {
    const cellules = cellulesFiche(b, 'praticien');
    expect(cellules.map(c => c.test)).toEqual(['equilibre', 'endurance', 'apley', 'moca']);
    expect(cellules[1].lignes).toContain('FC avant / après : 76 / — bpm');
    expect(cellules[2].lignes).toContain('Notes : note interne');
  });
});
