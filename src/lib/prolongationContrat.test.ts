import { describe, it, expect } from 'vitest';
import type { Contrat, Seance } from '../types';
import { contratAPoursuivre, choixDeProlongation, planProlongation, contratsEnContinuite } from './prolongationContrat';

const contrat: Contrat = {
  id: 'c1', participantId: 'p1', dateDebut: '2026-09-01', dateFin: '2026-12-27',
  joursFixe: ['mar'], nbSeancesSemaine: 1, periodicite: 'semaine', heureDebut: '08:00',
  dureeMinutes: 45, dureesSeances: [45], statut: 'actif', dateCreation: '2026-09-01', seancesRealiseesHistorique: 0,
};

function seance(date: string, extra: Partial<Seance> = {}): Seance {
  return {
    id: date, participantId: 'p1', contratId: 'c1', date, heureDebut: '14:00', heureFin: '14:45',
    dureeMinutes: 45, type: 'seance', statut: 'realisee', adresse: '', ...extra,
  };
}

// Jeudis 14:00 de l'agenda, alors que le contrat dit mardi 08:00.
const agenda = ['2026-10-29', '2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24'].map(d => seance(d));

describe('choixDeProlongation', () => {
  it('compte depuis la fin actuelle, fin de mois ramenée', () => {
    expect(choixDeProlongation({ dateFin: '2026-11-30' }, '2026-11-01').map(c => c.dateFin)).toEqual(['2027-02-28', '2027-05-30', '2027-11-30']);
  });
  it("compte depuis aujourd'hui si le contrat est déjà échu", () => {
    expect(choixDeProlongation({ dateFin: '2026-10-31' }, '2026-12-21')[0].dateFin).toBe('2027-03-21');
  });
});

describe('planProlongation', () => {
  it("continue au rythme de l'agenda, sans trou ni doublon, dès le lendemain de la fin", () => {
    const plan = planProlongation({ contrat, seancesDuContrat: agenda, nouvelleFin: '2027-01-31', aujourdhuiStr: '2026-12-21' });
    if ('erreur' in plan) throw new Error(plan.erreur);
    expect(plan.debut).toBe('2026-12-28');
    expect(plan.rythme.source).toBe('agenda');
    expect(plan.seances.map(s => `${s.date} ${s.heureDebut}`)).toEqual([
      '2026-12-31 14:00', '2027-01-07 14:00', '2027-01-14 14:00', '2027-01-21 14:00', '2027-01-28 14:00',
    ]);
  });

  it('saute les dates déjà planifiées sur ce contrat et ignore les séances des autres contrats', () => {
    const plan = planProlongation({
      contrat,
      seancesDuContrat: [...agenda, seance('2027-01-07', { statut: 'planifiee' }), seance('2027-01-14', { contratId: 'autre' })],
      nouvelleFin: '2027-01-15', aujourdhuiStr: '2026-12-21',
    });
    if ('erreur' in plan) throw new Error(plan.erreur);
    expect(plan.seances.map(s => s.date)).toEqual(['2026-12-31', '2027-01-14']);
  });

  it("un contrat échu reprend à partir d'aujourd'hui, jamais dans le passé", () => {
    const plan = planProlongation({ contrat: { ...contrat, dateFin: '2026-11-30' }, seancesDuContrat: agenda.slice(0, 5), nouvelleFin: '2027-01-10', aujourdhuiStr: '2026-12-21' });
    if ('erreur' in plan) throw new Error(plan.erreur);
    expect(plan.debut).toBe('2026-12-21');
    expect(plan.seances[0].date).toBe('2026-12-24');
  });

  it('refuse une fin qui ne prolonge pas', () => {
    expect(planProlongation({ contrat, seancesDuContrat: [], nouvelleFin: '2026-12-27', aujourdhuiStr: '2026-12-21' })).toHaveProperty('erreur');
    expect(planProlongation({ contrat, seancesDuContrat: [], nouvelleFin: '', aujourdhuiStr: '2026-12-21' })).toHaveProperty('erreur');
  });
});

describe('contratsEnContinuite', () => {
  const autres = [
    { id: 'en-cours', participantId: 'p1', dateDebut: '2026-09-01', dateFin: '2027-08-31', statut: 'actif' as const },
    { id: 'fini-ce-mois', participantId: 'p1', dateDebut: '2026-01-01', dateFin: '2026-12-15', statut: 'termine' as const },
    { id: 'fini-avant', participantId: 'p1', dateDebut: '2026-01-01', dateFin: '2026-11-30', statut: 'termine' as const },
    { id: 'autre-beneficiaire', participantId: 'p2', dateDebut: '2026-09-01', dateFin: '2027-08-31', statut: 'actif' as const },
    { id: 'plus-tard', participantId: 'p1', dateDebut: '2027-09-01', dateFin: '2028-08-31', statut: 'a_venir' as const },
  ];
  it('repère le contrat en cours et celui fini dans le mois du nouveau début', () => {
    expect(contratsEnContinuite(autres, 'p1', '2026-12-16', '2027-06-30').map(c => c.id)).toEqual(['en-cours', 'fini-ce-mois']);
  });
  it('rien si le nouveau contrat commence le mois suivant la fin du précédent', () => {
    expect(contratsEnContinuite(autres.filter(c => c.id === 'fini-avant'), 'p1', '2026-12-01', '2027-06-30')).toEqual([]);
  });
});

describe('contratAPoursuivre', () => {
  const c = (id: string, statut: Contrat['statut'], dateFin: string, participantId = 'p') => ({ id, statut, dateFin, participantId }) as Contrat;
  it('aucun contrat : rien à poursuivre', () => {
    expect(contratAPoursuivre([c('x', 'actif', '2027-01-01', 'autre')], 'p')).toBeUndefined();
  });
  it('en cours d’abord, puis en pause, puis à venir, puis le terminé le plus récent', () => {
    const t1 = c('t1', 'termine', '2026-03-01'), t2 = c('t2', 'termine', '2026-12-01');
    const v = c('v', 'a_venir', '2027-12-01'), s = c('s', 'suspendu', '2026-06-01'), a = c('a', 'actif', '2026-12-27');
    expect(contratAPoursuivre([t1, t2], 'p')?.id).toBe('t2');
    expect(contratAPoursuivre([t2, v], 'p')?.id).toBe('v');
    expect(contratAPoursuivre([t2, v, s], 'p')?.id).toBe('s');
    expect(contratAPoursuivre([t2, v, s, a], 'p')?.id).toBe('a');
  });
});
