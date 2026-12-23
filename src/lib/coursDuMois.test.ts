import { describe, expect, it } from 'vitest';
import { lireCoursDuMois, regrouperCours, resumeCours, texteCours } from './coursDuMois';

const cours = (id: string, plus: Record<string, unknown> = {}) => lireCoursDuMois({
  id, titre: 'Équilibre', date: '2026-12-08', heure_debut: '10:00:00', duree_minutes: 60, statut: 'realise', mode_facturation: 'individuel', structure_id: null, structures: null,
  participations_cours_collectifs: [{ participant_id: 'a', statut_presence: 'present' }, { participant_id: 'b', statut_presence: 'absent' }, { participant_id: 'c', statut_presence: 'excuse' }],
  ...plus,
});
const chezStructure = { mode_facturation: 'structure', structure_id: 's', structures: { nom: 'Résidence' } };

describe('regrouperCours', () => {
  it('la structure paie : un seul payeur, tous les cours réalisés par date, structures d’abord', () => {
    const { payeurs } = regrouperCours([cours('2', { ...chezStructure, date: '2026-12-15' }), cours('x'), cours('1', chezStructure)], '2026-12-23');
    expect(payeurs.map(p => p.cle)).toEqual(['s-s', 'p-a', 'p-b']);
    expect(payeurs[0].cours.map(c => c.id)).toEqual(['1', '2']);
    expect(resumeCours(payeurs[0])).toBe('2 cours · 2 h');
  });
  it('chacun paie : présent compté, absent à part, excusé ignoré', () => {
    const { payeurs } = regrouperCours([cours('1')], '2026-12-23');
    expect(payeurs.map(p => [p.participantId, p.cours.length, p.absences.length])).toEqual([['a', 1, 0], ['b', 0, 1]]);
  });
  it('annulé ignoré ; passé encore planifié à confirmer, pas celui d’aujourd’hui', () => {
    const r = regrouperCours([cours('an', { statut: 'annule' }), cours('p', { statut: 'planifie' }), cours('j', { statut: 'planifie', date: '2026-12-23' })], '2026-12-23');
    expect(r.payeurs).toEqual([]);
    expect(r.aConfirmer.map(c => c.id)).toEqual(['p']);
  });
});

describe('texteCours', () => {
  it('pour une structure : dates, durées et nombre de présents, sans identité', () => {
    const [p] = regrouperCours([cours('1', chezStructure)], '2026-12-23').payeurs;
    expect(texteCours(p, 'décembre 2026')).toBe("Cours collectifs d'activité physique adaptée, décembre 2026 : 1 cours · 1 h\nÉquilibre, le 08/12/2026 (1 h) : 1 présent");
  });
  it('pour un participant : ses absences sont signalées', () => {
    const b = regrouperCours([cours('1')], '2026-12-23').payeurs[1];
    expect(resumeCours(b)).toBe('1 absence');
    expect(texteCours(b, 'décembre 2026')).toMatch(/Équilibre, le 08\/12\/2026 \(1 h\) : absence$/);
  });
});
