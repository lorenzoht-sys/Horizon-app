import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { genererDatesSeances, calculerDateFinParFrequence, ajouterJoursCalendaires } from './horaires';

// Incident du 28/11/2026 (retour de Pierre) : une série du jeudi créée en hiver
// passait au mercredi de fin mars à fin octobre (heure d'été), une série du
// lundi passait au dimanche. Invisible en CI (fuseau UTC) : ces tests forcent
// le fuseau du navigateur des praticiens. Node relit TZ à chaque changement.
const JOURS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'] as const;
const jourDe = (d: string) => JOURS[new Date(`${d}T12:00:00Z`).getUTCDay()];

describe.each(['Europe/Paris', 'America/New_York', 'Pacific/Auckland', 'UTC'])('dates calendaires, fuseau %s', fuseau => {
  let tzInitial: string | undefined;
  beforeAll(() => { tzInitial = process.env.TZ; process.env.TZ = fuseau; });
  afterAll(() => { if (tzInitial === undefined) delete process.env.TZ; else process.env.TZ = tzInitial; });

  it('une série du jeudi reste le jeudi sur un an, heure d’été et changement d’année compris', () => {
    const dates = genererDatesSeances('2026-12-03', '2027-12-31', 'jeu');
    expect(dates).toHaveLength(57);
    expect(dates.every(d => jourDe(d) === 'jeu')).toBe(true);
    expect(dates).toContain('2027-01-07');
    expect(dates).toContain('2027-04-01'); // première semaine d'heure d'été (bascule le 28/03/2027)
    expect(dates).toContain('2027-10-28'); // retour à l'heure d'hiver (31/10/2027)
  });

  it('une série du lundi ne passe jamais au dimanche', () => {
    const dates = genererDatesSeances('2026-12-07', '2027-06-30', 'lun');
    expect(dates.every(d => jourDe(d) === 'lun')).toBe(true);
    expect(dates).toContain('2027-03-29');
  });

  it('plusieurs jours, toutes les deux semaines, à cheval sur l’heure d’été', () => {
    const dates = genererDatesSeances('2027-03-01', '2027-04-30', ['mar', 'ven'], 'deux_semaines');
    expect(dates).toEqual([
      '2027-03-02', '2027-03-05', '2027-03-16', '2027-03-19',
      '2027-03-30', '2027-04-02', '2027-04-13', '2027-04-16', '2027-04-27', '2027-04-30',
    ]);
  });

  it('date de fin calculée sans jour perdu', () => {
    // 20 séances à 1/semaine depuis le jeudi 03/12/2026 : fin le mercredi 21/04/2027.
    expect(calculerDateFinParFrequence('2026-12-03', 1, 20)).toBe('2027-04-21');
  });

  it('ajouterJoursCalendaires traverse fin de mois, années bissextiles et heure d’été', () => {
    expect(ajouterJoursCalendaires('2027-03-27', 2)).toBe('2027-03-29');
    expect(ajouterJoursCalendaires('2027-12-31', 1)).toBe('2028-01-01');
    expect(ajouterJoursCalendaires('2028-02-28', 1)).toBe('2028-02-29');
  });
});
