import { describe, it, expect, vi } from 'vitest';
import { effacerAnciennesCopies } from './anciennesCopies';

describe('effacerAnciennesCopies', () => {
  it('efface les anciennes copies, et rien d’autre', () => {
    const memoire = new Map(['comptes_rendus_p1', 'brouillon_bilan_u_p1', 'bilan_en_cours_p1', 'comptes_rendus_p2', 'settings_praticien'].map(k => [k, 'x']));
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memoire.get(k) ?? null,
      get length() { return memoire.size; },
      key: (i: number) => [...memoire.keys()][i] ?? null,
      removeItem: (k: string) => { memoire.delete(k); },
    });
    effacerAnciennesCopies();
    expect([...memoire.keys()]).toEqual(['brouillon_bilan_u_p1', 'settings_praticien']);
    vi.unstubAllGlobals();
  });

  it('efface les saisies de fiche de plus de 24 heures ou illisibles, garde celle du jour', () => {
    const t = Date.now();
    const memoire = new Map([
      ['participant_brouillon_u1_nouveau', JSON.stringify({ data: {}, timestamp: t - 90_000_000 })],
      ['participant_brouillon_u2_nouveau', JSON.stringify({ data: {}, timestamp: t - 60_000 })],
      ['participant_brouillon_u1_p1', '{abîmé'],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memoire.get(k) ?? null,
      get length() { return memoire.size; },
      key: (i: number) => [...memoire.keys()][i] ?? null,
      removeItem: (k: string) => { memoire.delete(k); },
    });
    effacerAnciennesCopies(t);
    expect([...memoire.keys()]).toEqual(['participant_brouillon_u2_nouveau']);
    vi.unstubAllGlobals();
  });
});
