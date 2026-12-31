import { describe, expect, it } from 'vitest';
import { contratsDeStructure } from './contratsDeStructure';

const contrat = (id: string, participant: string, plus: Record<string, unknown> = {}) => ({
  id, participant_id: participant, date_debut: '2026-09-01', date_fin: '2027-03-01', reglement: 'facture', payeur_type: 'beneficiaire', ...plus,
});
const lire = (rattaches: string[], contrats: Record<string, unknown>[]) =>
  contratsDeStructure({ structureId: 's1', rattaches, contrats, aujourdhui: '2026-12-31' }).map(l => [l.participantId, l.contratId, l.etat]);

describe('contratsDeStructure', () => {
  it('le rattachement seul ne rend pas la structure payeuse', () => {
    expect(lire(['p'], [contrat('a', 'p')])).toEqual([['p', 'a', 'a_choisir']]);
  });
  it('payée par elle, même sans rattachement ; les autres personnes n’apparaissent pas', () => {
    expect(lire([], [contrat('a', 'p', { payeur_type: 'structure', payeur_structure_id: 's1' }), contrat('b', 'q')])).toEqual([['p', 'a', 'payee']]);
  });
  it('un proche, une autre structure ou un CESU se changent dans le contrat, pas d’un clic', () => {
    expect(lire(['p', 'q', 'r'], [
      contrat('a', 'p', { payeur_type: 'proche', payeur_nom: 'X', payeur_email: 'x@exemple.fr' }),
      contrat('b', 'q', { payeur_type: 'structure', payeur_structure_id: 's2' }),
      contrat('c', 'r', { reglement: 'cesu_declaratif' }),
    ]).map(l => l[2])).toEqual(['autre', 'autre', 'autre']);
  });
  it('un contrat fini le mois dernier compte encore, un plus ancien non', () => {
    expect(lire(['p', 'q'], [contrat('a', 'p', { date_fin: '2026-11-02' }), contrat('b', 'q', { date_fin: '2026-10-31' })]))
      .toEqual([['p', 'a', 'a_choisir'], ['q', null, 'sans_contrat']]);
  });
  it('deux contrats pour une personne : la date les distingue', () => {
    const l = contratsDeStructure({ structureId: 's1', rattaches: ['p'], contrats: [contrat('a', 'p'), contrat('b', 'p', { date_debut: '2026-12-15' })], aujourdhui: '2026-12-31' });
    expect(l.map(x => x.detail.includes('contrat du'))).toEqual([true, true]);
  });
});
