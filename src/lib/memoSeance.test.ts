import { describe, it, expect } from 'vitest';
import type { Seance } from '../types';
import { memosDuBeneficiaire, noteDicteeAVoir, notesApresReport } from './memoSeance';

const seance = (id: string, date: string, plus: Partial<Seance> = {}): Seance => ({
  id, participantId: 'p1', date, heureDebut: '10:00', heureFin: '11:00', dureeMinutes: 60, type: 'seance', statut: 'planifiee', adresse: '', ...plus,
});

describe('notesApresReport', () => {
  it('garde la note et remplace l’ancienne trace', () => {
    expect(notesApresReport({ date: '2026-12-30', notes: undefined })).toBe('Reportée depuis le 30 déc. 2026');
    expect(notesApresReport({ date: '2026-12-30', notes: 'Fatigue\nReportée depuis le 23 déc. 2026' })).toBe('Fatigue\nReportée depuis le 30 déc. 2026');
  });
});

describe('memosDuBeneficiaire', () => {
  it('ne prend que cette personne et les vrais mémos, du plus récent au plus ancien', () => {
    const memos = memosDuBeneficiaire([
      seance('vide', '2026-12-01'),
      seance('trace', '2026-12-02', { notes: 'Reportée depuis le 1 déc. 2026' }),
      seance('ancien', '2026-12-03', { notes: 'Fatigue', statut: 'realisee' }),
      seance('autre', '2026-12-04', { notes: 'Une autre personne', participantId: 'p2' }),
      seance('recent', '2026-12-10', { objectif: 'Équilibre' }),
      seance('affichee', '2026-12-11', { notes: 'Déjà à l’écran' }),
    ], 'p1', 'affichee');
    expect(memos.map(m => m.seanceId)).toEqual(['recent', 'ancien']);
  });

  it('retrouve le mémo resté sur une séance reportée, sans le montrer deux fois s’il a suivi', () => {
    const reportee = seance('r', '2026-12-10', { notes: 'Fatigue', statut: 'reportee' });
    const perdue = seance('n', '2026-12-12', { notes: 'Reportée depuis le 10 déc. 2026' });
    const suivie = seance('n', '2026-12-12', { notes: 'Fatigue\nReportée depuis le 10 déc. 2026' });
    expect(memosDuBeneficiaire([reportee, perdue], 'p1').map(m => m.seanceId)).toEqual(['r']);
    expect(memosDuBeneficiaire([reportee, suivie], 'p1').map(m => m.seanceId)).toEqual(['n']);
    // Le mémo qui a suivi est celui déjà affiché : l'ancien ne réapparaît pas.
    expect(memosDuBeneficiaire([reportee, suivie], 'p1', 'n')).toEqual([]);
  });
});

describe('noteDicteeAVoir', () => {
  const cr = (dateSeance: string, prochaineSeanceNotes: string | null) => ({ dateSeance, prochaineSeanceNotes });
  const prochaine = seance('s', '2026-12-20');

  it('rappelle la note du dernier compte rendu', () => {
    expect(noteDicteeAVoir([cr('2026-12-06', 'Vieille'), cr('2026-12-13', ' Refaire le TUG ')], prochaine, [prochaine])).toEqual({ date: '2026-12-13', texte: 'Refaire le TUG' });
  });

  it('se tait si un compte rendu plus récent ne laisse pas de note', () => {
    expect(noteDicteeAVoir([cr('2026-12-13', null), cr('2026-12-06', 'Vieille')], prochaine, [])).toBeNull();
  });

  it('se tait si une séance a eu lieu depuis, pas si elle a été annulée', () => {
    const notes = [cr('2026-12-06', 'Refaire le TUG')];
    expect(noteDicteeAVoir(notes, prochaine, [seance('x', '2026-12-13', { statut: 'realisee' })])).toBeNull();
    expect(noteDicteeAVoir(notes, prochaine, [seance('x', '2026-12-13', { statut: 'annulee' })])).not.toBeNull();
  });

  it('dictée le jour même, la note est pour la séance suivante', () => {
    expect(noteDicteeAVoir([cr('2026-12-20', 'Pour la suite')], prochaine, [])).toBeNull();
    expect(noteDicteeAVoir([cr('2026-12-20', 'Pour la suite')], seance('t', '2026-12-27'), [prochaine])).not.toBeNull();
  });
});
