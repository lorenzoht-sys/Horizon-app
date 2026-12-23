import { describe, expect, it } from 'vitest';
import type { TarifContrat } from '../types';
import { empreinteFacturation, facturesEnDouble, planRegroupement } from './facturesEnDouble';
import { lireLigneReleve } from './releveMois';
import { lireLigneSuivi } from './suiviSeances';

const ligne = (contrat: string, plus: Record<string, unknown> = {}) => lireLigneReleve({
  contrat_id: contrat, participant_id: 'p', reglement: 'facture', mode_facturation: 'seance', nb_seances: 1, montant_calcule: 50,
  facture_id: `f-${contrat}`, facture_statut: 'brouillon', facture_total_ht: 50, ...plus,
});
const seance = (id: string, contrat: string, date: string, etat = 'en_preparation') => lireLigneSuivi({
  seance_id: id, contrat_id: contrat, date, etat, participant_id: 'p', type: 'seance', heure_debut: '10:00',
});
const tarif = (contratId: string, prix: number, debut = '2026-01-01') =>
  ({ id: `t-${contratId}`, contratId, tarifSeance: prix, fraisDeplacement: 5, dateDebutValidite: debut }) as TarifContrat;
const contrats = [{ id: 'b', dateDebut: '2026-11-15', empreinte: 'x' }, { id: 'a', dateDebut: '2026-01-01', empreinte: 'x' }];

describe('facturesEnDouble', () => {
  it('deux brouillons Horizon pour la même personne', () => {
    expect(facturesEnDouble([ligne('a'), ligne('b'), ligne('c', { participant_id: 'q' })]).map(d => [d.participantId, d.lignes.length])).toEqual([['p', 2]]);
  });
  it('rien si l’une est déjà émise, facturée ailleurs ou supprimée', () => {
    expect(facturesEnDouble([ligne('a'), ligne('b', { facture_statut: 'validee' })])).toEqual([]);
    expect(facturesEnDouble([ligne('a'), ligne('b', { reglement: 'facture_externe', facture_id: null })])).toEqual([]);
    const supprimee = ligne('b');
    supprimee.facture!.ecartee = true;
    expect(facturesEnDouble([ligne('a'), supprimee])).toEqual([]);
  });
});

describe('planRegroupement', () => {
  const base = {
    lignes: [ligne('b'), ligne('a')], contrats,
    seances: [seance('1', 'a', '2026-11-03'), seance('2', 'b', '2026-11-17'), seance('3', 'b', '2026-11-24')],
    tarifs: new Map([['a', [tarif('a', 45)]], ['b', [tarif('b', 45, '2026-11-15')]]]),
  };
  it('tout va sur le contrat le plus ancien', () => {
    expect(planRegroupement(base)).toEqual({ versContrat: 'a', depuis: [{ contratId: 'b', seanceIds: ['2', '3'] }], nbSeances: 3 });
  });
  it('l’ancien tarif s’arrête avant : on prend l’autre contrat s’il convient, sinon refus', () => {
    const ancien = { ...tarif('a', 45), dateFinValidite: '2026-11-14' };
    expect(planRegroupement({ ...base, tarifs: new Map([['a', [ancien]], ['b', [tarif('b', 45)]]]) })).toMatchObject({ versContrat: 'b' });
    expect(planRegroupement({ ...base, tarifs: new Map([['a', [ancien]], ['b', [tarif('b', 45, '2026-11-15')]]]) })).toHaveProperty('erreur');
  });
  it('refuse si le montant changerait', () => {
    expect(planRegroupement({ ...base, tarifs: new Map([['a', [tarif('a', 45)]], ['b', [tarif('b', 50)]]]) })).toHaveProperty('erreur');
  });
  it('refuse si le payeur ou les réglages diffèrent', () => {
    expect(empreinteFacturation({ payeur_type: 'proche', facturer_bilans: null })).not.toBe(empreinteFacturation({ payeur_type: 'beneficiaire' }));
    expect(empreinteFacturation({ facturer_bilans: null })).toBe(empreinteFacturation({ facturer_bilans: false }));
    expect(planRegroupement({ ...base, contrats: [contrats[0], { ...contrats[1], empreinte: 'y' }] })).toHaveProperty('erreur');
  });
  it('refuse : même jour, forfait, facture modifiée, séances à confirmer', () => {
    expect(planRegroupement({ ...base, seances: [...base.seances, seance('4', 'b', '2026-11-03')] })).toHaveProperty('erreur');
    expect(planRegroupement({ ...base, lignes: [ligne('a'), ligne('b', { mode_facturation: 'forfait' })] })).toHaveProperty('erreur');
    expect(planRegroupement({ ...base, lignes: [ligne('a'), ligne('b', { seances_a_confirmer: 1 })] })).toHaveProperty('erreur');
    const modifiee = ligne('b');
    modifiee.facture!.modifiee = true;
    expect(planRegroupement({ ...base, lignes: [ligne('a'), modifiee] })).toHaveProperty('erreur');
  });
});
