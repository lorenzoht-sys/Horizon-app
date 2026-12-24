import { describe, it, expect } from 'vitest';
import { changementsFiche, reprendreFiche } from './brouillonFiche';

const FICHE = { nom: 'Martin', telephone: '0600000001', taille: 170, anamnese: { autonomie: { gir: 4 }, cognition: {} } };
// Le formulaire complète la fiche avec des valeurs vides : cela ne compte pas comme un changement.
const OUVERT = { ...FICHE, email: '', anamnese: { ...FICHE.anamnese, contreIndications: null } };
const relu = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

describe('brouillon de la fiche bénéficiaire', () => {
  it('ouvrir la fiche sans rien changer ne garde rien', () => {
    expect(changementsFiche(OUVERT, { ...OUVERT }, FICHE)).toBeNull();
  });

  it('ne garde que les champs changés, rubrique par rubrique dans l’anamnèse', () => {
    const b = changementsFiche(OUVERT, { ...OUVERT, email: 'a@b.fr', anamnese: { ...OUVERT.anamnese, cognition: { plainte: true } } }, FICHE);
    expect(b).toEqual({
      data: { email: 'a@b.fr', 'anamnese.cognition': { plainte: true } },
      base: { email: null, 'anamnese.cognition': {} },
    });
  });

  it('reprend la saisie sans revenir sur ce qui a été changé ailleurs entre-temps', () => {
    const b = relu(changementsFiche(OUVERT, { ...OUVERT, telephone: '0611111111', email: 'a@b.fr' }, FICHE)!);
    const r = reprendreFiche(b, { ...FICHE, telephone: '0699999999', nom: 'Martin-Roy' })!;
    expect(r.valeurs).toEqual({ email: 'a@b.fr' });
    expect(r.ecartes).toBe(1);
    expect(reprendreFiche({ data: { telephone: 'x' }, base: { telephone: 'ancien' } }, FICHE)).toBeNull();
  });

  it('une rubrique reprise ne remplace pas les autres rubriques de l’anamnèse', () => {
    const b = relu(changementsFiche(OUVERT, { ...OUVERT, anamnese: { ...OUVERT.anamnese, cognition: { plainte: true } } }, FICHE)!);
    const fiche = { ...FICHE, anamnese: { ...FICHE.anamnese, autonomie: { gir: 2 } } };
    expect(reprendreFiche(b, fiche)!.valeurs.anamnese).toEqual({ autonomie: { gir: 2 }, cognition: { plainte: true } });
  });

  it('un champ vidé reste vidé', () => {
    const b = relu(changementsFiche(OUVERT, { ...OUVERT, taille: undefined }, FICHE)!);
    const { valeurs } = reprendreFiche(b, FICHE)!;
    expect({ ...FICHE, ...valeurs }.taille).toBeUndefined();
    expect('taille' in valeurs).toBe(true);
  });

  it('un champ déjà repris reste gardé même s’il n’a pas rebougé', () => {
    const repris = { ...OUVERT, email: 'a@b.fr' };
    expect(changementsFiche(repris, repris, FICHE, ['email'])?.data).toEqual({ email: 'a@b.fr' });
  });

  it('nouveau bénéficiaire : tout ce qui est saisi est repris', () => {
    const b = relu(changementsFiche({ nom: '', prenom: '' }, { nom: 'Roy', prenom: '' }, {})!);
    expect(reprendreFiche(b, {})!.valeurs).toEqual({ nom: 'Roy' });
  });
});
