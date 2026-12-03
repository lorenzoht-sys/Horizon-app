import { describe, expect, it } from 'vitest';
import { FORME_JETON, dateDuLien, lireFactureDuLien, messageRefus, moisDuLien, montantDuLien } from './factureLien';
import { FORME_JETON as FORME_FONCTION } from '../../supabase/functions/facture-lien/lien';

// Données entièrement fictives.
describe('page publique du lien de facture', () => {
  it('même forme de jeton que l\'Edge Function', () => {
    expect(String(FORME_JETON)).toBe(String(FORME_FONCTION));
    expect(FORME_JETON.test('a'.repeat(43))).toBe(true);
    expect(FORME_JETON.test('a'.repeat(42))).toBe(false);
    expect(FORME_JETON.test(`${'a'.repeat(42)}/`)).toBe(false);
  });

  it('lit la réponse sans confiance', () => {
    expect(lireFactureDuLien({ facture: {
      type: 'facture', numero: '2026-0008', periode: '2026-11-01', total: '200', echeance: '2026-12-20',
      annulee: false, emetteur: "Alex Exemple — Mouv'APA", expireLe: '2027-01-02T10:00:00Z',
    } })).toEqual({
      type: 'facture', numero: '2026-0008', periode: '2026-11-01', total: 200, echeance: '2026-12-20',
      annulee: false, emetteur: "Alex Exemple — Mouv'APA", expireLe: '2027-01-02T10:00:00Z',
    });
    expect(lireFactureDuLien(null)).toBeNull();
    expect(lireFactureDuLien({ facture: { numero: 8 } })).toBeNull();
    expect(lireFactureDuLien({ facture: { type: 'x', numero: 'A', periode: '2026-11-01', expireLe: 'z', emetteur: ' ' } }))
      .toMatchObject({ type: 'facture', emetteur: 'Votre praticien', echeance: null, annulee: false });
  });

  it('formats : mois, montant, date de Paris', () => {
    expect(moisDuLien('2026-11-01')).toBe('novembre 2026');
    expect(montantDuLien(1234.5)).toBe('1 234,50 €');
    expect(dateDuLien('2026-12-20')).toBe('20/12/2026');
    expect(dateDuLien('2027-01-02T23:30:00Z')).toBe('03/01/2027');
  });

  it('message de refus : celui de la fonction pour un refus, un générique pour une panne', () => {
    expect(messageRefus(410, 'Ce lien a expiré.')).toBe('Ce lien a expiré.');
    expect(messageRefus(500, 'Erreur serveur')).toMatch(/momentanément indisponible/);
    expect(messageRefus(undefined, 'x')).toMatch(/momentanément indisponible/);
  });
});
