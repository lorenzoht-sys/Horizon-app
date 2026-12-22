import { describe, it, expect } from 'vitest';
import { rechargementPermis } from './ecranALaDemande';

describe('rechargementPermis', () => {
  const maintenant = 1_000_000;
  it('autorise un premier rechargement', () => {
    expect(rechargementPermis(null, maintenant)).toBe(true);
  });
  it('refuse un second rechargement dans la minute (pas de boucle)', () => {
    expect(rechargementPermis(String(maintenant - 5_000), maintenant)).toBe(false);
    expect(rechargementPermis(String(maintenant - 60_000), maintenant)).toBe(false);
  });
  it('autorise de nouveau après une minute, ou si la trace est illisible', () => {
    expect(rechargementPermis(String(maintenant - 60_001), maintenant)).toBe(true);
    expect(rechargementPermis('abc', maintenant)).toBe(true);
  });
});
