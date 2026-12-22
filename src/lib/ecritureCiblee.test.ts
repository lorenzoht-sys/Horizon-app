import { describe, it, expect } from 'vitest';
import { erreurEcriture, CODE_LIGNE_INTROUVABLE } from './ecritureCiblee';
import { messageErreurSeance } from '../utils/horaires';

describe('erreurEcriture', () => {
  it('une ligne touchée : réussite', () => {
    expect(erreurEcriture({ data: [{ id: 'a' }], error: null })).toBeNull();
  });
  it('aucune ligne touchée : ce n\'est pas une réussite, même sans erreur de la base', () => {
    expect(erreurEcriture({ data: [], error: null })?.code).toBe(CODE_LIGNE_INTROUVABLE);
    expect(erreurEcriture({ data: null, error: null })?.code).toBe(CODE_LIGNE_INTROUVABLE);
  });
  it('l\'erreur de la base est rendue telle quelle', () => {
    const error = { message: 'refus', code: '42501' };
    expect(erreurEcriture({ data: null, error })).toBe(error);
  });
  it('l\'agenda dit de recharger, pas de réessayer', () => {
    expect(messageErreurSeance(erreurEcriture({ data: [], error: null })!)).toMatch(/Rechargez la page/);
  });
});
