import { describe, expect, it } from 'vitest';
import { lireMoyenPaiement, lireReglement, sansFacture, titreMoyenPaiement, titreReglement } from './reglementContrat';

describe('reglementContrat', () => {
  it('lit les valeurs de la base sans confiance ; tout le reste vaut « par défaut » (null)', () => {
    expect(lireReglement('releve_structure')).toBe('releve_structure');
    expect(lireReglement(null)).toBeNull();
    expect(lireReglement('releve')).toBeNull();
    expect(lireMoyenPaiement('avance_immediate')).toBe('avance_immediate');
    expect(lireMoyenPaiement(42)).toBeNull();
  });

  it('seule la facture produit une facture', () => {
    expect(sansFacture('facture')).toBe(false);
    expect(sansFacture('releve_structure')).toBe(true);
    expect(sansFacture('cesu_declaratif')).toBe(true);
  });

  it('libellés lisibles', () => {
    expect(titreReglement('cesu_declaratif')).toBe('CESU déclaratif');
    expect(titreMoyenPaiement('avance_immediate')).toMatch(/Urssaf/);
  });
});

describe('suivi des séances : motif « réglé sans facture »', () => {
  it('reconnu et libellé', async () => {
    const { lireLigneSuivi, LIBELLES_MOTIF } = await import('./suiviSeances');
    expect(lireLigneSuivi({ seance_id: 's', etat: 'non_facturable', motif: 'reglement_sans_facture' }).motif).toBe('reglement_sans_facture');
    expect(LIBELLES_MOTIF.reglement_sans_facture).toMatch(/sans facture/);
  });
});
