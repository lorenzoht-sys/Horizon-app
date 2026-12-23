import { describe, expect, it } from 'vitest';
import type { EvenementAgenda, Seance } from '../types';
import { dateDeReport, estAbsence, evenementsAbsence, joursAbsence, joursEntre, periodesAbsence, seancesPendant } from './absences';

const avecId = (liste: Omit<EvenementAgenda, 'id'>[]): EvenementAgenda[] => liste.map(e => ({ ...e, id: `${e.date}-${e.titre}` }));
const reunion: EvenementAgenda = { id: 'r', type: 'reunion', titre: 'Équipe', date: '2027-02-02', heureDebut: '09:00', heureFin: '10:00', couleur: '#000000' };

describe('absences', () => {
  it('jours de la période, changement de mois compris', () => {
    expect(joursEntre('2027-01-30', '2027-02-02')).toEqual(['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02']);
    expect(joursEntre('2027-02-02', '2027-02-02')).toHaveLength(1);
  });

  it('période à l’envers, vide ou démesurée : rien', () => {
    expect(joursEntre('2027-02-02', '2027-02-01')).toEqual([]);
    expect(joursEntre('', '2027-02-01')).toEqual([]);
    expect(joursEntre('2027-01-01', '2028-01-01')).toEqual([]);
  });

  it('un jour déjà déclaré absent n’est pas créé deux fois', () => {
    const existants = avecId(evenementsAbsence(['2027-02-01'], 'Congés', []));
    expect(evenementsAbsence(['2027-02-01', '2027-02-02'], 'Formation', existants).map(e => e.date)).toEqual(['2027-02-02']);
  });

  it('regroupe les jours qui se suivent avec le même motif, ignore les autres événements', () => {
    const conges = avecId(evenementsAbsence(['2027-02-01', '2027-02-02', '2027-02-05'], 'Congés', []));
    const formation = avecId(evenementsAbsence(['2027-02-03'], 'Formation', []));
    expect(periodesAbsence([...formation, reunion, ...conges]).map(p => p.map(e => e.date))).toEqual([['2027-02-01', '2027-02-02'], ['2027-02-03'], ['2027-02-05']]);
    expect(estAbsence(reunion)).toBe(false);
    expect(joursAbsence([reunion, ...formation])).toEqual(new Map([['2027-02-03', 'Formation']]));
  });

  it('seules les séances planifiées de la période sont concernées', () => {
    const s = (id: string, date: string, statut: Seance['statut']): Seance =>
      ({ id, participantId: 'p', date, heureDebut: '10:00', heureFin: '10:45', dureeMinutes: 45, type: 'seance', statut, adresse: '' });
    const seances = [s('b', '2027-02-02', 'planifiee'), s('a', '2027-02-01', 'planifiee'), s('c', '2027-02-02', 'realisee'), s('d', '2027-02-04', 'planifiee')];
    expect(seancesPendant(['2027-02-01', '2027-02-02'], seances).map(x => x.id)).toEqual(['a', 'b']);
  });

  it('report : après l’absence, un jour où la personne n’a pas déjà de séance', () => {
    const s = (id: string, date: string, plus: Partial<Seance> = {}): Seance =>
      ({ id, participantId: 'p', contratId: 'c', date, heureDebut: '10:00', heureFin: '10:45', dureeMinutes: 45, type: 'seance', statut: 'planifiee', adresse: '', ...plus });
    const seances = [s('a', '2027-02-02'), s('b', '2027-02-06'), s('x', '2027-02-07', { statut: 'annulee' })];
    expect(dateDeReport(seances[0], '2027-02-05', seances, new Set())).toBe('2027-02-07');
    expect(dateDeReport(seances[0], '2027-02-05', seances, new Set(['2027-02-07']))).toBe('2027-02-08');
  });
});
