import { describe, expect, it } from 'vitest';
import { planningDepuisLignes, refsDuJour, transformerPlanning } from './planningSemaine';
import { reglagesExercice } from './reglagesExercice';

describe('planning de la semaine', () => {
  it('une séance, plusieurs dans l’ordre, ou aucune', () => {
    expect(refsDuJour({ lundi: 'a', mardi: ['b', 'a'], jeudi: null }, 'lundi')).toEqual(['a']);
    expect(refsDuJour({ mardi: ['b', 'a'] }, 'mardi')).toEqual(['b', 'a']);
    expect(refsDuJour({ jeudi: null }, 'jeudi')).toEqual([]);
  });
  it('relit toutes les séances d’un jour, la même deux fois comprise', () => {
    expect(planningDepuisLignes([{ jour: 'lundi', seanceId: 'a' }, { jour: 'lundi', seanceId: 'b' }, { jour: 'lundi', seanceId: 'a' }])).toEqual({ lundi: ['a', 'b', 'a'] });
  });
  it('retire un bloc partout, et les jours vidés', () => {
    expect(transformerPlanning({ lundi: ['a', 'b'], mardi: 'a' }, refs => refs.filter(r => r !== 'a'))).toEqual({ lundi: ['b'] });
  });
});

describe('charge et récupération', () => {
  it('écrites seulement si réglées', () => {
    expect(reglagesExercice({ charge: ' 2 kg ', recuperationSecondes: 90 })).toEqual(['Charge : 2 kg', 'Repos : 1 min 30']);
    expect(reglagesExercice({ charge: ' ', recuperationSecondes: 0 })).toEqual([]);
    expect(reglagesExercice({ recuperationSecondes: 45 })).toEqual(['Repos : 45 s']);
    expect(reglagesExercice({ recuperationSecondes: 120 })).toEqual(['Repos : 2 min']);
  });
});
