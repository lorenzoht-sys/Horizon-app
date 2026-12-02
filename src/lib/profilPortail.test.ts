import { describe, it, expect } from 'vitest';
import {
  profilDuBilan, bilanPourPortail, pointsFaibles, evolutionParRepere, tendanceGenerale, niveauDeNote,
  COLONNES_BILAN_PROFIL, type BilanBrut,
} from './profilPortail';

const brut = (m: Partial<BilanBrut> = {}): BilanBrut => ({ id: 'b1', date: '2026-11-18', ...m });

describe('profil d’un bilan pour le portail', () => {
  it('note chaque repère avec les normes du profil fonctionnel (NORMES_SCORING)', () => {
    const p = profilDuBilan(brut({
      equilibre_droite: 12, chair_stand_30: 15, hand_grip_droite: '21.5', tug_3m: 9,
      tm6_distance_metres: 450, souplesse_valeur: -3,
    }));
    // 12 s : 10 < x ≤ 20 → 3 ; 15 rép. > 14 → 5 ; 21,5 kg : 20 < x ≤ 25 → 3 ; TUG 9 s : 8 < x < 10 → 4 ;
    // 450 m : 400 < x ≤ 500 → 4 ; -3 cm : -5 < x ≤ 0 → 3.
    expect(p).toEqual({ equilibre: 3, jambes: 5, prehension: 3, mobilite: 4, endurance: 4, souplesse: 3 });
  });

  it('côté gauche quand seul lui est mesuré ; repère absent quand rien n’est mesuré', () => {
    expect(profilDuBilan(brut({ equilibre_gauche: 45, hand_grip_gauche: 10 }))).toEqual({ equilibre: 5, prehension: 1 });
    expect(profilDuBilan(brut())).toEqual({});
  });

  it('test de marche en pas (stepper, marche sur place) ou distance nulle : pas de note d’endurance', () => {
    expect(profilDuBilan(brut({ tm6_mode: 'stepper', tm6_distance_metres: 450 })).endurance).toBeUndefined();
    expect(profilDuBilan(brut({ tm6_distance_metres: 0 })).endurance).toBeUndefined();
  });

  it('ne garde que l’identifiant, la date et les niveaux : aucune mesure brute', () => {
    const b = bilanPourPortail(brut({ equilibre_droite: 12, tug_3m: 9 }));
    expect(Object.keys(b).sort()).toEqual(['date', 'id', 'profil']);
    expect(JSON.stringify(b)).not.toMatch(/12|"9"|tug|equilibre_/);
  });

  it('les colonnes lues couvrent tout ce que le profil utilise', () => {
    for (const c of ['equilibre_droite', 'equilibre_gauche', 'chair_stand_30', 'hand_grip_droite', 'hand_grip_gauche', 'tug_3m', 'tm6_distance_metres', 'tm6_mode', 'souplesse_valeur']) {
      expect(COLONNES_BILAN_PROFIL).toContain(c);
    }
  });
});

describe('lecture', () => {
  it('niveaux : 4-5 dans la norme, 3 à surveiller, 1-2 en difficulté', () => {
    expect([1, 2, 3, 4, 5].map(n => niveauDeNote(n as 1))).toEqual(['difficulte', 'difficulte', 'surveiller', 'norme', 'norme']);
  });

  it('points faibles : la note la plus basse, seulement hors de la norme', () => {
    expect(pointsFaibles({ equilibre: 2, jambes: 4, prehension: 2 })).toEqual(['equilibre', 'prehension']);
    expect(pointsFaibles({ equilibre: 4, jambes: 5 })).toEqual([]);
    expect(pointsFaibles({})).toEqual([]);
  });

  it('évolution repère par repère et tendance d’ensemble', () => {
    const a = { equilibre: 2 as const, jambes: 3 as const, endurance: 4 as const };
    const b = { equilibre: 3 as const, jambes: 3 as const, mobilite: 4 as const };
    expect(evolutionParRepere(a, b)).toEqual({ equilibre: 'mieux', jambes: 'stable' });
    expect(tendanceGenerale(a, b)).toBe('progression');
    expect(tendanceGenerale({ jambes: 4 }, { jambes: 3 })).toBe('vigilance');
    expect(tendanceGenerale({ jambes: 4 }, { equilibre: 3 })).toBeNull();
  });
});
