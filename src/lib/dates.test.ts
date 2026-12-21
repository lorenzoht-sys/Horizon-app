import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { aujourdhui, ajouterMois, ajouterAns, instantLocal } from './dates';
import { calculerNouvelleDateFin, calculerDebutGeneration } from '../../api/_lib/renouvellementContrats';
import { prolongerDateFinUnAn } from '../utils/repriseContrat';

// La CI tourne en UTC : ces tests forcent le fuseau du navigateur ou du serveur. Node relit TZ à
// chaque changement de process.env.TZ.
describe.each(['Europe/Paris', 'America/Martinique', 'Pacific/Noumea', 'UTC'])('fuseau %s', fuseau => {
  let tzInitial: string | undefined;
  beforeAll(() => { tzInitial = process.env.TZ; process.env.TZ = fuseau; });
  afterAll(() => { if (tzInitial === undefined) delete process.env.TZ; else process.env.TZ = tzInitial; });

  it("aujourd'hui est la date de Paris, même entre minuit et 1 h ou 2 h", () => {
    expect(aujourdhui(new Date('2026-12-15T00:30:00+01:00'))).toBe('2026-12-15');
    expect(aujourdhui(new Date('2027-06-30T01:30:00+02:00'))).toBe('2027-06-30');
    expect(aujourdhui(new Date('2026-12-31T23:30:00+01:00'))).toBe('2026-12-31');
    expect(aujourdhui(new Date('2027-01-01T00:10:00+01:00'))).toBe('2027-01-01');
  });

  it('mois ajoutés sans déborder sur le mois suivant', () => {
    expect(ajouterMois('2026-11-30', 3)).toBe('2027-02-28');
    expect(ajouterMois('2027-11-30', 3)).toBe('2028-02-29');
    expect(ajouterMois('2027-01-31', 1)).toBe('2027-02-28');
    expect(ajouterMois('2026-12-15', 3)).toBe('2027-03-15');
    expect(ajouterMois('2026-10-31', 2)).toBe('2026-12-31');
    expect(ajouterMois('2027-03-31', -1)).toBe('2027-02-28');
    expect(ajouterMois('2027-01-15', -1)).toBe('2026-12-15');
  });

  it("un an plus tard : même jour, 29/02 ramené au 28/02", () => {
    expect(ajouterAns('2027-09-01', 1)).toBe('2028-09-01');
    expect(ajouterAns('2028-02-29', 1)).toBe('2029-02-28');
    expect(ajouterAns('2027-03-28', 1)).toBe('2028-03-28'); // jour du passage à l'heure d'été
  });

  it("écran, reprise et renouvellement automatique donnent la même échéance", () => {
    for (const d of ['2027-09-01', '2028-02-29', '2027-03-28', '2027-10-31', '2026-12-31']) {
      expect(prolongerDateFinUnAn(d)).toBe(ajouterAns(d, 1));
      expect(calculerNouvelleDateFin(d)).toBe(ajouterAns(d, 1));
    }
    expect(calculerDebutGeneration('2027-09-01', '2027-08-30')).toBe('2027-09-02');
    expect(calculerDebutGeneration('2027-12-31', '2027-08-30')).toBe('2028-01-01');
  });

  it("une séance s'affiche le jour et à l'heure enregistrés", () => {
    const d = instantLocal('2027-01-07', '10:00');
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 1, 7, 10, 0]);
    const e = instantLocal('2027-07-01', '08:30');
    expect([e.getDate(), e.getHours(), e.getMinutes()]).toEqual([1, 8, 30]);
  });
});
