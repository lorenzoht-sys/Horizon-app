import { describe, it, expect, beforeEach, vi } from 'vitest';
import { cleSeanceEnCours, garderSeanceEnCours, lireSeanceEnCours, oublierSeanceEnCours, type SeanceEnCours } from './seanceEnCours';

const memoire = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memoire.get(k) ?? null,
  setItem: (k: string, v: string) => { memoire.set(k, v); },
  removeItem: (k: string) => { memoire.delete(k); },
});

const S: SeanceEnCours = {
  id: 'u1', participantId: 'p1', jour: '2026-12-24', seanceId: 's1', passage: 2, idx: 3,
  exercices: [{ id: 'e1', realise: true, commentaire: '' }], fin: false, commentaire: '', ecouleMs: 60_000,
};

describe('séance interrompue', () => {
  beforeEach(() => memoire.clear());

  it('se retrouve le même jour, pour la même personne', () => {
    garderSeanceEnCours(S);
    expect(lireSeanceEnCours('p1', '2026-12-24')).toEqual(S);
    expect(cleSeanceEnCours(S)).toBe('s1:2');
  });

  it('le lendemain, ou pour quelqu’un d’autre, elle est effacée de l’appareil', () => {
    for (const [p, jour] of [['p1', '2026-12-25'], ['p2', '2026-12-24']]) {
      garderSeanceEnCours(S);
      expect(lireSeanceEnCours(p, jour)).toBeNull();
      expect(memoire.size).toBe(0);
    }
  });

  it('rien, ou un contenu illisible : pas de séance', () => {
    expect(lireSeanceEnCours('p1', '2026-12-24')).toBeNull();
    memoire.set('horizon_seance_en_cours', '{');
    expect(lireSeanceEnCours('p1', '2026-12-24')).toBeNull();
    garderSeanceEnCours(S);
    oublierSeanceEnCours();
    expect(cleSeanceEnCours(lireSeanceEnCours('p1', '2026-12-24'))).toBeNull();
  });
});
