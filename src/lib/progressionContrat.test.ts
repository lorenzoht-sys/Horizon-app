import { describe, expect, it } from 'vitest';
import { libelleProgression, progressionContrat, ratioProgression } from './progressionContrat';
import type { StatutSeance } from '../types';

const s = (contratId: string | undefined, statut: StatutSeance) => ({ contratId, statut });

describe('progressionContrat', () => {
  const contrat = { id: 'c1', seancesRealiseesHistorique: 0 };

  it('compte les séances de l\'agenda du seul contrat donné', () => {
    const p = progressionContrat(contrat, [
      s('c1', 'realisee'), s('c1', 'realisee'), s('c1', 'planifiee'),
      s('c2', 'realisee'), s(undefined, 'realisee'),
    ]);
    expect(p).toEqual({ realisees: 2, aVenir: 1, total: 3 });
  });

  it('une séance annulée ou reportée ne compte ni comme faite ni comme à venir', () => {
    expect(progressionContrat(contrat, [s('c1', 'annulee'), s('c1', 'reportee'), s('c1', 'planifiee')]))
      .toEqual({ realisees: 0, aVenir: 1, total: 1 });
  });

  it('historique repris plus grand que l\'agenda : il fait foi, jamais additionné', () => {
    expect(progressionContrat({ id: 'c1', seancesRealiseesHistorique: 6 }, [s('c1', 'realisee'), s('c1', 'planifiee')]))
      .toEqual({ realisees: 6, aVenir: 1, total: 7 });
    expect(progressionContrat({ id: 'c1', seancesRealiseesHistorique: 1 }, [s('c1', 'realisee'), s('c1', 'realisee')]))
      .toEqual({ realisees: 2, aVenir: 0, total: 2 });
  });

  it('ratio et libellé', () => {
    expect(ratioProgression({ realisees: 0, aVenir: 0, total: 0 })).toBe(0);
    expect(ratioProgression({ realisees: 3, aVenir: 1, total: 4 })).toBe(0.75);
    expect(libelleProgression({ realisees: 3, aVenir: 1, total: 4 })).toBe('3 / 4 séances réalisées');
    expect(libelleProgression({ realisees: 1, aVenir: 0, total: 1 })).toBe('1 / 1 séance réalisée');
    expect(libelleProgression({ realisees: 0, aVenir: 2, total: 2 })).toBe('0 / 2 séances réalisées');
  });
});
