import { describe, it, expect } from 'vitest';
import { rowToProgrammeModele } from './modelesProgrammeLecture';

const ligne = {
  id: 'm1', nom: 'Équilibre', objectif: 'Chutes', message_motivation: null, type: 'quotidien',
  created_at: '2026-12-01T10:00:00Z', objectif_seances_autonomes: 3,
  contenu: {
    seances: [
      { id: 's1', nom: 'A', description: null, exercices: [
        { id: 'e1', nom: 'Squat', categorie: 'equilibre', description: null, conseil_securite: 'Dos droit', series: 3, repetitions: 10, duree_secondes: null },
        { id: 'e2', nom: 'Marche', categorie: null, description: null, conseil_securite: null, series: null, repetitions: null, duree_secondes: 600 },
      ] },
      { id: 's2', nom: 'B', description: 'Douce', exercices: [] },
    ],
    planning: [{ jour: 'lundi', seance_id: 's1' }, { jour: 'lundi', seance_id: 's2' }],
  },
};

describe('rowToProgrammeModele', () => {
  it('reconstitue séances et exercices dans l’ordre du document', () => {
    const m = rowToProgrammeModele(ligne);
    expect(m).toMatchObject({ id: 'm1', nom: 'Équilibre', type: 'quotidien', objectifSeancesAutonomes: 3, messageMotivation: undefined });
    expect(m.seances.map(s => [s.nom, s.ordre, s.modeleId, s.description])).toEqual([['A', 1, 'm1', undefined], ['B', 2, 'm1', 'Douce']]);
    expect(m.seances[0].exercices.map(e => [e.nom, e.ordre, e.seanceId, e.series, e.dureeSecondes])).toEqual([
      ['Squat', 1, 's1', 3, undefined], ['Marche', 2, 's1', undefined, 600],
    ]);
    expect(m.seances[0].exercices[0].conseilSecurite).toBe('Dos droit');
  });

  it('garde deux séances le même jour, avec des identifiants de planning distincts', () => {
    const { planning } = rowToProgrammeModele(ligne);
    expect(planning.map(p => [p.jour, p.seanceId])).toEqual([['lundi', 's1'], ['lundi', 's2']]);
    expect(new Set(planning.map(p => p.id)).size).toBe(2);
  });

  it('un modèle vide ne casse pas l’écran', () => {
    expect(rowToProgrammeModele({ id: 'x', nom: 'Vide' })).toMatchObject({ seances: [], planning: [], type: 'domicile' });
  });
});
