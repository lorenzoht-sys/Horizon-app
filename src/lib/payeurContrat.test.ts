import { describe, expect, it } from 'vitest';
import { MODES_PAIEMENT, avecModePaiement, modePaiement, lirePayeur, messagePayeurLisible, payeurVersMiseAJour, resumePayeur, validerPayeur, type FormulairePayeur } from './payeurContrat';

// Données fictives.
const proche: FormulairePayeur = { type: 'proche', nom: 'Dominique Test', adresse: '3 rue Fictive\n69000 Lyon-Test', email: 'proche@example.com', structureId: '', reglement: 'facture' };
const structure: FormulairePayeur = { type: 'structure', nom: '', adresse: '', email: '', structureId: 's1', reglement: 'facture' };

describe('lirePayeur', () => {
  it('bénéficiaire par défaut ; proche relu tel quel', () => {
    expect(lirePayeur(null)).toEqual({ type: 'beneficiaire', nom: '', adresse: '', email: '', structureId: '', reglement: 'facture' });
    expect(lirePayeur({ payeur_type: 'x' }).type).toBe('beneficiaire');
    expect(lirePayeur({ payeur_type: 'proche', payeur_nom: 'Dominique Test', payeur_adresse: '3 rue Fictive\n69000 Lyon-Test', payeur_email: 'proche@example.com' })).toEqual(proche);
  });
});

describe('validerPayeur (mêmes règles que les contraintes de la base)', () => {
  it('bénéficiaire : rien à saisir', () => {
    expect(validerPayeur({ type: 'beneficiaire', nom: '', adresse: '', email: '', structureId: '', reglement: 'facture' })).toEqual({});
  });
  it('proche : nom, adresse et e-mail requis ; e-mail au bon format', () => {
    expect(validerPayeur(proche)).toEqual({});
    expect(Object.keys(validerPayeur({ ...proche, nom: ' ', adresse: '', email: '' })).sort()).toEqual(['adresse', 'email', 'nom']);
    for (const email of ['a', 'a@b', 'a b@c.fr', '@c.fr']) expect(validerPayeur({ ...proche, email }).email, email).toBeDefined();
  });
});

describe('payeurVersMiseAJour', () => {
  it('proche : valeurs nettoyées, lignes vides de l\'adresse retirées', () => {
    expect(payeurVersMiseAJour({ ...proche, nom: ' Dominique Test ', adresse: ' 3 rue Fictive \n\n 69000 Lyon-Test ', email: ' proche@example.com ' }))
      .toEqual({ payeur_type: 'proche', payeur_nom: 'Dominique Test', payeur_adresse: '3 rue Fictive\n69000 Lyon-Test', payeur_email: 'proche@example.com', payeur_structure_id: null, reglement: 'facture' });
  });
  it('retour au bénéficiaire : coordonnées du proche effacées', () => {
    expect(payeurVersMiseAJour({ ...proche, type: 'beneficiaire' })).toEqual({ payeur_type: 'beneficiaire', payeur_nom: null, payeur_adresse: null, payeur_email: null, payeur_structure_id: null, reglement: 'facture' });
  });
  it('n\'écrit que les colonnes du règlement', () => {
    expect(Object.keys(payeurVersMiseAJour(proche)).sort()).toEqual(['payeur_adresse', 'payeur_email', 'payeur_nom', 'payeur_structure_id', 'payeur_type', 'reglement']);
  });
  it('sans facture (relevé de la structure, CESU déclaratif) : proche effacé, rien à valider', () => {
    for (const reglement of ['releve_structure', 'cesu_declaratif'] as const) {
      const f = { ...proche, nom: '', email: 'pas-un-email', reglement };
      expect(validerPayeur(f)).toEqual({});
      expect(payeurVersMiseAJour(f)).toEqual({ payeur_type: 'beneficiaire', payeur_nom: null, payeur_adresse: null, payeur_email: null, payeur_structure_id: null, reglement });
    }
  });
  it('structure : seul son identifiant est écrit, ses coordonnées restent sur sa fiche', () => {
    expect(validerPayeur(structure)).toEqual({});
    expect(validerPayeur({ ...structure, structureId: '' }).structureId).toBeDefined();
    const maj = payeurVersMiseAJour({ ...structure, nom: 'reste', email: 'reste@example.com' });
    expect(maj).toEqual({ payeur_type: 'structure', payeur_nom: null, payeur_adresse: null, payeur_email: null, payeur_structure_id: 's1', reglement: 'facture' });
    expect(lirePayeur(maj)).toEqual(structure);
    expect(payeurVersMiseAJour({ ...structure, reglement: 'facture_externe' })).toMatchObject({ payeur_type: 'beneficiaire', payeur_structure_id: null });
    expect(resumePayeur(structure, 'Résidence Test')).toBe('Résidence Test');
  });
  it('traduit les contraintes de la base', () => {
    expect(messagePayeurLisible('violates check constraint "contrats_proche_requiert_coordonnees"')).toMatch(/nom, une adresse et un e-mail/);
    expect(messagePayeurLisible('violates check constraint "contrats_payeur_email_format"')).toBe('Adresse e-mail invalide.');
    expect(messagePayeurLisible('violates check constraint "contrats_reglement_valide"')).toBe('Règlement invalide.');
    expect(messagePayeurLisible('autre')).toBe('autre');
  });
  it('résumé replié', () => {
    expect(resumePayeur(proche)).toBe('Dominique Test (proche) · proche@example.com');
    expect(resumePayeur({ ...proche, type: 'beneficiaire' })).toBe('Le bénéficiaire');
  });
});

describe('modePaiement : une seule question', () => {
  const base = lirePayeur(null);
  it('chaque réponse se relit à l’identique', () => {
    for (const m of MODES_PAIEMENT) expect(modePaiement(avecModePaiement(base, m.valeur))).toBe(m.valeur);
  });
  it('revenir d’un règlement sans facture à une structure rétablit la facture', () => {
    expect(avecModePaiement(avecModePaiement(base, 'cesu_declaratif'), 'structure')).toMatchObject({ type: 'structure', reglement: 'facture' });
  });
});
