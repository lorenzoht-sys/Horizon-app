import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FERIES_NATIONAUX, ferieChome, jourFerie, lireReglagesFeries, TERRITOIRES } from './joursFeries';

describe('jourFerie', () => {
  it('fêtes fixes', () => {
    expect(jourFerie('2026-12-25')).toBe('Noël');
    expect(jourFerie('2027-01-01')).toBe('Jour de l’An');
    expect(jourFerie('2026-12-24')).toBeNull();
  });

  it.each([
    ['2024-04-01', '2024-05-09', '2024-05-20'],
    ['2026-04-06', '2026-05-14', '2026-05-25'],
    ['2027-03-29', '2027-05-06', '2027-05-17'],
    ['2038-04-26', '2038-06-03', '2038-06-14'],
  ])('fêtes mobiles autour de Pâques : %s', (lundi, ascension, pentecote) => {
    expect(jourFerie(lundi)).toBe('Lundi de Pâques');
    expect(jourFerie(ascension)).toBe('Ascension');
    expect(jourFerie(pentecote)).toBe('Lundi de Pentecôte');
  });

  it.each([
    ['alsace_moselle', '2027-03-26', 'Vendredi saint'], ['alsace_moselle', '2027-12-26', 'Saint-Étienne'],
    ['martinique', '2027-05-22', 'Abolition de l’esclavage'], ['reunion', '2027-12-20', 'Abolition de l’esclavage'],
  ])('jour local : %s, %s', (territoire, date, nom) => {
    expect(jourFerie(date, territoire)).toBe(nom);
    expect(jourFerie(date)).toBeNull();
  });

  it('jours non travaillés : seulement ceux que le praticien a décochés, sur son territoire', () => {
    const r = lireReglagesFeries({ feries_territoire: 'guyane', feries_non_travailles: ['noel', 'abolition'] });
    expect(['2026-12-25', '2027-06-10'].map(d => ferieChome(d, r))).toEqual([true, true]);
    expect(['2026-11-11', '2027-05-22', '2026-12-24'].map(d => ferieChome(d, r))).toEqual([false, false, false]);
  });

  it('réglage absent ou inconnu : rien ne change', () => {
    for (const ligne of [null, {}, { feries_territoire: 'x', feries_non_travailles: null }]) {
      expect(lireReglagesFeries(ligne)).toEqual({ territoire: null, nonTravailles: [] });
    }
  });

  it('les identifiants sont ceux que la base accepte', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261229100000_heures_par_jour_et_feries.sql', import.meta.url), 'utf8');
    for (const id of [...FERIES_NATIONAUX, ...TERRITOIRES, ...TERRITOIRES.flatMap(t => t.jours)].map(x => x.id)) expect(sql).toContain(`'${id}'`);
  });

  it('onze jours fériés dans une année', () => {
    const jours = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
    expect(jours.filter(d => jourFerie(d))).toHaveLength(11);
  });
});
