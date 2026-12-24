import { describe, expect, it } from 'vitest';
import {
  adresseStructureComplete, destinataireStructure, facturationStructureVersMiseAJour, lireStructurePayeuse, saisieInitiale, validerFacturationStructure,
} from './facturationStructure';

const LIGNE = {
  id: 's1', nom: 'Résidence Test', contact_email: 'contact@example.com', raison_sociale: null, siret: null, facturation_rue: '1 rue Fictive',
  facturation_code_postal: '00000', facturation_ville: 'Villetest', facturation_email: null, facturation_delai_jours: null, facturation_mentions: null,
};

describe('fiche de facturation d’une structure', () => {
  it('à défaut de raison sociale et d’e-mail propres, prend le nom et l’e-mail de contact', () => {
    expect(destinataireStructure(lireStructurePayeuse(LIGNE))).toEqual({
      nom: 'Résidence Test', adresse: ['1 rue Fictive', '00000 Villetest'], email: 'contact@example.com',
    });
    const s = lireStructurePayeuse({ ...LIGNE, raison_sociale: 'Association Test', facturation_email: 'compta@example.com' });
    expect(destinataireStructure(s)).toMatchObject({ nom: 'Association Test', email: 'compta@example.com' });
  });

  it('exige l’adresse, contrôle le reste seulement s’il est saisi', () => {
    const f = lireStructurePayeuse(LIGNE).facturation;
    expect(validerFacturationStructure(f)).toEqual({});
    expect(Object.keys(validerFacturationStructure({ ...f, rue: ' ', codePostal: '', ville: '' }))).toEqual(['rue', 'codePostal', 'ville']);
    expect(Object.keys(validerFacturationStructure({ ...f, siret: '123', email: 'x', delai: '90', mentions: 'a'.repeat(301) })))
      .toEqual(['siret', 'email', 'delai', 'mentions']);
    expect(adresseStructureComplete(lireStructurePayeuse({ ...LIGNE, facturation_ville: null }))).toBe(false);
  });

  it('propose l’adresse déjà connue, sans remplacer une adresse de facturation saisie', () => {
    const vide = { ...LIGNE, facturation_rue: null, facturation_code_postal: null, facturation_ville: null };
    expect(saisieInitiale(lireStructurePayeuse({ ...vide, adresse: '3 rue Test, 00000 Villetest' }))).toMatchObject({ rue: '3 rue Test', codePostal: '00000', ville: 'Villetest' });
    expect(saisieInitiale(lireStructurePayeuse({ ...vide, adresse: '3 rue Test' }))).toMatchObject({ rue: '3 rue Test', codePostal: '', ville: '' });
    expect(saisieInitiale(lireStructurePayeuse({ ...LIGNE, adresse: '9 rue Autre, 11111 Ailleurs' })).rue).toBe('1 rue Fictive');
  });

  it('écrit NULL pour un champ vide, un SIRET sans espaces, et relit la même fiche', () => {
    const f = { ...lireStructurePayeuse(LIGNE).facturation, siret: '732 829 320 00074', delai: '45', mentions: ' Bon de commande 12 ' };
    const maj = facturationStructureVersMiseAJour(f);
    expect(maj).toMatchObject({ raison_sociale: null, siret: '73282932000074', facturation_delai_jours: 45, facturation_mentions: 'Bon de commande 12' });
    expect(lireStructurePayeuse({ ...LIGNE, ...maj }).facturation).toMatchObject({ delai: '45', raisonSociale: '' });
  });
});
