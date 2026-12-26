import { describe, it, expect } from 'vitest';
import {
  etatPartageBilan,
  resumePartageBilan,
  bilanADuContenuVisible,
  ficheBilanPartagee,
  rapportPartage,
  vueBeneficiaire,
  testsRealises,
  avecPartage,
} from './partageBeneficiaire';
import type { Bilan } from '../types';

/** Bilan minimal : seuls les champs lus par le module comptent. */
function bilan(over: Partial<Bilan> = {}): Bilan {
  return {
    id: 'b1', date: '2026-01-01', type: 'initial',
    equilibre: { droite: 12, gauche: 10 },
    chairStand30: 14,
    handGrip: { droite: 28, gauche: 26 },
    tug3m: 9.4,
    tm6: { distanceMetres: 380 },
    visibleBeneficiaire: {},
    ...over,
  } as Bilan;
}

describe('État de partage d’un bilan', () => {
  it('distingue un résultat non saisi d’un résultat saisi mais non coché', () => {
    // Les deux ne montrent rien au bénéficiaire, mais appellent des actions
    // opposées : mesurer, ou cocher.
    const b = bilan({ chairStand30: undefined, visibleBeneficiaire: { equilibre: true } });
    const etats = etatPartageBilan(b);

    expect(etats.find(e => e.cle === 'force')).toMatchObject({ renseigne: false, partage: false });
    expect(etats.find(e => e.cle === 'equilibre')).toMatchObject({ renseigne: true, partage: true });
    expect(etats.find(e => e.cle === 'mobilite')).toMatchObject({ renseigne: true, partage: false });
  });

  it('compte partagés, masqués et absents', () => {
    const b = bilan({ tm6: undefined, visibleBeneficiaire: { equilibre: true, force: true } });

    // 14 tests au catalogue depuis le 21/12/2026 : le TM6 et les 9 tests non saisis sont « absents ».
    expect(resumePartageBilan(b)).toEqual({ partages: 2, masques: 2, absents: 10 });
  });

  it('une case cochée sur un résultat non saisi ne compte pas comme partagée', () => {
    const b = bilan({ tm6: undefined, visibleBeneficiaire: { endurance: true } });

    expect(resumePartageBilan(b).partages).toBe(0);
    expect(bilanADuContenuVisible(b)).toBe(false);
  });

  it('un bilan sans aucune case cochée ne montre rien', () => {
    expect(bilanADuContenuVisible(bilan())).toBe(false);
  });
});

describe('Documents PDF partagés un par un (retour de Pierre du 24/12/2026)', () => {
  const visibilite = { bilans: true, rdv: true, programme: true, messagePraticien: true, carteSante: true };
  const montre = bilan({ visibleBeneficiaire: { equilibre: true } });

  it('la fiche se partage à part des résultats, et jamais vide', () => {
    expect(ficheBilanPartagee(montre)).toBe(false);
    expect(ficheBilanPartagee(bilan({ visibleBeneficiaire: { equilibre: true, fichePdf: true } }))).toBe(true);
    expect(ficheBilanPartagee(bilan({ visibleBeneficiaire: { fichePdf: true } }))).toBe(false);
  });

  it('le rapport demande l’accord de l’enseignant et deux bilans visibles', () => {
    const ouvert = { ...visibilite, rapportEvolution: true };
    expect(rapportPartage(visibilite, [montre, montre])).toBe(false);
    expect(rapportPartage(ouvert, [montre, montre])).toBe(true);
    expect(rapportPartage(ouvert, [montre, bilan()])).toBe(false);
    expect(rapportPartage({ ...ouvert, bilans: false }, [montre, montre])).toBe(false);
  });

  it('résume ce que le bénéficiaire voit, sans compter un bilan caché', () => {
    const p = { bilans: [montre, bilan()], visibiliteBeneficiaire: visibilite };
    expect(vueBeneficiaire(p)).toMatchObject({ resultats: { partages: 1, total: 10 }, fiches: 0, rapport: false });
    expect(vueBeneficiaire({ ...p, visibiliteBeneficiaire: { ...visibilite, bilans: false } }).resultats).toEqual({ partages: 0, total: 10 });
  });
});

describe('Partage test par test (retour de Pierre du 20/12/2026)', () => {
  it('propose exactement les tests remplis, sous leur nom, dans l’ordre du catalogue', () => {
    const b = bilan({
      tm6: undefined,
      souplesse: { methode: 'assis', valeur: -4 },
      mocaScore: 24,
      douleurEva: 0,
      marche10m: { habituel: null, max: null },
    } as Partial<Bilan>);
    expect(testsRealises(b)).toEqual(['equilibre', 'force', 'handGrip', 'mobilite', 'souplesse', 'moca', 'eva']);
    expect(etatPartageBilan(b).find(e => e.cle === 'mobilite')?.label).toBe('Lever et marcher 3 m (TUG)');
  });

  it('tout cocher et tout décocher ne touchent qu’aux tests donnés et gardent les autres cases', () => {
    const avant = { equilibre: true, moca: false };
    expect(avecPartage(avant, ['force', 'moca'], true)).toEqual({ equilibre: true, force: true, moca: true });
    expect(avecPartage(avant, ['equilibre'], false)).toEqual({ equilibre: false, moca: false });
    expect(avecPartage(undefined, ['eva'], true)).toEqual({ eva: true });
  });

  it('un test du catalogue étendu partagé rend le bilan visible', () => {
    const b = bilan({ visibleBeneficiaire: { souplesse: true }, souplesse: { methode: 'assis', valeur: 3 } } as Partial<Bilan>);
    expect(bilanADuContenuVisible(b)).toBe(true);
  });
});
