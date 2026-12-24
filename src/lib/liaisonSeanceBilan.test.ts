import { describe, expect, it } from 'vitest';
import { bilanDeLaSeance, dateSeanceDepuisRecherche, idSeanceDepuisRecherche, messageErreurLienBilan } from './liaisonSeanceBilan';

const ID = '0f8c2b4e-1a2b-4c3d-8e9f-0123456789ab';

describe('idSeanceDepuisRecherche', () => {
  it('lit un uuid dans ?seance=', () => {
    expect(idSeanceDepuisRecherche(`?seance=${ID}`)).toBe(ID);
  });
  it('ignore l\'absence, une valeur qui n\'est pas un uuid ou une injection', () => {
    expect(idSeanceDepuisRecherche('')).toBeNull();
    expect(idSeanceDepuisRecherche('?seance=abc')).toBeNull();
    expect(idSeanceDepuisRecherche('?seance=------------------------------------')).toBeNull();
    expect(idSeanceDepuisRecherche(`?seance=${ID},or(id.neq.0)`)).toBeNull();
  });
});

describe('dateSeanceDepuisRecherche', () => {
  it('date le bilan du jour de la séance, pas du jour de la saisie', () => {
    expect(dateSeanceDepuisRecherche('?seance=x&date=2026-12-18', '2026-12-22')).toBe('2026-12-18');
  });
  it('à venir, illisible ou absente : null', () => {
    for (const r of ['?date=2026-12-30', '?date=18/12/2026', '?seance=x', '']) expect(dateSeanceDepuisRecherche(r, '2026-12-22')).toBeNull();
  });
});

describe('bilanDeLaSeance', () => {
  const bilans = [{ id: 'b1', seanceId: ID }, { id: 'b2', seanceId: undefined }];
  it('retrouve le bilan déjà lié à la séance', () => {
    expect(bilanDeLaSeance(bilans, ID)).toBe('b1');
  });
  it('aucun bilan lié, ou pas de séance : null', () => {
    expect(bilanDeLaSeance(bilans, '11111111-1111-1111-1111-111111111111')).toBeNull();
    expect(bilanDeLaSeance(bilans, null)).toBeNull();
  });
});

describe('messageErreurLienBilan', () => {
  it('traduit les refus de la base', () => {
    expect(messageErreurLienBilan('duplicate key value violates unique constraint "bilans_seance_id_unique"')).toMatch(/déjà enregistré/);
    expect(messageErreurLienBilan('Séance du bilan introuvable pour ce bénéficiaire')).toMatch(/n'appartient pas/);
    expect(messageErreurLienBilan('autre erreur')).toBeNull();
  });
});
