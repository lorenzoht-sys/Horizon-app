import { describe, it, expect } from 'vitest';
import { planifierModification } from './programmeModification';

const seances = [{ id: 's-a', nom: 'A' }, { id: 's-b', nom: 'B' }];
const exercices = [
  { id: 'e-a1', seance_id: 's-a', nom: 'Squat' },
  { id: 'e-b1', seance_id: 's-b', nom: 'Marche' },
];

describe('planifierModification', () => {
  it('conserve les éléments existants repris par le formulaire', () => {
    const plan = planifierModification(seances, exercices, [
      { tempId: 's-a', exercices: [{ tempId: 'e-a1' }] },
      { tempId: 's-b', exercices: [{ tempId: 'e-b1' }] },
    ]);
    expect([...plan.seancesConservees]).toEqual(['s-a', 's-b']);
    expect([...plan.exercicesConserves]).toEqual(['e-a1', 'e-b1']);
    expect(plan.seancesRetirees).toEqual([]);
    expect(plan.exercicesRetires).toEqual([]);
  });

  it('liste les retirés, y compris les exercices d\'une séance retirée', () => {
    const plan = planifierModification(seances, exercices, [
      { tempId: 's-a', exercices: [] },
      { tempId: 'neuf', exercices: [{ tempId: 'neuf-x' }] },
    ]);
    expect(plan.seancesRetirees.map(s => s.id)).toEqual(['s-b']);
    expect(plan.exercicesRetires.map(e => e.id)).toEqual(['e-a1', 'e-b1']);
  });

  it('un exercice sans tempId ou placé dans une autre séance n\'est pas conservé', () => {
    const plan = planifierModification(seances, exercices, [
      { tempId: 's-a', exercices: [{}, { tempId: 'e-b1' }] },
      { tempId: 's-b', exercices: [] },
    ]);
    expect([...plan.exercicesConserves]).toEqual([]);
    expect(plan.exercicesRetires.map(e => e.id)).toEqual(['e-a1', 'e-b1']);
  });
});
