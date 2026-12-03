import { describe, expect, it } from 'vitest';
import { REGLEMENTS, lireReglement, sansFacture } from './reglementContrat';

describe('reglementContrat', () => {
  it('lit les valeurs de la base sans confiance ; tout le reste vaut « facture », le défaut de la base', () => {
    expect(lireReglement('releve_structure')).toBe('releve_structure');
    expect(lireReglement(null)).toBe('facture');
    expect(lireReglement('releve')).toBe('facture');
  });

  it('seule la facture produit une facture', () => {
    expect(sansFacture('facture')).toBe(false);
    expect(sansFacture('releve_structure')).toBe(true);
    expect(sansFacture('cesu_declaratif')).toBe(true);
    expect(sansFacture('facture_externe')).toBe(true);
  });

  it('quatre choix, la facture en premier (le défaut)', () => {
    expect(REGLEMENTS.map(r => r.valeur)).toEqual(['facture', 'releve_structure', 'cesu_declaratif', 'facture_externe']);
    expect(lireReglement('facture_externe')).toBe('facture_externe');
  });
});

describe('suivi des séances : motif « réglé sans facture »', () => {
  it('reconnu et libellé', async () => {
    const { lireLigneSuivi, LIBELLES_MOTIF } = await import('./suiviSeances');
    expect(lireLigneSuivi({ seance_id: 's', etat: 'non_facturable', motif: 'reglement_sans_facture' }).motif).toBe('reglement_sans_facture');
    expect(LIBELLES_MOTIF.reglement_sans_facture).toMatch(/Pas de facture Horizon.*autre logiciel/);
  });
});
