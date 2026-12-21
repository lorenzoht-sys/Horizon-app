import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import {
  moisLocal, jourLocal, moisDecale, ajouterMois, dernierJourDuMois,
  jourMoisAnnee, jourMoisAnneeSouple, jourMoisAbregeAnnee, jourMoisAbrege, jourSemaineMoisAbrege,
} from './dates';

// Fuseau des praticiens forcé (Node relit TZ à chaque affectation, même patron
// que src/utils/horaires.fuseau.test.ts) : la CI tourne en UTC, où un jour
// local et un jour UTC se confondent et où ces tests ne prouveraient rien.
let tzInitial: string | undefined;
beforeAll(() => { tzInitial = process.env.TZ; process.env.TZ = 'Europe/Paris'; });
afterAll(() => { if (tzInitial === undefined) delete process.env.TZ; else process.env.TZ = tzInitial; });
afterEach(() => { vi.useRealTimers(); });

/** « Maintenant » figé à un instant UTC précis, lu ensuite à l'heure locale de Paris. */
function maintenantA(isoUtc: string): Date {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(isoUtc));
  return new Date();
}

describe('jourLocal et moisLocal (heure locale, Europe/Paris)', () => {
  it('00 h 30 l’hiver à Paris : le jour local, pas la veille UTC', () => {
    const d = maintenantA('2026-01-14T23:30:00Z'); // 15/01 00 h 30 à Paris (UTC+1)
    expect(d.toISOString().slice(0, 10)).toBe('2026-01-14');
    expect(jourLocal(d)).toBe('2026-01-15');
    expect(moisLocal(d)).toBe('2026-01');
  });

  it('01 h 30 l’été à Paris : le jour local, pas la veille UTC', () => {
    const d = maintenantA('2026-07-14T23:30:00Z'); // 15/07 01 h 30 à Paris (UTC+2)
    expect(jourLocal(d)).toBe('2026-07-15');
  });

  it('31 décembre 23 h 30 : reste au 31 décembre de l’année en cours', () => {
    const d = maintenantA('2026-12-31T22:30:00Z');
    expect(jourLocal(d)).toBe('2026-12-31');
    expect(moisLocal(d)).toBe('2026-12');
  });

  it('1er janvier 00 h 30 : change bien d’année alors que l’UTC est encore au 31 décembre', () => {
    const d = maintenantA('2026-12-31T23:30:00Z');
    expect(jourLocal(d)).toBe('2027-01-01');
    expect(moisLocal(d)).toBe('2027-01');
  });

  it('29 février d’une année bissextile', () => {
    expect(jourLocal(maintenantA('2028-02-28T23:30:00Z'))).toBe('2028-02-29');
    expect(jourLocal(new Date(2028, 1, 29, 0, 30))).toBe('2028-02-29');
  });

  it('jours de changement d’heure (29/03/2026 et 25/10/2026) : toute la journée reste le même jour', () => {
    // Minuit local en UTC, durée de la journée (23 h au printemps, 25 h à l'automne), lendemain.
    const cas = [
      ['2026-03-29', '2026-03-28T23:00:00Z', 23, '2026-03-30', '2026-03-28'],
      ['2026-10-25', '2026-10-24T22:00:00Z', 25, '2026-10-26', '2026-10-24'],
    ] as const;
    for (const [jour, minuitUtc, heures, lendemain, veille] of cas) {
      const debut = Date.parse(minuitUtc);
      for (let k = 0; k < heures * 2; k++) {
        expect(jourLocal(new Date(debut + k * 30 * 60_000))).toBe(jour);
      }
      expect(jourLocal(new Date(debut + heures * 3_600_000))).toBe(lendemain);
      expect(jourLocal(new Date(debut - 1))).toBe(veille);
    }
  });

  it('complète mois et jour sur deux chiffres', () => {
    expect(jourLocal(new Date(2026, 0, 5, 12))).toBe('2026-01-05');
    expect(moisLocal(new Date(2026, 8, 1))).toBe('2026-09');
  });
});

describe('moisDecale et ajouterMois (calendrier pur)', () => {
  it('décale un mois AAAA-MM, années comprises', () => {
    expect(moisDecale('2026-10', 1)).toBe('2026-11');
    expect(moisDecale('2026-12', 1)).toBe('2027-01');
    expect(moisDecale('2026-01', -1)).toBe('2025-12');
    expect(moisDecale('2026-03', -14)).toBe('2025-01');
    expect(moisDecale('2026-10', 0)).toBe('2026-10');
  });

  it('ajouterMois renvoie toujours le 1er du mois', () => {
    expect(ajouterMois('2026-12-01', 1)).toBe('2027-01-01');
    expect(ajouterMois('2026-01-01', -1)).toBe('2025-12-01');
  });

  it('depuis le 31 janvier : le quantième est ignoré, on obtient le 1er février (comportement d’origine conservé)', () => {
    expect(ajouterMois('2026-01-31', 1)).toBe('2026-02-01');
    expect(moisDecale('2026-01-31', 1)).toBe('2026-02');
  });

  it('ne dépend ni du fuseau ni de l’heure courante', () => {
    maintenantA('2026-12-31T23:30:00Z');
    expect(ajouterMois('2026-12-01', 0)).toBe('2026-12-01');
  });
});

describe('dernierJourDuMois', () => {
  it.each([
    [2026, 1, 31], [2026, 2, 28], [2028, 2, 29], [2100, 2, 28], [2000, 2, 29],
    [2026, 3, 31], [2026, 4, 30], [2026, 10, 31], [2026, 12, 31],
  ])('%i-%i : %i jours', (annee, mois, jours) => {
    expect(dernierJourDuMois(annee, mois)).toBe(jours);
  });
});

describe('libellés français (jour lu à midi local)', () => {
  it('formats exacts', () => {
    expect(jourMoisAnnee('2026-03-05')).toBe('5 mars 2026');
    expect(jourMoisAbregeAnnee('2026-01-12')).toBe('12 janv. 2026');
    expect(jourMoisAbrege('2026-01-12')).toBe('12 janv.');
    expect(jourSemaineMoisAbrege('2026-01-12')).toBe('lun. 12 janv.');
  });

  it('jourMoisAnneeSouple accepte un jour ou un horodatage', () => {
    expect(jourMoisAnneeSouple('2026-03-05')).toBe('5 mars 2026');
    // 23 h 30 UTC le 4 = 00 h 30 le 5 à Paris : l'horodatage est lu tel quel.
    expect(jourMoisAnneeSouple('2026-03-04T23:30:00Z')).toBe('5 mars 2026');
  });

  it('le jour affiché ne bascule pas les jours de changement d’heure ni le 29 février', () => {
    expect(jourMoisAnnee('2026-03-29')).toBe('29 mars 2026');
    expect(jourMoisAnnee('2026-10-25')).toBe('25 octobre 2026');
    expect(jourMoisAnnee('2028-02-29')).toBe('29 février 2028');
    expect(jourSemaineMoisAbrege('2026-12-31')).toBe('jeu. 31 déc.');
  });
});

// Remarque de relecture (2026-12-21) : à Paris, un jour seul lu à minuit UTC
// tombe à 01 h, le même jour, donc retirer le suffixe 'T12:00' ne ferait
// rougir aucun test ci-dessus. Sous un fuseau négatif, minuit UTC est la
// veille : ce bloc verrouille le suffixe des libellés.
describe('libellés sous un fuseau négatif (America/New_York)', () => {
  let tzAvant: string | undefined;
  beforeAll(() => { tzAvant = process.env.TZ; process.env.TZ = 'America/New_York'; });
  afterAll(() => { if (tzAvant === undefined) delete process.env.TZ; else process.env.TZ = tzAvant; });

  it('le jour affiché reste celui de la chaîne, pas la veille', () => {
    expect(jourMoisAnnee('2026-03-01')).toBe('1 mars 2026');
    expect(jourMoisAnneeSouple('2026-03-01')).toBe('1 mars 2026');
    expect(jourMoisAbregeAnnee('2026-01-01')).toBe('1 janv. 2026');
    expect(jourMoisAbrege('2026-01-01')).toBe('1 janv.');
    expect(jourSemaineMoisAbrege('2026-01-01')).toBe('jeu. 1 janv.');
  });
});
