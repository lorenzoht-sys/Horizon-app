import { describe, it, expect } from 'vitest';
import { nomFichierProgramme } from './nomFichierProgramme';

describe('nomFichierProgramme', () => {
  it('remplace les espaces (et seulement eux) par des tirets, en minuscules', () => {
    expect(nomFichierProgramme('Jeanne', 'Équilibre et force séances'))
      .toBe('programme-jeanne-équilibre-et-force-séances.pdf');
  });

  it('ne touche pas aux lettres « s » (régression de la fiche bénéficiaire)', () => {
    expect(nomFichierProgramme('Ss', 'souplesse')).toBe('programme-ss-souplesse.pdf');
  });

  it('regroupe les blancs consécutifs, tabulations comprises', () => {
    expect(nomFichierProgramme('A', 'renfo  \t bas')).toBe('programme-a-renfo-bas.pdf');
  });
});
