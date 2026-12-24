import { describe, it, expect } from 'vitest';
import { douleurAVoir, douleurDeLaSeance, parleDeDouleur } from './douleurSignalee';

describe('parleDeDouleur', () => {
  it.each([
    'Douleur au genou', 'DOULOUREUX en fin de série', "J'ai eu mal", 'j’ai mal au dos', 'Ça me fait un peu mal', 'mal à l’épaule',
    'Pas fini, douleur au genou', 'Plus de douleur que la dernière fois', 'Pas mal, mais une douleur à la hanche', 'Ça m\'a fait mal',
  ])('oui : %s', t => expect(parleDeDouleur(t)).toBe(true));
  it.each([
    'Séance normale', 'Pas mal du tout', 'Pas de douleur', 'Aucune douleur', 'Sans douleur cette fois', "Je n'ai pas eu mal",
    "J'ai mal dormi", 'Un peu difficile', 'Maladroit au début', '', null, undefined,
  ])('non : %s', t => expect(parleDeDouleur(t)).toBe(false));
});

describe('douleurDeLaSeance', () => {
  const s = { dateSeance: '2026-12-20', raison: null, commentairePatient: null, remarques: [] };
  it('rien à signaler', () => expect(douleurDeLaSeance({ ...s, commentairePatient: 'Bien' })).toBeNull());
  it('nomme l’exercice, puis le mot de la séance', () => {
    expect(douleurDeLaSeance({
      ...s, commentairePatient: 'Mal au dos ensuite',
      remarques: [{ exercice: 'Lever de chaise', realise: false, raison: null, texte: 'douleur genou' }, { exercice: 'Marche', realise: true, raison: null, texte: 'facile' }],
    })).toEqual({ date: '2026-12-20', texte: 'Lever de chaise : «\u00a0douleur genou\u00a0» · «\u00a0Mal au dos ensuite\u00a0»' });
  });
  it('« J’ai mal » en passant un exercice suffit, sans un mot écrit', () => {
    expect(douleurDeLaSeance({ ...s, remarques: [
      { exercice: 'Squat', realise: false, raison: 'douleur', texte: '' }, { exercice: 'Marche', realise: false, raison: 'pas_le_temps', texte: '' },
    ] })?.texte).toBe('Squat : passé à cause d’une douleur');
  });
});

describe('douleurAVoir', () => {
  const d = (date: string) => ({ date, texte: date });
  it('la plus récente, tant qu’aucune séance n’a eu lieu depuis', () => {
    expect(douleurAVoir([d('2026-12-18'), d('2026-12-20')], [{ date: '2026-12-10', statut: 'realisee' }, { date: '2026-12-21', statut: 'planifiee' }])?.date).toBe('2026-12-20');
    expect(douleurAVoir([d('2026-12-20')], [])?.date).toBe('2026-12-20');
  });
  it('s’efface après la séance suivante ; le même jour, elle reste', () => {
    expect(douleurAVoir([d('2026-12-20')], [{ date: '2026-12-21', statut: 'realisee' }])).toBeNull();
    expect(douleurAVoir([d('2026-12-20')], [{ date: '2026-12-20', statut: 'realisee' }])).not.toBeNull();
  });
});
