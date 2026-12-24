import { describe, it, expect } from 'vitest';
import { prochainJour, semainePatient } from './semainePatient';

describe('semainePatient', () => {
  it('fait, prévu, libre ; un jour passé sans séance n’est jamais un reproche ; passe le changement d’année', () => {
    const s = semainePatient(new Set(['lundi', 'jeudi', 'samedi']), [
      { dateSeance: '2026-12-29', statut: 'partielle' },
      { dateSeance: '2026-12-30', statut: 'non_realisee' },
      { dateSeance: '2026-12-22', statut: 'terminee' },
    ], '2026-12-31');
    expect(s.map(j => j.date)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(s.map(j => j.etat)).toEqual(['libre', 'fait', 'libre', 'prevu', 'libre', 'prevu', 'libre']);
    expect(s.filter(j => j.aujourdhui).map(j => j.jour)).toEqual(['jeudi']);
  });
  it('prochain jour de séance, en repassant par lundi', () => {
    expect(prochainJour(new Set(['mardi', 'vendredi']), 'mercredi')).toBe('vendredi');
    expect(prochainJour(new Set(['mardi']), 'samedi')).toBe('mardi');
    expect(prochainJour(new Set(['mardi']), 'mardi')).toBe('mardi');
    expect(prochainJour(new Set(), 'mardi')).toBeNull();
  });
  it('le dimanche appartient à la semaine qui finit', () => {
    expect(semainePatient(new Set(), [], '2026-12-27')[0].date).toBe('2026-12-21');
  });
});
