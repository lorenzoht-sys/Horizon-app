import { describe, it, expect } from 'vitest';
import type { ProgrammeV2 } from '../types';
import {
  ongletFicheInitial, vueFicheInitiale, lienItineraire, couleurAvatar, calculerImc, prochaineSeanceDe, formatDateLongue,
  exercicesAffichesProgramme, joursDuProgramme, programmesEnCours, detailExercice, pourcentageObjectif,
} from './ficheBeneficiaire';

describe('ongletFicheInitial', () => {
  it('ouvre l’onglet demandé s’il existe', () => {
    expect(ongletFicheInitial('contrats')).toBe('contrats');
    expect(ongletFicheInitial('rappels')).toBe('rappels');
  });
  it('retombe sur les bilans sinon', () => {
    expect(ongletFicheInitial(null)).toBe('bilans');
    expect(ongletFicheInitial('inconnu')).toBe('bilans');
  });
});

describe('vueFicheInitiale (téléphone)', () => {
  it('ouvre le résumé par défaut', () => {
    expect(vueFicheInitiale(null)).toBe('resume');
    expect(vueFicheInitiale('inconnu')).toBe('resume');
  });
  it('suit les liens ?onglet= existants', () => {
    expect(vueFicheInitiale('bilans')).toBe('bilans');
    expect(vueFicheInitiale('contrats')).toBe('suivi');
  });
});

describe('lienItineraire', () => {
  it('est absent sans rue ou sans ville', () => {
    expect(lienItineraire({ adresseRue: ' ', adresseVille: 'Ville' })).toBeNull();
    expect(lienItineraire({ adresseRue: '1 rue A' })).toBeNull();
  });
  it('n’écrit pas « undefined » sans code postal', () => {
    expect(lienItineraire({ adresseRue: '1 rue A', adresseVille: 'Ville' })).toBe('https://maps.google.com/?q=1%20rue%20A%2C%20Ville');
  });
});

describe('couleurAvatar', () => {
  it('dépend du premier caractère de l’identifiant', () => {
    expect(couleurAvatar('a')).toBe('var(--color-teal)'); // 97 % 6 = 1
    expect(couleurAvatar('e')).toBe('#EC4899'); // 101 % 6 = 5
  });
  it('est stable pour un même premier caractère', () => {
    expect(couleurAvatar('0abc')).toBe(couleurAvatar('0xyz'));
    expect(couleurAvatar('0')).toBe('#1A5F9E'); // 48 % 6 = 0
  });
});

describe('calculerImc', () => {
  it('arrondit au dixième', () => {
    expect(calculerImc(170, 65)).toBe(22.5);
  });
  it('vaut null sans taille ou sans poids', () => {
    expect(calculerImc(undefined, 65)).toBeNull();
    expect(calculerImc(170, undefined)).toBeNull();
    expect(calculerImc(0, 65)).toBeNull();
  });
});

describe('prochaineSeanceDe', () => {
  const s = (id: string, participantId: string, date: string, statut: 'planifiee' | 'realisee' = 'planifiee') =>
    ({ id, participantId, date, statut });
  it('prend la plus proche séance planifiée du bénéficiaire, aujourd’hui compris', () => {
    const seances = [
      s('1', 'p1', '2026-12-20'), s('2', 'p1', '2026-12-14'), s('3', 'p2', '2026-12-15'),
      s('4', 'p1', '2026-12-13'), s('5', 'p1', '2026-12-15', 'realisee'),
    ];
    expect(prochaineSeanceDe(seances, 'p1', '2026-12-14')?.id).toBe('2');
  });
  it('vaut null sans séance à venir', () => {
    expect(prochaineSeanceDe([s('1', 'p1', '2026-12-01')], 'p1', '2026-12-14')).toBeNull();
  });
});

describe('formatDateLongue', () => {
  it('écrit la date en toutes lettres', () => {
    expect(formatDateLongue('2026-03-05')).toBe('5 mars 2026');
  });
});

function programmeV2(seances: ProgrammeV2['seances']): ProgrammeV2 {
  return {
    id: 'prog', participantId: 'p1', nom: 'Programme', type: 'domicile', actif: true,
    createdAt: '2026-01-01', seances, planning: [],
  };
}

describe('exercicesAffichesProgramme', () => {
  it('lit la V2, séances et exercices dans l’ordre, avec le nom de séance s’il y en a plusieurs', () => {
    const prog = programmeV2([
      { id: 'sB', programmeId: 'prog', nom: 'Séance B', ordre: 2, exercices: [
        { id: 'e3', seanceId: 'sB', nom: 'Marche', ordre: 1, dureeSecondes: 60 },
      ] },
      { id: 'sA', programmeId: 'prog', nom: 'Séance A', ordre: 1, exercices: [
        { id: 'e2', seanceId: 'sA', nom: 'Squat', ordre: 2, series: 3, repetitions: 10, conseilSecurite: 'Dos droit' },
        { id: 'e1', seanceId: 'sA', nom: 'Gainage', ordre: 1, series: 2, dureeSecondes: 30, description: 'Sur les genoux', conseilSecurite: 'ignoré' },
      ] },
    ]);
    expect(exercicesAffichesProgramme(prog)).toEqual([
      { id: 'e1', nom: 'Gainage', series: 2, repetitions: undefined, dureeSecondes: 30, notes: 'Sur les genoux', seanceNom: 'Séance A' },
      { id: 'e2', nom: 'Squat', series: 3, repetitions: 10, dureeSecondes: undefined, notes: 'Dos droit', seanceNom: 'Séance A' },
      { id: 'e3', nom: 'Marche', series: undefined, repetitions: undefined, dureeSecondes: 60, notes: undefined, seanceNom: 'Séance B' },
    ]);
  });
  it('n’indique pas la séance quand il n’y en a qu’une', () => {
    const prog = programmeV2([
      { id: 'sA', programmeId: 'prog', nom: 'Séance A', ordre: 1, exercices: [
        { id: 'e1', seanceId: 'sA', nom: 'Gainage', ordre: 1 },
      ] },
    ]);
    expect(exercicesAffichesProgramme(prog)[0].seanceNom).toBeUndefined();
  });
});

describe('programmes de la fiche (les mêmes que dans l’espace du bénéficiaire)', () => {
  it('garde tous les programmes actifs, dans l’ordre', () => {
    const p = (id: string, actif: boolean) => ({ ...programmeV2([]), id, actif });
    expect(programmesEnCours([p('a', true), p('b', false), p('c', true)]).map(x => x.id)).toEqual(['a', 'c']);
  });
  it('jours de la semaine, une fois chacun', () => {
    const planning = (['vendredi', 'lundi', 'lundi'] as const).map((jour, i) => ({ id: String(i), programmeId: 'prog', seanceId: 's', jour }));
    expect(joursDuProgramme({ planning })).toBe('Lun · Ven');
    expect(joursDuProgramme({ planning: [] })).toBe('Aucun jour prévu');
  });
});

describe('detailExercice', () => {
  it('séries × répétitions', () => {
    expect(detailExercice({ series: 3, repetitions: 10, dureeSecondes: 30 })).toBe('3 × 10');
  });
  it('séries × durée', () => {
    expect(detailExercice({ series: 2, dureeSecondes: 30 })).toBe('2 × 30s');
  });
  it('durée seule', () => {
    expect(detailExercice({ dureeSecondes: 45 })).toBe('45s');
  });
  it('vide sans données', () => {
    expect(detailExercice({ series: 3 })).toBe('');
    expect(detailExercice({})).toBe('');
  });
});

describe('pourcentageObjectif', () => {
  it('arrondit et plafonne à 100', () => {
    expect(pourcentageObjectif(1, 3)).toBe(33);
    expect(pourcentageObjectif(5, 4)).toBe(100);
    expect(pourcentageObjectif(0, 4)).toBe(0);
  });
});
