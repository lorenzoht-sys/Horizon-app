import { describe, it, expect } from 'vitest';
import { payloadCreationProgramme } from './creationProgramme';

const exercice = {
  nom: 'Squat', categorie: '', description: '', conseilSecurite: '',
  series: 3, repetitions: 10, dureeSecondes: 30,
};

describe('payloadCreationProgramme', () => {
  it('omet les champs vides et applique le mode de chaque exercice', () => {
    const payload = payloadCreationProgramme({
      nom: 'Programme', type: 'domicile', objectif: '', objectifSeancesAutonomes: ' 12 ',
      messageMotivation: 'Courage', planning: { lundi: 't1' },
      seances: [{ tempId: 't1', nom: 'Séance A', exercices: [
        { ...exercice, mode: 'reps', categorie: 'force', exerciceId: 'squat', niveau: '2' },
        { ...exercice, mode: 'duree', description: 'Tenir' },
        { ...exercice, mode: 'total', conseilSecurite: 'Respirer', exerciceId: '' },
      ] }],
    });
    expect(payload).toEqual({
      nom: 'Programme', objectif: undefined, objectifSeancesAutonomes: 12, messageMotivation: 'Courage',
      type: 'domicile', planning: { lundi: 't1' },
      seances: [{ tempId: 't1', nom: 'Séance A', exercices: [
        { nom: 'Squat', categorie: 'force', description: undefined, conseilSecurite: undefined, series: 3, repetitions: 10, dureeSecondes: undefined, exerciceId: 'squat', niveau: '2' },
        { nom: 'Squat', categorie: undefined, description: 'Tenir', conseilSecurite: undefined, series: 3, repetitions: undefined, dureeSecondes: 30, exerciceId: undefined, niveau: undefined },
        { nom: 'Squat', categorie: undefined, description: undefined, conseilSecurite: 'Respirer', series: undefined, repetitions: undefined, dureeSecondes: 30, exerciceId: undefined, niveau: undefined },
      ] }],
    });
  });
  it('transmet l\'identifiant d\'un exercice existant (modification en place)', () => {
    const payload = payloadCreationProgramme({
      nom: 'P', type: 'domicile', objectif: '', objectifSeancesAutonomes: '', messageMotivation: '', planning: {},
      seances: [{ tempId: 's1', nom: 'A', exercices: [{ ...exercice, mode: 'reps', tempId: 'ex-en-base' }, { ...exercice, mode: 'reps' }] }],
    });
    expect(payload.seances[0].exercices.map(e => e.tempId)).toEqual(['ex-en-base', undefined]);
  });
  it('ignore un objectif de séances autonomes vide, nul ou négatif', () => {
    const base = { nom: 'P', type: 'domicile' as const, objectif: 'Marcher', messageMotivation: '', planning: {}, seances: [] };
    expect(payloadCreationProgramme({ ...base, objectifSeancesAutonomes: '  ' }).objectifSeancesAutonomes).toBeUndefined();
    expect(payloadCreationProgramme({ ...base, objectifSeancesAutonomes: '0' }).objectifSeancesAutonomes).toBeUndefined();
    expect(payloadCreationProgramme({ ...base, objectifSeancesAutonomes: '-2' }).objectifSeancesAutonomes).toBeUndefined();
    expect(payloadCreationProgramme({ ...base, objectifSeancesAutonomes: '' }).objectif).toBe('Marcher');
  });
});
