import { describe, expect, it } from 'vitest';
import { contratsARenouveler, libelleEcheanceContrat } from './contratsARenouveler';
import type { Contrat } from '../types';

const JOUR = '2026-12-01';
let n = 0;
// Seuls les champs lus par contratsARenouveler comptent ici.
const contrat = (o: Partial<Contrat>): Contrat => ({
  id: `c${++n}`, participantId: 'p1', dateDebut: '2026-01-01', dateFin: '2026-12-31', statut: 'actif', ...o,
}) as Contrat;

describe('contratsARenouveler', () => {
  it('actif qui finit dans 0 à 14 jours : oui ; au-delà : non', () => {
    const r = contratsARenouveler([
      contrat({ participantId: 'a', dateFin: '2026-12-01' }),
      contrat({ participantId: 'b', dateFin: '2026-12-15' }),
      contrat({ participantId: 'c', dateFin: '2026-12-16' }),
    ], JOUR);
    expect(r.map(x => [x.participantId, x.joursRestants])).toEqual([['a', 0], ['b', 14]]);
  });

  it('terminé depuis 30 jours au plus, sans contrat qui prend le relais : oui', () => {
    const r = contratsARenouveler([
      contrat({ participantId: 'a', statut: 'termine', dateFin: '2026-11-30' }),
      contrat({ participantId: 'b', statut: 'termine', dateFin: '2026-11-01' }),
      contrat({ participantId: 'c', statut: 'termine', dateFin: '2026-10-31' }),
    ], JOUR);
    expect(r.map(x => [x.participantId, x.joursRestants])).toEqual([['b', -30], ['a', -1]]);
  });

  it('un autre contrat en cours, à venir ou suspendu prend le relais : rien à signaler', () => {
    for (const statut of ['actif', 'a_venir', 'suspendu'] as const) {
      expect(contratsARenouveler([
        contrat({ participantId: 'a', statut: 'termine', dateFin: '2026-11-20' }),
        contrat({ participantId: 'a', statut, dateDebut: '2026-11-21', dateFin: '2027-06-30' }),
      ], JOUR)).toEqual([]);
    }
  });

  it('finit bientôt, mais le contrat suivant existe déjà : rien à signaler', () => {
    const finissant = contrat({ participantId: 'a', dateFin: '2026-12-10' });
    expect(contratsARenouveler([finissant, contrat({ participantId: 'a', statut: 'a_venir', dateFin: '2027-06-30' })], JOUR)).toEqual([]);
    expect(contratsARenouveler([finissant, contrat({ participantId: 'a', dureeIndeterminee: true, dateFin: '2026-12-05' })], JOUR)).toEqual([]);
    // Un contrat arrêté, ou celui d'une autre personne, ne prend pas le relais.
    expect(contratsARenouveler([finissant, contrat({ participantId: 'a', statut: 'termine', dateFin: '2027-06-30' })], JOUR)).toHaveLength(1);
    expect(contratsARenouveler([finissant, contrat({ participantId: 'b', dateFin: '2027-06-30' })], JOUR)).toHaveLength(1);
  });

  it('durée indéterminée : jamais (renouvellement automatique)', () => {
    expect(contratsARenouveler([contrat({ dureeIndeterminee: true, dateFin: '2026-12-05' })], JOUR)).toEqual([]);
  });

  it('un seul signalement par bénéficiaire, le contrat le plus récent', () => {
    const recent = contrat({ participantId: 'a', statut: 'termine', dateFin: '2026-11-25' });
    const r = contratsARenouveler([contrat({ participantId: 'a', statut: 'termine', dateFin: '2026-11-10' }), recent], JOUR);
    expect(r).toEqual([{ ...recent, joursRestants: -6 }]);
  });

  it('libellés', () => {
    expect(libelleEcheanceContrat(0)).toBe('se termine aujourd’hui');
    expect(libelleEcheanceContrat(1)).toBe('dans 1 jour');
    expect(libelleEcheanceContrat(5)).toBe('dans 5 jours');
    expect(libelleEcheanceContrat(-1)).toBe('terminé hier');
    expect(libelleEcheanceContrat(-12)).toBe('terminé depuis 12 jours');
  });
});
