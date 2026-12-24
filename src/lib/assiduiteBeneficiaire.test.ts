import { describe, it, expect } from 'vitest';
import type { RetourSeance, SeancePatientStat } from './suiviBeneficiaire';
import {
  labelBorg, labelBienEtre, labelBorgPraticien, retourDeLaSeance, couleurTaux, statsAssiduite,
} from './assiduiteBeneficiaire';

const NOW = new Date('2026-12-14T12:00:00Z');

function seance(dateSeance: string, nbRealises: number, nbTotal: number, commentairePatient: string | null = null): SeancePatientStat {
  return {
    id: dateSeance, seanceId: 's', programmeId: 'p', dateSeance, statut: 'terminee',
    commentairePatient, dureeMinutes: null, nbRealises, nbTotal, remarques: [], raison: null,
  };
}
const retour = (date: string, borgRpe: number, bienEtre: number): RetourSeance => ({ id: date, date, borgRpe, bienEtre });

describe('libellés', () => {
  it('Borg simplifié, avec repli sur la valeur', () => {
    expect(labelBorg(8)).toBe('Difficile');
    expect(labelBorg(7)).toBe('7');
  });
  it('bien-être, avec repli sur la valeur', () => {
    expect(labelBienEtre(1)).toBe('Très bien');
    expect(labelBienEtre(9)).toBe('9');
  });
  it('Borg praticien, avec repli', () => {
    expect(labelBorgPraticien(10)).toBe('Borg 10 — Très intense');
    expect(labelBorgPraticien(3)).toBe('Borg 3');
  });
});

describe('retourDeLaSeance', () => {
  it('rapproche une date seule et un horodatage du même jour', () => {
    const r = retour('2026-12-10', 6, 2);
    expect(retourDeLaSeance([retour('2026-12-09', 2, 1), r], { id: 's', dateSeance: '2026-12-10T08:30:00+00:00' })).toBe(r);
    expect(retourDeLaSeance([r], { id: 's', dateSeance: '2026-12-11' })).toBeUndefined();
    // Deux fois la même séance dans la journée : chacune son ressenti.
    const [un, deux] = ['s1', 's2'].map(id => ({ ...r, id: `r-${id}`, seancePatientId: id }));
    expect(retourDeLaSeance([deux, un], { id: 's1', dateSeance: '2026-12-10' })).toBe(un);
    expect(retourDeLaSeance([un], { id: 's2', dateSeance: '2026-12-10' })).toBeUndefined();
  });
});

describe('couleurTaux', () => {
  it('vert, orange, rouge', () => {
    expect(couleurTaux(70)).toBe('#16A34A');
    expect(couleurTaux(69)).toBe('#EA580C');
    expect(couleurTaux(50)).toBe('#EA580C');
    expect(couleurTaux(49)).toBe('#DC2626');
    expect(couleurTaux(null)).toBe('#DC2626');
  });
});

describe('statsAssiduite', () => {
  it('calcule les taux sur 30 et 14 jours et l’inactivité', () => {
    const stats = statsAssiduite([
      seance('2026-12-10', 4, 4),
      seance('2026-11-25', 1, 4),
      seance('2026-10-01', 0, 10),
    ], [], NOW);
    expect(stats.seances30).toBe(2);
    expect(stats.totalRealises30).toBe(5);
    expect(stats.totalEx30).toBe(8);
    expect(stats.taux30).toBe(63);
    expect(stats.taux14).toBe(100);
    expect(stats.joursInactivite).toBe(4);
  });
  it('taux null sans exercice prévu, inactivité null sans séance', () => {
    const vide = statsAssiduite([], [], NOW);
    expect(vide.taux30).toBeNull();
    expect(vide.taux14).toBeNull();
    expect(vide.joursInactivite).toBeNull();
    expect(statsAssiduite([seance('2026-12-10', 0, 0)], [], NOW).taux30).toBeNull();
  });
  it('repère une douleur dans les 5 dernières séances seulement', () => {
    const s = [
      seance('2026-12-13', 1, 1), seance('2026-12-12', 1, 1, 'J’ai eu MAL au genou'),
      seance('2026-12-11', 1, 1, 'douloureux'),
    ];
    expect(statsAssiduite(s, [], NOW).alerteDouleur?.date).toBe('2026-12-12');
    const anciennes = [1, 2, 3, 4, 5].map(i => seance(`2026-12-0${i}`, 1, 1)).concat(seance('2026-11-30', 1, 1, 'douleur'));
    expect(statsAssiduite(anciennes, [], NOW).alerteDouleur).toBeNull();
  });
  it('une séance notée « pas faite » ne compte pas comme faite, mais se voit ; sa douleur alerte', () => {
    const pasFaite: SeancePatientStat = { ...seance('2026-12-13', 0, 0), statut: 'non_realisee', raison: 'douleur' };
    const stats = statsAssiduite([pasFaite, seance('2026-12-04', 2, 2)], [], NOW);
    expect(stats).toMatchObject({ nbFaites: 1, nonFaites30: 1, seances30: 1, taux30: 100, joursInactivite: 10 });
    expect(stats.alerteDouleur).toEqual({ date: '2026-12-13', texte: 'séance pas faite à cause d’une douleur' });
  });
  it('alerte effort / bien-être sur les 3 derniers retours', () => {
    const effort = statsAssiduite([], [retour('2026-12-13', 8, 1), retour('2026-12-12', 10, 2), retour('2026-12-11', 8, 3)], NOW);
    expect(effort.alerteEffort).toBe(true);
    expect(effort.alerteBienEtre).toBe(false);
    const bienEtre = statsAssiduite([], [retour('2026-12-13', 2, 4), retour('2026-12-12', 2, 5), retour('2026-12-11', 2, 4)], NOW);
    expect(bienEtre.alerteEffort).toBe(false);
    expect(bienEtre.alerteBienEtre).toBe(true);
    expect(statsAssiduite([], [retour('2026-12-13', 10, 5), retour('2026-12-12', 10, 5)], NOW).alerteEffort).toBe(false);
  });
  it('trace les 20 derniers retours, du plus ancien au plus récent', () => {
    const retours = Array.from({ length: 25 }, (_, i) => retour(`2026-11-${String(30 - i).padStart(2, '0')}`, 2, 1));
    const { chartData } = statsAssiduite([], retours, NOW);
    expect(chartData).toHaveLength(20);
    expect(chartData[0].date).toBe('11 nov.');
    expect(chartData[19]).toEqual({ date: '30 nov.', Effort: 2, 'Bien-être': 1 });
  });
});
