import { describe, it, expect } from 'vitest';
import { beneficiairesARelancer } from './beneficiairesARelancer';

const maintenant = new Date('2026-12-22T10:00:00Z');
const s = (participantId: string, date: string, statut: 'realisee' | 'planifiee' | 'annulee' = 'realisee') => ({ participantId, date, statut });
const ids = (seances: ReturnType<typeof s>[], participants: { id: string; archive?: boolean }[] = [{ id: 'a' }]) =>
  beneficiairesARelancer(participants, seances, 21, maintenant).map(p => p.id);

describe('beneficiairesARelancer', () => {
  it('jamais vu, ou seulement planifié ou annulé', () => {
    expect(ids([])).toEqual(['a']);
    expect(ids([s('a', '2026-12-21', 'planifiee'), s('a', '2026-12-20', 'annulee')])).toEqual(['a']);
  });
  it('21 jours passent encore, 22 jours non', () => {
    expect(ids([s('a', '2026-12-01')])).toEqual([]);
    expect(ids([s('a', '2026-11-30')])).toEqual(['a']);
  });
  it('la séance la plus récente compte, quel que soit l’ordre', () => {
    expect(ids([s('a', '2026-10-01'), s('a', '2026-12-15'), s('a', '2026-11-01')])).toEqual([]);
  });
  it('jamais un bénéficiaire archivé', () => {
    expect(ids([], [{ id: 'a', archive: true }, { id: 'b', archive: false }])).toEqual(['b']);
  });
});
