import { describe, it, expect } from 'vitest';
import { etapesDebutSuivi } from './etapesDebutSuivi';

const p = { dateCreation: '2026-12-22', aujourdhui: '2026-12-22', bilans: 0, contrats: 0, programmes: 0 };

describe('etapesDebutSuivi', () => {
  it('nouvelle fiche : le bilan initial d’abord', () => expect(etapesDebutSuivi(p)?.prochaine).toBe('bilan'));
  it('avance avec les données, dans n’importe quel ordre', () => {
    expect(etapesDebutSuivi({ ...p, bilans: 1 })?.prochaine).toBe('contrat');
    expect(etapesDebutSuivi({ ...p, bilans: 1, contrats: 1 })?.prochaine).toBe('programme');
    expect(etapesDebutSuivi({ ...p, contrats: 1, programmes: 1 })).toEqual({
      prochaine: 'bilan',
      etapes: [{ id: 'bilan', faite: false }, { id: 'contrat', faite: true }, { id: 'programme', faite: true }],
    });
  });
  it('disparaît quand tout est fait, après 30 jours, ou une fois archivée', () => {
    expect(etapesDebutSuivi({ ...p, bilans: 1, contrats: 1, programmes: 1 })).toBeNull();
    expect(etapesDebutSuivi({ ...p, dateCreation: '2026-11-22' })).not.toBeNull();
    expect(etapesDebutSuivi({ ...p, dateCreation: '2026-11-21' })).toBeNull();
    expect(etapesDebutSuivi({ ...p, archive: true })).toBeNull();
    expect(etapesDebutSuivi({ ...p, dateCreation: undefined })).toBeNull();
  });
});
