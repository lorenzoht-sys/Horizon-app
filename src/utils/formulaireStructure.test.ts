import { describe, it, expect } from 'vitest';
import { resumeDossier, valeursDeDepart } from './formulaireStructure';
import type { Contrat, Participant, ProgrammeExerciceV2, ProgrammeV2 } from '../types';

function participant(overrides: Partial<Participant> = {}): Participant {
  return {
    id: 'p-1', prenom: 'Camille', nom: 'Martin', dateNaissance: '1950-01-01',
    bilans: [], objectifsPatient: '', pathologie: '',
    ...overrides,
  } as Participant;
}

function exerciceProgrammeV2(overrides: Partial<ProgrammeExerciceV2> = {}): ProgrammeExerciceV2 {
  return { id: 'ep-1', seanceId: 'seance-1', nom: 'Équilibre unipodal', series: 3, repetitions: 8, ordre: 0, ...overrides };
}

function programmeV2(overrides: Partial<ProgrammeV2> = {}): ProgrammeV2 {
  return {
    id: 'prog-1', participantId: 'p-1', nom: 'Programme équilibre', objectif: 'Prévenir les chutes',
    type: 'domicile', actif: true, createdAt: '2026-09-01T00:00:00Z',
    seances: [{ id: 'seance-1', programmeId: 'prog-1', nom: 'Séance 1', ordre: 1, exercices: [exerciceProgrammeV2()] }],
    planning: [],
    ...overrides,
  };
}

describe('resumeDossier — programme en cours', () => {
  it('affiche les exercices du programme actif', () => {
    const resume = resumeDossier(participant(), null, [programmeV2()]);
    expect(resume).toContain('Exercices principaux : Équilibre unipodal');
  });

  it('reprend tous les programmes actifs, pas seulement le premier', () => {
    const resume = resumeDossier(participant(), null, [programmeV2(), programmeV2({ id: 'prog-2', nom: 'Programme marche' })]);
    expect(resume).toContain('Titre : Programme équilibre');
    expect(resume).toContain('Titre : Programme marche');
  });

  it('ne montre pas la ligne "Exercices principaux" sans aucun exercice', () => {
    const resume = resumeDossier(participant(), null, [programmeV2({ seances: [] })]);
    expect(resume).toContain('Titre : Programme équilibre');
    expect(resume).not.toContain('Exercices principaux');
  });
});

describe('séances du contrat (audit du 2026-12-01 : comptées dans l\'agenda, plus dans le compteur figé)', () => {
  const contrat: Contrat = {
    id: 'c1', participantId: 'p1', dateDebut: '2026-09-01', dateFin: '2026-12-31', joursFixe: ['lun'],
    nbSeancesSemaine: 1, heureDebut: '10:00', dureeMinutes: 45, dureesSeances: [45], statut: 'actif',
    dateCreation: '2026-09-01', seancesRealiseesHistorique: 0,
  };

  it('le résumé reprend la progression fournie', () => {
    const resume = resumeDossier(participant(), contrat, [], { realisees: 7, aVenir: 3, total: 10 });
    expect(resume).toContain('Séances réalisées : 7 (3 encore planifiées)');
  });

  it('sans progression lue : « non disponible », jamais un chiffre inventé', () => {
    const resume = resumeDossier(participant(), contrat, []);
    expect(resume).toContain('Séances réalisées : non disponible');
  });
});

describe('valeursDeDepart', () => {
  const camille = { nom: 'Martin', prenom: 'Camille', dateNaissance: '1950-01-31' };
  const depart = (...noms: string[]) => valeursDeDepart(noms.map(nom => ({ nom, type: 'text' as const })), camille);

  it('inscrit l\'identité quand le nom du champ ne laisse pas de doute', () => {
    expect(depart('Nom', 'Prénom du bénéficiaire', 'nom_prenom', 'NomPrenom', 'Date de naissance', 'Résident')).toEqual({
      Nom: 'Martin', 'Prénom du bénéficiaire': 'Camille', nom_prenom: 'Martin Camille', NomPrenom: 'Martin Camille',
      'Date de naissance': '31/01/1950', Résident: 'Martin Camille',
    });
  });

  it('laisse vide tout ce qui pourrait désigner quelqu\'un ou quelque chose d\'autre', () => {
    for (const nom of ['Nom du médecin', 'Nom de la structure', 'Prénom de l\'intervenant', 'Date', 'Date du bilan', 'Observations', 'Texte1', '']) expect(depart(nom)[nom], nom).toBe('');
  });

  it('ne coche ni ne choisit rien à la place du praticien', () => {
    expect(valeursDeDepart([{ nom: 'Nom', type: 'checkbox' }, { nom: 'Patient', type: 'dropdown', options: ['A'] }], camille)).toEqual({ Nom: '', Patient: '' });
  });
});
