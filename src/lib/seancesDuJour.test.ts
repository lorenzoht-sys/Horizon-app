import { describe, expect, it } from 'vitest';
import { cartesDuJour, etatsDuJour, passageSuivant } from './seancesDuJour';

const A = { id: 'a' }, B = { id: 'b' };
const resume = (prevues: { id: string }[], etats: Parameters<typeof cartesDuJour>[1]) =>
  cartesDuJour(prevues, etats).map(c => [c.seance.id, c.passage, c.etat, c.refaire, c.nbFaites]);

describe('séances du jour', () => {
  it('lit l’historique du jour seulement ; une ligne d’avant vaut le premier passage', () => {
    expect(etatsDuJour([
      { seanceId: 'a', dateSeance: '2026-12-24', statut: 'partielle' }, { seanceId: 'b', dateSeance: '2026-12-24', statut: 'non_realisee', passage: 2 },
      { seanceId: 'a', dateSeance: '2026-12-23', statut: 'terminee', passage: 2 },
    ], '2026-12-24')).toEqual({ 'a:1': 'faite', 'b:2': 'non_realisee' });
  });
  it('prévue une fois : refaire crée un nouveau passage, sans écraser le premier', () => {
    expect(resume([A], {})).toEqual([['a', 1, null, null, 0]]);
    expect(resume([A], { 'a:1': 'faite' })).toEqual([['a', 1, 'faite', 2, 1]]);
    expect(resume([A], { 'a:1': 'faite', 'a:2': 'faite' })).toEqual([['a', 1, 'faite', 3, 2]]);
  });
  it('prévue deux fois, avec une autre entre les deux : chaque carte son passage, « refaire » une seule fois', () => {
    expect(resume([A, B, A], { 'a:1': 'faite' })).toEqual([['a', 1, 'faite', null, 1], ['b', 1, null, null, 0], ['a', 2, null, null, 1]]);
    expect(resume([A, A], { 'a:1': 'faite', 'a:2': 'faite' })[1]).toEqual(['a', 2, 'faite', 3, 2]);
  });
  it('pas faite : rien à refaire ; borne de la base', () => {
    expect(resume([A], { 'a:1': 'non_realisee' })).toEqual([['a', 1, 'non_realisee', null, 0]]);
    expect(resume([A], Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`a:${i + 1}`, 'faite' as const])))[0][3]).toBeNull();
  });
});

describe('passageSuivant', () => {
  it('le premier passage pas encore fait ; une séance notée « pas faite » se reprend', () => {
    expect(passageSuivant('a', {})).toBe(1);
    expect(passageSuivant('a', { 'a:1': 'faite', 'b:2': 'faite' })).toBe(2);
    expect(passageSuivant('a', { 'a:1': 'non_realisee' })).toBe(1);
    expect(passageSuivant('a', Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`a:${i + 1}`, 'faite' as const])))).toBeNull();
  });
});
