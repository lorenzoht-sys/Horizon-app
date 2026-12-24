import { describe, it, expect, vi } from 'vitest';
import { effacerAnciennesCopies } from './anciennesCopies';

describe('effacerAnciennesCopies', () => {
  it('efface les anciennes copies, et rien d’autre', () => {
    const memoire = new Map(['comptes_rendus_p1', 'brouillon_bilan_u_p1', 'bilan_en_cours_p1', 'comptes_rendus_p2', 'settings_praticien'].map(k => [k, 'x']));
    vi.stubGlobal('localStorage', {
      get length() { return memoire.size; },
      key: (i: number) => [...memoire.keys()][i] ?? null,
      removeItem: (k: string) => { memoire.delete(k); },
    });
    effacerAnciennesCopies();
    expect([...memoire.keys()]).toEqual(['brouillon_bilan_u_p1', 'settings_praticien']);
    vi.unstubAllGlobals();
  });
});
