import { describe, it, expect } from 'vitest';
import { listeChargee } from './listeChargee';

describe('listeChargee', () => {
  it('garde ce qui a été créé pendant la lecture', () => {
    expect(listeChargee([{ id: 'a' }], [{ id: 'neuve' }])).toEqual([{ id: 'a' }, { id: 'neuve' }]);
  });
  it('sans doublon quand la lecture la contient déjà ; la version de la base l’emporte', () => {
    expect(listeChargee([{ id: 'a', nom: 'base' }], [{ id: 'a', nom: 'écran' }])).toEqual([{ id: 'a', nom: 'base' }]);
  });
});
