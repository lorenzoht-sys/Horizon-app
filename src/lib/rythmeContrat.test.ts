import { describe, it, expect } from 'vitest';
import { deduireRythme, genererSeancesDuRythme, colonnesDuRythme, contratDiffereDuRythme, rythmeDuContrat, decrireRythme, type SeanceRythme, type ContratRythme } from './rythmeContrat';
import { ajouterJoursCalendaires, jourDeSemaineCalendaire } from '../utils/horaires';

// Contrat déclaré « mardi 08:00, 45 min », comme la plupart des contrats de Pierre au 08/12/2026.
const contrat: ContratRythme = {
  dateDebut: '2026-09-01', joursFixe: ['mar'], dureesSeances: [45], heureDebut: '08:00', periodicite: 'semaine',
};
// Même contrat à 2 séances par semaine (mercredi et samedi 08:00) : la lecture de l'agenda ne change
// jamais la fréquence, seulement les jours, heures et durées.
const contrat2: ContratRythme = { ...contrat, joursFixe: ['mer', 'sam'], dureesSeances: [45, 45] };

/** Séances régulières à partir de `premier`, tous les `pas` jours. */
function serie(premier: string, nb: number, heure = '14:00', duree: number | null = 45, pas = 7): SeanceRythme[] {
  return Array.from({ length: nb }, (_, i) => ({
    date: ajouterJoursCalendaires(premier, i * pas), heureDebut: heure, dureeMinutes: duree, statut: 'realisee', type: 'seance',
  }));
}

describe('deduireRythme', () => {
  it("lit le jour et l'heure de l'agenda, pas ceux du contrat", () => {
    const r = deduireRythme({ contrat, seances: serie('2026-09-03', 15), avant: '2026-12-21' });
    expect(r.source).toBe('agenda');
    expect(r.creneaux).toEqual([{ jour: 'jeu', heureDebut: '14:00', dureeMinutes: 45, ancrage: '2026-12-10' }]);
  });

  it('une séance déplacée une seule fois ne change pas le rythme', () => {
    const seances = serie('2026-09-03', 15);
    seances[13] = { ...seances[13], date: ajouterJoursCalendaires(seances[13].date, 1) }; // un vendredi, dans les 4 dernières semaines
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r.creneaux.map(c => c.jour)).toEqual(['jeu']);
  });

  it('« cette séance et les suivantes » déplacées du mardi au jeudi depuis 3 semaines : le jeudi remplace le mardi', () => {
    const seances = [...serie('2026-09-01', 11, '10:00'), ...serie('2026-11-19', 4, '10:00')];
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r.creneaux.map(c => `${c.jour} ${c.heureDebut}`)).toEqual(['jeu 10:00']);
  });

  it('déplacement vers un jour plus tôt, trop récent (2 semaines sur 4) : pas de doublement, le contrat fait foi', () => {
    // Relecture du 21/12/2026, scénario B : mardis jusqu'au 17/11, lundis les 23 et 30/11.
    const seances = [...serie('2026-09-01', 12, '10:00'), ...serie('2026-11-23', 2, '10:00')];
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r.source).toBe('contrat');
    expect(genererSeancesDuRythme({ rythme: r, debut: '2027-01-04', fin: '2027-01-31', datesCouvertes: [] })).toHaveLength(4);
  });

  it('séance hebdomadaire placée un jour différent selon la tournée : aucune fréquence inventée', () => {
    // Relecture du 21/12/2026, scénario A : lundi 10h, mercredi 14h, jeudi 9h en rotation.
    const rotation: [number, string][] = [[0, '10:00'], [2, '14:00'], [3, '09:00']];
    const seances: SeanceRythme[] = Array.from({ length: 12 }, (_, i) => {
      const [decalage, heure] = rotation[i % 3];
      return { date: ajouterJoursCalendaires('2026-09-28', i * 7 + decalage), heureDebut: heure, dureeMinutes: 45, statut: 'realisee', type: 'seance' };
    });
    const r = deduireRythme({ contrat, seances, avant: '2026-12-21' });
    expect(r).toEqual(rythmeDuContrat(contrat));
    expect(colonnesDuRythme(r)?.nb_seances_semaine).toBe(1);
  });

  it('deux séances par semaine dont une seule régulière : jamais réduit à une, le contrat fait foi', () => {
    // Seconde relecture du 21/12/2026 : mardi 10:00 fixe + vendredi à une heure qui varie (A),
    // ou + une deuxième séance dont le jour tourne (B).
    const c2: ContratRythme = { ...contrat, joursFixe: ['mar', 'ven'], dureesSeances: [45, 45] };
    const heures = ['10:00', '14:00', '11:00', '16:00'];
    const a = [...serie('2026-11-03', 7, '10:00'), ...Array.from({ length: 7 }, (_, i) => ({ ...serie('2026-11-06', 7)[i], heureDebut: heures[i % 4] }))];
    const ra = deduireRythme({ contrat: c2, seances: a, avant: '2026-12-21' });
    expect(ra).toEqual(rythmeDuContrat(c2));
    expect(genererSeancesDuRythme({ rythme: ra, debut: '2027-01-04', fin: '2027-01-17', datesCouvertes: [] })).toHaveLength(4);
    const decalages = [2, 3, -1];
    const b = [...serie('2026-11-03', 7, '14:00'), ...serie('2026-11-03', 7, '09:00').map((s, i) => ({ ...s, date: ajouterJoursCalendaires(s.date, decalages[i % 3]) }))];
    expect(deduireRythme({ contrat: c2, seances: b, avant: '2026-12-21' }).source).toBe('contrat');
  });

  it("changement d'heure le même jour : la nouvelle heure l'emporte", () => {
    const seances = [...serie('2026-09-03', 10, '09:00'), ...serie('2026-11-12', 6, '16:30')];
    expect(deduireRythme({ contrat, seances, avant: '2026-12-21' }).creneaux)
      .toEqual([{ jour: 'jeu', heureDebut: '16:30', dureeMinutes: 45, ancrage: '2026-12-17' }]);
  });

  it('deux séances par semaine, heures et durées différentes, triées du lundi au dimanche', () => {
    const seances = [...serie('2026-10-09', 8, '10:30', 60), ...serie('2026-10-06', 8, '14:00', 45)];
    const r = deduireRythme({ contrat: contrat2, seances, avant: '2026-12-21' });
    expect(r.creneaux.map(c => `${c.jour} ${c.heureDebut} ${c.dureeMinutes}`)).toEqual(['mar 14:00 45', 'ven 10:30 60']);
    expect(colonnesDuRythme(r)).toEqual({ jours_fixe: ['mar', 'ven'], durees_seances: [45, 60], nb_seances_semaine: 2, heure_debut: '14:00', heures_seances: ['14:00', '10:30'], duree_minutes: 45 });
  });

  it("durée absente : relue dans l'heure de fin, sinon celle du contrat, jamais 0 ni null", () => {
    const avecFin = serie('2026-10-01', 8, '10:00', null).map(s => ({ ...s, heureFin: '11:00:00' }));
    expect(deduireRythme({ contrat, seances: avecFin, avant: '2026-12-21' }).creneaux[0].dureeMinutes).toBe(60);
    const sansRien = serie('2026-10-01', 8, '10:00', 0);
    expect(deduireRythme({ contrat, seances: sansRien, avant: '2026-12-21' }).creneaux[0].dureeMinutes).toBe(45);
  });

  it('heures au format de la base (« 9:30:00 ») ramenées à « 09:30 »', () => {
    const r = deduireRythme({ contrat, seances: serie('2026-10-01', 8, '9:30:00'), avant: '2026-12-21' });
    expect(r.creneaux[0].heureDebut).toBe('09:30');
  });

  it("ignore les autres types et tout ce qui est à partir de « avant »", () => {
    const bilans = serie('2026-09-07', 12).map(s => ({ ...s, type: 'bilan' }));
    const futures = serie('2027-01-06', 5);
    const r = deduireRythme({ contrat, seances: [...bilans, ...futures, ...serie('2026-09-03', 15)], avant: '2026-12-21' });
    expect(r.creneaux.map(c => c.jour)).toEqual(['jeu']);
  });

  it('un créneau annulé plusieurs semaines de suite reste dans le rythme (troisième relecture du 21/12/2026)', () => {
    const c2: ContratRythme = { ...contrat, joursFixe: ['mar', 'ven'], dureesSeances: [45, 45], heureDebut: '10:00' };
    const vendredis = serie('2026-09-04', 15, '10:00').map((s, i) => (i >= 12 ? { ...s, statut: 'annulee' } : s));
    const r = deduireRythme({ contrat: c2, seances: [...serie('2026-09-01', 16, '10:00'), ...vendredis], avant: '2026-12-21' });
    expect(r.creneaux.map(c => c.jour)).toEqual(['mar', 'ven']);
    expect(colonnesDuRythme(r)?.nb_seances_semaine).toBe(2);
  });

  it('trois reports du mardi au jeudi en 4 semaines ne doublent pas la fréquence (quatrième relecture)', () => {
    const mardis = serie('2026-09-01', 16, '10:00').map((s, i) => (i >= 13 ? { ...s, statut: 'reportee' } : s));
    const jeudis = mardis.slice(13).map(s => ({ ...s, date: ajouterJoursCalendaires(s.date, 2), statut: 'realisee' }));
    const r = deduireRythme({ contrat, seances: [...mardis, ...jeudis], avant: '2026-12-21' });
    expect(r).toEqual(rythmeDuContrat(contrat));
    expect(genererSeancesDuRythme({ rythme: r, debut: '2027-01-04', fin: '2027-01-17', datesCouvertes: [] })).toHaveLength(2);
  });

  it('contrat ancien sans jours : la fréquence déclarée protège aussi contre les reports (cinquième relecture)', () => {
    const sansJours: ContratRythme = { ...contrat, joursFixe: [], dureesSeances: [45], nbSeancesSemaine: 1 };
    const mardis = serie('2026-09-01', 16, '10:00').map((s, i) => (i >= 13 ? { ...s, statut: 'reportee' } : s));
    const jeudis = mardis.slice(13).map(s => ({ ...s, date: ajouterJoursCalendaires(s.date, 2), statut: 'realisee' }));
    const r = deduireRythme({ contrat: sansJours, seances: [...mardis, ...jeudis], avant: '2026-12-21' });
    expect(r.creneaux).toEqual([]);
    // Sans report, l'agenda régulier donne le jour manquant au contrat.
    const regulier = deduireRythme({ contrat: sansJours, seances: serie('2026-09-01', 16, '10:00'), avant: '2026-12-21' });
    expect(regulier.creneaux.map(c => `${c.jour} ${c.heureDebut}`)).toEqual(['mar 10:00']);
  });

  it("ne baisse jamais la fréquence du contrat, même si l'agenda est régulier à une séance", () => {
    const c2: ContratRythme = { ...contrat, joursFixe: ['mar', 'ven'], dureesSeances: [45, 45] };
    expect(deduireRythme({ contrat: c2, seances: serie('2026-09-03', 15), avant: '2026-12-21' })).toEqual(rythmeDuContrat(c2));
  });

  it("repli sur le contrat tant que l'agenda n'a pas 4 semaines de séances", () => {
    expect(deduireRythme({ contrat, seances: [], avant: '2026-12-21' })).toEqual(rythmeDuContrat(contrat));
    expect(deduireRythme({ contrat, seances: serie('2026-11-26', 3), avant: '2026-12-21' }).source).toBe('contrat');
  });

  it('les semaines sans séance (vacances) ne comptent pas', () => {
    const seances = [...serie('2026-11-05', 2), ...serie('2026-12-10', 2)]; // 3 semaines de vacances au milieu
    expect(deduireRythme({ contrat, seances, avant: '2026-12-21' }).creneaux.map(c => c.jour)).toEqual(['jeu']);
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
    const r = deduireRythme({ contrat: contrat2, seances: [...serie('2026-10-06', 8, '14:00', 45), ...serie('2026-10-09', 8, '10:30', 60)], avant: '2026-12-21' });
    expect(r.source).toBe('agenda');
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

describe('une heure par jour (contrats.heures_seances)', () => {
  const c: ContratRythme = { ...contrat, joursFixe: ['ven', 'mar'], dureesSeances: [45, 60], heureDebut: '09:00:00', heuresSeances: ['09:00', '14:30'] };
  const heures = (x: ContratRythme) => rythmeDuContrat(x).creneaux.map(k => `${k.jour} ${k.heureDebut}`);
  it('chaque jour garde son heure ; sans détail, la même partout', () => {
    expect(heures(c)).toEqual(['mar 09:00', 'ven 14:30']);
    expect(heures({ ...c, heuresSeances: null })).toEqual(['mar 09:00', 'ven 09:00']);
  });
  it('ignore des heures qui ne vont plus avec le contrat', () => {
    expect(heures({ ...c, joursFixe: ['mar'] })).toEqual(['mar 09:00']);
    expect(heures({ ...c, heureDebut: '10:00' })).toEqual(['mar 10:00', 'ven 10:00']);
  });
  it('ce qui est écrit se relit à l’identique, et rien n’est écrit pour une heure unique', () => {
    const cols = colonnesDuRythme(rythmeDuContrat(c))!;
    expect(cols.heures_seances).toEqual(['09:00', '14:30']);
    expect(contratDiffereDuRythme(c, rythmeDuContrat(c))).toBe(false);
    expect(contratDiffereDuRythme({ ...c, heuresSeances: null }, rythmeDuContrat(c))).toBe(true);
    expect(colonnesDuRythme(rythmeDuContrat({ ...c, heuresSeances: null }))!.heures_seances).toBeNull();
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
