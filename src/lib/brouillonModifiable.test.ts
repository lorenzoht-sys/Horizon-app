import { describe, expect, it } from 'vitest';
import {
  controlerEdition, destinataireApercu, editionModifiee, ligneLibre, lignesAEnvoyer, lireNombre, montantEdition,
  quandModifiee, totauxEdition, versEdition, type LigneEdition,
} from './brouillonModifiable';
import type { LigneBrouillon, ProfilFacturation } from './facturesAValider';

const ligne = (id: string, quantite = 1, prix = 45, seanceId: string | null = `s-${id}`): LigneBrouillon => ({
  id, libelle: `Séance ${id}`, quantite, prixUnitaire: prix, montant: quantite * prix, seanceDate: null, seanceHeure: null, seanceType: null, seanceId,
});
const profil = (regimeTva: string, tauxTva: number | null = null) => ({ regimeTva, tauxTva } as ProfilFacturation);

describe('saisie des nombres', () => {
  it('lit les nombres à la française, au centime', () => {
    expect(lireNombre('0,5', false)).toBe(0.5);
    expect(lireNombre(' 45 € ', true)).toBe(45);
    expect(lireNombre('1 234,50', true)).toBe(1234.5);
    expect(lireNombre('22.5', true)).toBe(22.5);
  });
  it('refuse le vide, le négatif, plus de deux décimales, une quantité nulle', () => {
    expect(lireNombre('', true)).toBeNull();
    expect(lireNombre('-1', true)).toBeNull();
    expect(lireNombre('0,333', false)).toBeNull();
    expect(lireNombre('0', false)).toBeNull();
    expect(lireNombre('0', true)).toBe(0);
    expect(lireNombre('abc', true)).toBeNull();
  });
});

describe('édition des lignes', () => {
  it('passe les lignes en champs et garde la séance liée', () => {
    const [e] = versEdition([ligne('a', 0.5, 22.5)]);
    expect(e).toMatchObject({ id: 'a', seanceId: 's-a', quantite: '0,5', prixUnitaire: '22,5' });
  });
  it('calcule le montant comme la base (arrondi au centime)', () => {
    const l: LigneEdition = { ...ligneLibre(), libelle: 'x', quantite: '0,33', prixUnitaire: '45' };
    expect(montantEdition(l)).toBe(14.85);
    expect(montantEdition({ ...l, quantite: 'x' })).toBeNull();
  });
  it('signale libellé vide, quantité ou prix invalide, et une facture sans ligne', () => {
    const vide = { ...ligneLibre(), libelle: ' ', prixUnitaire: '10' };
    const q = { ...ligneLibre(), libelle: 'x', quantite: '0', prixUnitaire: '10' };
    const p = { ...ligneLibre(), libelle: 'x', prixUnitaire: '' };
    const { erreurs } = controlerEdition([vide, q, p]);
    expect(erreurs[vide.cle]).toMatch(/Libellé/);
    expect(erreurs[q.cle]).toMatch(/Quantité/);
    expect(erreurs[p.cle]).toMatch(/Prix/);
    expect(controlerEdition([]).global).toMatch(/au moins une ligne/);
    expect(lignesAEnvoyer([vide])).toBeNull();
  });
  it('prépare l\'envoi : id seulement pour une ligne existante, nombres lus', () => {
    const lignes = [...versEdition([ligne('a')]), { ...ligneLibre(), libelle: ' Matériel ', prixUnitaire: '10' }];
    lignes[0] = { ...lignes[0], quantite: '0,5' };
    expect(lignesAEnvoyer(lignes)).toEqual([
      { id: 'a', libelle: 'Séance a', quantite: 0.5, prix_unitaire: 45 },
      { libelle: 'Matériel', quantite: 1, prix_unitaire: 10 },
    ]);
  });
  it('détecte une modification, pas une simple réécriture identique', () => {
    const origine = [ligne('a'), ligne('b')];
    const e = versEdition(origine);
    expect(editionModifiee(origine, e)).toBe(false);
    expect(editionModifiee(origine, [{ ...e[0], quantite: '1,00' }, e[1]])).toBe(false);
    expect(editionModifiee(origine, [{ ...e[0], quantite: '0,5' }, e[1]])).toBe(true);
    expect(editionModifiee(origine, [e[0]])).toBe(true);
  });
});

describe('totaux', () => {
  const lignes = versEdition([ligne('a', 0.5, 45), ligne('b', 1, 45)]);
  it('sans TVA (franchise) : HT = TTC', () => {
    expect(totauxEdition(lignes, profil('franchise_293B'))).toEqual({ ht: 67.5, tva: 0, ttc: 67.5 });
  });
  it('assujetti : TVA sur le total HT, arrondie une fois', () => {
    expect(totauxEdition(lignes, profil('assujetti', 20))).toEqual({ ht: 67.5, tva: 13.5, ttc: 81 });
    const trois = versEdition([ligne('a', 1, 0.33), ligne('b', 1, 0.33), ligne('c', 1, 0.33)]);
    expect(totauxEdition(trois, profil('assujetti', 5.5))).toEqual({ ht: 0.99, tva: 0.05, ttc: 1.04 });
  });
});

describe('aperçu', () => {
  const beneficiaire = { prenom: 'Alice', nom: 'Fictive', adresseRue: '1 rue', adresseCodePostal: '00000', adresseVille: 'Ville' };
  it('destinataire : le bénéficiaire, ou le proche payeur', () => {
    expect(destinataireApercu({ beneficiaire, payeur: { type: 'beneficiaire', nom: '', adresse: '' } }))
      .toEqual({ nom: 'Alice Fictive', adresse: ['1 rue', '00000 Ville'] });
    expect(destinataireApercu({ beneficiaire, payeur: { type: 'proche', nom: 'Bob Fictif', adresse: '2 rue\n\n00000 Ville' } }))
      .toEqual({ nom: 'Bob Fictif', adresse: ['2 rue', '00000 Ville'] });
  });
  it('date de modification lisible, heure de Paris', () => {
    expect(quandModifiee('2026-12-05T13:03:00Z')).toBe('le 5 décembre à 14 h 03');
    expect(quandModifiee('n\'importe quoi')).toBe('');
  });
});
