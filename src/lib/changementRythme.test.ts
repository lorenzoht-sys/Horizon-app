import { describe, expect, it } from 'vitest';
import type { Seance } from '../types';
import { trouveChevauchements } from '../utils/horaires';
import type { Rythme } from './rythmeContrat';
import { planChangementRythme } from './changementRythme';

const contrat = { id: 'c1', dateFin: '2027-01-31' };
const rythmeActuel: Rythme = { source: 'agenda', creneaux: [{ jour: 'lun', heureDebut: '10:00', dureeMinutes: 45, ancrage: '2026-12-28' }] };
const h = (heureDebut: string, dureeMinutes = 45) => ({ heureDebut, dureeMinutes });
function seance(id: string, date: string, heureDebut = '10:00', plus: Partial<Seance> = {}): Seance {
  const fin = `${String(Number(heureDebut.slice(0, 2))).padStart(2, '0')}:45`;
  return { id, participantId: 'p1', contratId: 'c1', date, heureDebut, heureFin: fin, dureeMinutes: 45, type: 'seance', statut: 'planifiee', adresse: '', ...plus };
}
// Lundis de janvier 2027 : 4, 11, 18, 25. Jeudis : 7, 14, 21, 28.
const lundis = ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'].map((d, i) => seance(`l${i}`, d));

describe('planChangementRythme', () => {
  it('ajouter un jour ne touche pas aux séances déjà bonnes', () => {
    const plan = planChangementRythme({ contrat, rythmeActuel, seances: lundis, debut: '2027-01-02', jours: ['jeu', 'lun'], horaires: { lun: h('10:00'), jeu: h('14:00') }, periodicite: 'semaine' });
    expect(plan.aRetirer).toEqual([]);
    expect(plan.aCreer.map(s => s.date)).toEqual(['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28']);
    expect(plan.rythme.creneaux.map(c => c.jour)).toEqual(['lun', 'jeu']);
  });

  it('changer de jour ne retire que les séances planifiées de CE contrat, à partir de la date', () => {
    const autres = [seance('r', '2027-01-12', '10:00', { statut: 'realisee' }), seance('x', '2027-01-13', '10:00', { contratId: 'c2' })];
    const plan = planChangementRythme({ contrat, rythmeActuel, seances: [...lundis, ...autres], debut: '2027-01-10', jours: ['jeu'], horaires: { jeu: h('10:00') }, periodicite: 'semaine' });
    expect(plan.aRetirer.map(s => s.id)).toEqual(['l1', 'l2', 'l3']);
    expect(plan.aCreer.map(s => s.date)).toEqual(['2027-01-14', '2027-01-21', '2027-01-28']);
  });

  it('changer seulement l’heure remplace la séance du même jour', () => {
    const plan = planChangementRythme({ contrat, rythmeActuel, seances: lundis, debut: '2027-01-02', jours: ['lun'], horaires: { lun: h('11:00') }, periodicite: 'semaine' });
    expect(plan.aRetirer).toHaveLength(4);
    expect(plan.aCreer).toHaveLength(4);
  });

  it('garde une séance préparée et ne la double pas', () => {
    const seances = [seance('n', '2027-01-04', '10:00', { notes: 'Apporter les élastiques' }), seance('b', '2027-01-11', '10:00', { bilanAuto: true }), ...lundis.slice(2)];
    const plan = planChangementRythme({ contrat, rythmeActuel, seances, debut: '2027-01-02', jours: ['lun'], horaires: { lun: h('11:00') }, periodicite: 'semaine' });
    expect(plan.gardees.map(s => s.id)).toEqual(['n', 'b']);
    expect(plan.aCreer.map(s => s.date)).toEqual(['2027-01-18', '2027-01-25']);
  });

  it('ne recrée pas une date annulée', () => {
    const plan = planChangementRythme({ contrat, rythmeActuel, seances: [seance('a', '2027-01-07', '14:00', { statut: 'annulee' })], debut: '2027-01-02', jours: ['jeu'], horaires: { jeu: h('14:00') }, periodicite: 'semaine' });
    expect(plan.aCreer.map(s => s.date)).not.toContain('2027-01-07');
  });

  it('une semaine sur deux se compte à partir de la première séance du nouveau rythme', () => {
    // Le 7 janvier 2027 est un jeudi : le premier lundi suivant est le 11.
    const plan = planChangementRythme({ contrat, rythmeActuel, seances: [], debut: '2027-01-07', jours: ['lun'], horaires: { lun: h('10:00') }, periodicite: 'deux_semaines' });
    expect(plan.aCreer.map(s => s.date)).toEqual(['2027-01-11', '2027-01-25']);
  });

  it('les séances retirées ne comptent pas comme créneaux pris, les autres bénéficiaires si', () => {
    const autre = seance('z', '2027-01-11', '10:30', { participantId: 'p2', contratId: 'c2' });
    const plan = planChangementRythme({ contrat, rythmeActuel, seances: [...lundis, autre], debut: '2027-01-02', jours: ['lun'], horaires: { lun: h('10:15') }, periodicite: 'semaine' });
    expect(trouveChevauchements(plan.agendaRestant, plan.aCreer).map(c => c.existante.id)).toEqual(['z']);
  });

  it('signale les séances déplacées à la main parmi celles qui sont retirées', () => {
    const seances = [lundis[0], seance('d', '2027-01-12'), ...lundis.slice(2)];
    const plan = planChangementRythme({ contrat, rythmeActuel, seances, debut: '2027-01-02', jours: ['jeu'], horaires: { jeu: h('10:00') }, periodicite: 'semaine' });
    expect(plan.aRetirer).toHaveLength(4);
    expect(plan.deplacees.map(s => s.id)).toEqual(['d']);
  });
});
