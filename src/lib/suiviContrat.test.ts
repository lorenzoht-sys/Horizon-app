import { describe, expect, it } from 'vitest';
import type { Contrat, Seance } from '../types';
import { agendaIncomplet, suiviContrat } from './suiviContrat';

const contrat = (c: Partial<Contrat> = {}) => ({
  id: 'c1', participantId: 'p1', statut: 'actif', dateDebut: '2026-10-05', dateFin: '2027-10-04',
  joursFixe: ['lun'], dureesSeances: [60], heureDebut: '08:00', dureeMinutes: 60, nbSeancesSemaine: 1, periodicite: 'semaine', ...c,
}) as Contrat;
const seance = (date: string, s: Partial<Seance> = {}) => ({
  id: date, contratId: 'c1', participantId: 'p1', date, heureDebut: '10:00', heureFin: '11:00', dureeMinutes: 60, type: 'seance', statut: 'realisee', ...s,
}) as Seance;
const MARDIS = ['2026-11-24', '2026-12-01', '2026-12-08', '2026-12-15'];

describe('suiviContrat', () => {
  it('tout ce qui est placé est fait, mais le contrat court encore : pas 100 %', () => {
    const s = suiviContrat(contrat(), MARDIS.map(d => seance(d)), '2026-12-23');
    expect(s.tempsEcoule).toBe(22);
    expect(agendaIncomplet(s)).toBe(true);
    // Rythme lu dans l'agenda (mardi 10 h), pas celui saisi à la création (lundi 8 h).
    expect(s.aPlacer[0]).toMatchObject({ date: '2026-12-29', heureDebut: '10:00' });
    expect(s.aPlacer.at(-1)?.date).toBe('2027-09-28');
  });
  it('agenda rempli jusqu’au bout : rien à placer', () => {
    const s = suiviContrat(contrat({ dateFin: '2026-12-31' }), [...MARDIS, '2026-12-22', '2026-12-29'].map(d => seance(d, { statut: 'planifiee' })), '2026-12-23');
    expect(s).toMatchObject({ aConfirmer: 5, aVenir: 1, aPlacer: [] });
    expect(agendaIncomplet(s)).toBe(false);
  });
  it('trou au milieu ou séance annulée : un choix, jamais proposé à nouveau', () => {
    const s = suiviContrat(contrat({ dateFin: '2027-01-08' }), [...MARDIS.map(d => seance(d)), seance('2027-01-05', { statut: 'annulee' })], '2026-12-23');
    expect(s.aPlacer).toEqual([]);
  });
  it('contrat en pause ou terminé, ou sans jours ni séances : rien à placer', () => {
    for (const statut of ['suspendu', 'termine'] as const) expect(suiviContrat(contrat({ statut }), [], '2026-12-23').aPlacer).toEqual([]);
    expect(suiviContrat(contrat({ joursFixe: [] }), [], '2026-12-23').aPlacer).toEqual([]);
  });
  it('les séances d’un autre contrat ne comptent pas', () => {
    expect(suiviContrat(contrat(), [seance('2026-12-29', { contratId: 'c2', statut: 'planifiee' })], '2026-12-23').aVenir).toBe(0);
  });
});
