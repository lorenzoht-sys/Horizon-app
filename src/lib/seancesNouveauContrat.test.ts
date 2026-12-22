import { describe, it, expect } from 'vitest';
import { seancesNouveauContrat, trierJours, versSeancesAgenda } from './seancesNouveauContrat';

const base = {
  jours: ['jeu', 'lun'] as const,
  horaires: { lun: { heureDebut: '10:00', dureeMinutes: 45 }, jeu: { heureDebut: '14:30', dureeMinutes: 60 } },
  dateDebut: '2027-01-04', dateFin: '2027-01-17', periodicite: 'semaine' as const, aujourdhui: '2026-12-22',
};

describe('seancesNouveauContrat', () => {
  it('chaque jour garde son heure et sa durée, quel que soit l’ordre des clics', () => {
    expect(seancesNouveauContrat(base)).toEqual([
      { date: '2027-01-04', heureDebut: '10:00', heureFin: '10:45', dureeMinutes: 45 },
      { date: '2027-01-07', heureDebut: '14:30', heureFin: '15:30', dureeMinutes: 60 },
      { date: '2027-01-11', heureDebut: '10:00', heureFin: '10:45', dureeMinutes: 45 },
      { date: '2027-01-14', heureDebut: '14:30', heureFin: '15:30', dureeMinutes: 60 },
    ]);
  });
  it('contrat déjà commencé : rien dans le passé, la séance du jour comprise', () => {
    expect(seancesNouveauContrat({ ...base, aujourdhui: '2027-01-11' }).map(s => s.date)).toEqual(['2027-01-11', '2027-01-14']);
  });
  it('nombre de séances prescrites : jamais dépassé', () => {
    expect(seancesNouveauContrat({ ...base, dateFin: '2027-03-01', maximum: 3 })).toHaveLength(3);
  });
  it('une semaine sur deux, comptée depuis le début du contrat même s’il est passé', () => {
    const r = seancesNouveauContrat({ ...base, jours: ['lun'], periodicite: 'deux_semaines', dateFin: '2027-02-14', aujourdhui: '2027-01-12' });
    expect(r.map(s => s.date)).toEqual(['2027-01-18', '2027-02-01']);
  });
  it('le passage à l’heure d’été ne décale aucun jour', () => {
    const r = seancesNouveauContrat({ ...base, jours: ['jeu'], dateDebut: '2027-03-18', dateFin: '2027-04-08' });
    expect(r.map(s => s.date)).toEqual(['2027-03-18', '2027-03-25', '2027-04-01', '2027-04-08']);
  });
  it('un jour sans horaire, une heure vide ou une période vide ne donnent rien', () => {
    expect(seancesNouveauContrat({ ...base, jours: ['mar'] })).toEqual([]);
    expect(seancesNouveauContrat({ ...base, jours: ['lun'], horaires: { lun: { heureDebut: '', dureeMinutes: 45 } } })).toEqual([]);
    expect(seancesNouveauContrat({ ...base, dateFin: '2026-12-01' })).toEqual([]);
  });
});

describe('versSeancesAgenda', () => {
  it('rattache au contrat et au domicile', () => {
    const [s] = versSeancesAgenda([{ date: '2027-01-04', heureDebut: '10:00', heureFin: '10:45', dureeMinutes: 45 }],
      { id: 'c1', participantId: 'p1' }, { adresseRue: '1 rue Exemple', adresseVille: 'Lyon' });
    expect(s).toMatchObject({ participantId: 'p1', contratId: 'c1', type: 'seance', statut: 'planifiee', adresse: '1 rue Exemple, Lyon', coordonnees: undefined });
  });
});

it('trierJours : dans l’ordre de la semaine, sans modifier la liste reçue', () => {
  const recu = ['dim', 'mer', 'lun'] as const;
  expect(trierJours(recu)).toEqual(['lun', 'mer', 'dim']);
  expect(recu).toEqual(['dim', 'mer', 'lun']);
});
