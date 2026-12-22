import { it, expect } from 'vitest';
import { dePrenom } from './elision';

it('dePrenom : élision devant une voyelle, un accent ou un h', () => {
  expect(['Camille', 'Alix', 'Élodie', 'Hélène', 'Yves', 'Zoé'].map(dePrenom))
    .toEqual(['de Camille', 'd’Alix', 'd’Élodie', 'd’Hélène', 'd’Yves', 'de Zoé']);
});
