import { describe, expect, it } from 'vitest';
import { appliquerRemise, erreurRemise, remisesDeLignes } from './remiseFacture';
import { totauxEdition, type LigneEdition } from './brouillonModifiable';

// Données fictives.
const l = (cle: string, quantite: string, prix: string, libelle = `Séance ${cle}`): LigneEdition =>
  ({ cle, id: cle, seanceId: `s-${cle}`, libelle, quantite, prixUnitaire: prix });
const facture = () => [l('a', '1', '45'), l('b', '1', '45'), l('f', '2', '5', 'Frais de déplacement : 2 × 5 €')];
const ht = (lignes: LigneEdition[]) => totauxEdition(lignes, null).ht;

describe('remise en pourcentage sur la facture', () => {
  it('10 % de 100 € : 90 € à payer, remise écrite sur chaque ligne et relue', () => {
    const r = appliquerRemise(facture(), { type: 'pourcentage', valeur: '10', motif: 'Fidélité' })!;
    expect(r.remise).toBe(10);
    expect(ht(r.lignes)).toBe(90);
    expect(r.lignes[0]).toMatchObject({ prixUnitaire: '40,5', libelle: 'Séance a — remise 10 % (Fidélité) : −4,50 €' });
    expect(r.lignes[2].prixUnitaire).toBe('4,5');
    expect(remisesDeLignes(r.lignes)).toBe(10);
  });
  it('un pourcentage qui tombe mal : l\'écart d\'arrondi est repris sur une ligne de quantité 1', () => {
    const r = appliquerRemise([l('a', '1', '33,33'), l('b', '1', '33,33'), l('c', '1', '33,34')], { type: 'pourcentage', valeur: '15', motif: '' })!;
    expect(r.remise).toBe(15);
    expect(ht(r.lignes)).toBe(85);
    expect(remisesDeLignes(r.lignes)).toBe(15);
  });
});

describe('remise d\'un montant fixe', () => {
  it('20 € sur 100 € : répartis à proportion, total 80 €', () => {
    const r = appliquerRemise(facture(), { type: 'montant', valeur: '20', motif: 'Geste commercial' })!;
    expect(r.remise).toBe(20);
    expect(ht(r.lignes)).toBe(80);
    expect(remisesDeLignes(r.lignes)).toBe(20);
  });
  it('refuse une remise plus grande que la facture, ou vide', () => {
    expect(erreurRemise(facture(), { type: 'montant', valeur: '150', motif: '' })).toMatch(/dépasse/);
    expect(erreurRemise(facture(), { type: 'montant', valeur: '', motif: '' })).toMatch(/montant/);
    expect(erreurRemise(facture(), { type: 'pourcentage', valeur: '100', motif: '' })).toMatch(/Séances offertes/);
  });
});

describe('séances offertes', () => {
  it('la ligne reste (séance liée), à 0 €, marquée « offerte »', () => {
    const r = appliquerRemise(facture(), { type: 'offertes', valeur: '', cles: ['b'], motif: 'Dédommagement' })!;
    expect(r.remise).toBe(45);
    expect(r.lignes[1]).toMatchObject({ id: 'b', seanceId: 's-b', prixUnitaire: '0', libelle: 'Séance b — offerte (Dédommagement) : −45,00 €' });
    expect(ht(r.lignes)).toBe(55);
  });
  it('exige au moins une séance cochée', () => {
    expect(erreurRemise(facture(), { type: 'offertes', valeur: '', cles: [], motif: '' })).toMatch(/Cochez/);
  });
});

describe('remise sur une prestation', () => {
  it('en pourcentage ou en montant, sur la seule ligne choisie', () => {
    const p = appliquerRemise(facture(), { type: 'prestation', valeur: '20', cles: ['a'], motif: 'Offre exceptionnelle' })!;
    expect(p.lignes[0].prixUnitaire).toBe('36');
    expect(p.lignes[1]).toEqual(facture()[1]);
    const m = appliquerRemise(facture(), { type: 'prestation', valeur: '5', enMontant: true, cles: ['f'], motif: '' })!;
    expect(m.lignes[2]).toMatchObject({ prixUnitaire: '2,5', libelle: 'Frais de déplacement : 2 × 5 € — remise : −5,00 €' });
    expect(m.remise).toBe(5);
  });
});

describe('lecture des remises', () => {
  it('additionne plusieurs remises ; ignore un libellé ordinaire', () => {
    expect(remisesDeLignes([{ libelle: 'Séance — remise 10 % (Fidélité) : −4,50 € — offerte : −40,50 €' }, { libelle: 'Séance du 03/11' }])).toBe(45);
  });
});
