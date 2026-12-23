import { describe, it, expect } from 'vitest';
import { analyserDonneesDisponibles, buildChampsAcroFormPrompt } from './buildCompteRenduStructureContext';
import type { Contrat, Participant, ProgrammeExerciceV2, ProgrammeV2, Structure } from '../types';

function participant(overrides: Partial<Participant> = {}): Participant {
  return {
    id: 'p-1', prenom: 'Camille', nom: 'Martin', dateNaissance: '1950-01-01',
    bilans: [], objectifsPatient: '', pathologie: '',
    ...overrides,
  } as Participant;
}

function structure(overrides: Partial<Structure> = {}): Structure {
  return { id: 's-1', nom: 'EHPAD Test', token: 't-1', ...overrides } as Structure;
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

describe('buildChampsAcroFormPrompt — programme en cours', () => {
  it('affiche les exercices du programme actif', () => {
    const prompt = buildChampsAcroFormPrompt({
      champs: [],
      patient: participant(),
      structure: structure(),
      contratActif: null,
      programmes: [programmeV2()],
    });
    expect(prompt).toContain('Exercices principaux : Équilibre unipodal');
  });

  it('reprend tous les programmes actifs, pas seulement le premier', () => {
    const prompt = buildChampsAcroFormPrompt({
      champs: [], patient: participant(), structure: structure(), contratActif: null,
      programmes: [programmeV2(), programmeV2({ id: 'prog-2', nom: 'Programme marche' })],
    });
    expect(prompt).toContain('Titre : Programme équilibre');
    expect(prompt).toContain('Titre : Programme marche');
  });

  it('ne montre pas la ligne "Exercices principaux" sans aucun exercice', () => {
    const prompt = buildChampsAcroFormPrompt({
      champs: [], patient: participant(), structure: structure(), contratActif: null,
      programmes: [programmeV2({ seances: [] })],
    });
    expect(prompt).toContain('Titre : Programme équilibre');
    expect(prompt).not.toContain('Exercices principaux');
  });
});

describe('séances du contrat (audit du 2026-12-01 : comptées dans l\'agenda, plus dans le compteur figé)', () => {
  const contrat: Contrat = {
    id: 'c1', participantId: 'p1', dateDebut: '2026-09-01', dateFin: '2026-12-31', joursFixe: ['lun'],
    nbSeancesSemaine: 1, heureDebut: '10:00', dureeMinutes: 45, dureesSeances: [45], statut: 'actif',
    dateCreation: '2026-09-01', seancesRealiseesHistorique: 0,
  };

  it('le prompt reprend la progression fournie', () => {
    const prompt = buildChampsAcroFormPrompt({
      champs: [], patient: participant(), structure: structure(), contratActif: contrat, programmes: [],
      progression: { realisees: 7, aVenir: 3, total: 10 },
    });
    expect(prompt).toContain('Séances réalisées : 7 (3 encore planifiées)');
  });

  it('sans progression lue : « non disponible », jamais un chiffre inventé', () => {
    const prompt = buildChampsAcroFormPrompt({
      champs: [], patient: participant(), structure: structure(), contratActif: contrat, programmes: [],
    });
    expect(prompt).toContain('Séances réalisées : non disponible');
    expect(analyserDonneesDisponibles(participant(), contrat, []).nbSeancesRealisees).toBeNull();
    expect(analyserDonneesDisponibles(participant(), contrat, [], { realisees: 7, aVenir: 3, total: 10 }).nbSeancesRealisees).toBe(7);
  });
});
