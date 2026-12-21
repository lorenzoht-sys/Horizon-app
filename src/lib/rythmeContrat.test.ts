import { describe, it, expect } from 'vitest';
import { deduireRythme, genererSeancesDuRythme, colonnesDuRythme, contratDiffereDuRythme, rythmeDuContrat, decrireRythme, type SeanceRythme, type ContratRythme } from './rythmeContrat';
import { ajouterJoursCalendaires, jourDeSemaineCalendaire } from '../utils/horaires';

// Contrat déclaré « mardi 08:00, 45 min », comme la plupart des contrats de Pierre au 08/12/2026.
const contrat: ContratRythme = {
  dateDebut: '2026-09-01', joursFixe: ['mar'], dureesSeances: [45], heureDebut: '08:00', periodicite: 'semaine',
};

/** Séances hebdomadaires à partir de `premier` (un jour de la semaine voulue). */
function serie(premier: string, nb: number, heure = '14:00', duree = 45, pas = 7): SeanceRythme[] {
  return Array.from({ length: nb }, (_, i) => ({
    date: ajouterJoursCalendaires(premier, i * pas), heureDebut: heure, dureeMinutes: duree, statut: 'realisee', type: 'seance',
  }));
}

describe('deduireRythme', () => {
  it("lit le jour et l'heure de l'agenda, pas ceux du contrat", () => {
    // Le contrat dit mardi 08:00 ; l'agenda, jeudi 14:00 depuis septembre.
    const r = deduireRythme({ contrat, seances: serie('2026-09-03', 15), avant: '2026-12-21' });
    expect(r.source).toBe('agenda');
    expect(r.creneaux).toEqual([{ jour: 'jeu', heureDebut: '14:00', dureeMinutes: 45, ancrage: '2026-12-10' }]);
  });

  it('une séance déplacée une seule fois ne change pas le rythme', () => {
    const seances = serie('2026-09-03', 15);
    seances[10] = { ...seances[10], date: ajouterJoursCalendaires(seances[10].date, 1) }; // un vendredi isolé
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r.creneaux.map(c => c.jour)).toEqual(['jeu']);
  });

  it('« cette séance et les suivantes » déplacées du mardi au jeudi : le jeudi remplace le mardi', () => {
    const seances = [...serie('2026-09-01', 8, '10:00'), ...serie('2026-10-29', 7, '10:00')];
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r.creneaux.map(c => `${c.jour} ${c.heureDebut}`)).toEqual(['jeu 10:00']);
  });

  it("changement d'heure le même jour : la nouvelle heure l'emporte", () => {
    const seances = [...serie('2026-09-03', 10, '09:00'), ...serie('2026-11-12', 6, '16:30')];
    expect(deduireRythme({ contrat, seances, avant: '2026-12-21' }).creneaux)
      .toEqual([{ jour: 'jeu', heureDebut: '16:30', dureeMinutes: 45, ancrage: '2026-12-17' }]);
  });

  it('deux séances par semaine, heures et durées différentes, triées du lundi au dimanche', () => {
    const seances = [...serie('2026-10-09', 8, '10:30', 60), ...serie('2026-10-06', 8, '14:00', 45)];
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r.creneaux.map(c => `${c.jour} ${c.heureDebut} ${c.dureeMinutes}`)).toEqual(['mar 14:00 45', 'ven 10:30 60']);
    expect(colonnesDuRythme(r)).toEqual({ jours_fixe: ['mar', 'ven'], durees_seances: [45, 60], nb_seances_semaine: 2, heure_debut: '14:00' });
  });

  it("ignore les séances annulées, les autres types et tout ce qui est à partir de « avant »", () => {
    const annulees = serie('2026-09-04', 12).map(s => ({ ...s, statut: 'annulee' }));
    const bilans = serie('2026-09-07', 12).map(s => ({ ...s, type: 'bilan' }));
    const futures = serie('2027-01-06', 5);
    const r = deduireRythme({ contrat, seances: [...annulees, ...bilans, ...futures, ...serie('2026-09-03', 15)], avant: '2026-12-21' });
    expect(r.creneaux.map(c => c.jour)).toEqual(['jeu']);
  });

  it("repli sur le contrat quand l'agenda ne dit rien de net", () => {
    expect(deduireRythme({ contrat, seances: [], avant: '2026-12-21' })).toEqual(rythmeDuContrat(contrat));
    expect(deduireRythme({ contrat, seances: serie('2026-12-03', 1), avant: '2026-12-21' }).source).toBe('contrat');
  });

  it("après une longue pause, lit les dernières semaines d'avant la pause", () => {
    const r = deduireRythme({ contrat, seances: serie('2026-03-05', 10, '11:00'), avant: '2026-12-21' });
    expect(r.creneaux.map(c => `${c.jour} ${c.heureDebut}`)).toEqual(['jeu 11:00']);
  });

  it('une semaine sur deux : la phase du cycle suit les séances réelles', () => {
    const c2: ContratRythme = { ...contrat, periodicite: 'deux_semaines', dateDebut: '2026-09-01' };
    const r = deduireRythme({ contrat: c2, seances: serie('2026-09-10', 8, '09:00', 45, 14), avant: '2026-12-31' });
    const gen = genererSeancesDuRythme({ rythme: r, debut: '2027-01-01', fin: '2027-02-28', periodicite: 'deux_semaines', datesCouvertes: [] });
    // Dernière séance le 17/12/2026 : la suivante est le 31/12, donc le 14/01 en janvier, pas le 07/01.
    expect(gen.map(s => s.date)).toEqual(['2027-01-14', '2027-01-28', '2027-02-11', '2027-02-25']);
  });
});

describe('genererSeancesDuRythme', () => {
  it("garde le jour sur un an, heure d'été comprise, avec l'heure et la durée de chaque créneau", () => {
    const r = deduireRythme({ contrat, seances: [...serie('2026-10-06', 8, '14:00', 45), ...serie('2026-10-09', 8, '10:30', 60)], avant: '2026-12-21' });
    const gen = genererSeancesDuRythme({ rythme: r, debut: '2027-01-01', fin: '2027-12-31', datesCouvertes: [] });
    expect(gen.filter(s => jourDeSemaineCalendaire(s.date) === 2).every(s => s.heureDebut === '14:00' && s.heureFin === '14:45')).toBe(true);
    expect(gen.filter(s => jourDeSemaineCalendaire(s.date) === 5).every(s => s.heureDebut === '10:30' && s.heureFin === '11:30')).toBe(true);
    expect(gen.every(s => [2, 5].includes(jourDeSemaineCalendaire(s.date)))).toBe(true);
    expect(gen.map(s => s.date)).toContain('2027-04-02'); // vendredi de la première semaine d'heure d'été
    expect(gen).toHaveLength(105); // 52 mardis + 53 vendredis (le 01/01/2027 est un vendredi)
  });

  it('saute les dates déjà pourvues et ne crée rien si début > fin', () => {
    const r = rythmeDuContrat(contrat);
    expect(genererSeancesDuRythme({ rythme: r, debut: '2027-01-01', fin: '2027-01-31', datesCouvertes: ['2027-01-12'] }).map(s => s.date))
      .toEqual(['2027-01-05', '2027-01-19', '2027-01-26']);
    expect(genererSeancesDuRythme({ rythme: r, debut: '2027-02-01', fin: '2027-01-31', datesCouvertes: [] })).toEqual([]);
  });
});

describe('contratDiffereDuRythme', () => {
  it("signale l'écart entre le contrat et l'agenda, pas quand ils concordent", () => {
    const agenda = deduireRythme({ contrat, seances: serie('2026-09-03', 15), avant: '2026-12-21' });
    expect(contratDiffereDuRythme(contrat, agenda)).toBe(true);
    expect(contratDiffereDuRythme({ ...contrat, joursFixe: ['jeu'], heureDebut: '14:00:00' }, agenda)).toBe(false);
    expect(decrireRythme(agenda)).toBe('jeudi 14h00 (45 min)');
  });
});
