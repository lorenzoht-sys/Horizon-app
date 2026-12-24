import { describe, it, expect } from 'vitest';
import {
  EMPTY_WIZARD, newExercice, modeDepuisNiveau, defaultsFromLibrary, defaultNiveauForPatient, filtrerExercices,
  categorieDbDepuisLibelle, patchMajSeance, patchAjouterSeance, patchSupprimerSeance, patchAjouterExercice,
  patchMajExercice, patchSupprimerExercice, patchDeplacerExercice, patchDupliquerExercice, patchRemplacerExercice,
  patchDeplacerSeance, patchDupliquerSeance, premiereErreur, patchAjouterModele, seancesSansJour, versSeancesModele, erreurEtape, libelleQuantite,
  type FormExercice, type WizardData,
} from './programmeWizard';
import type { Exercice, NiveauConfig, ProgrammeModele } from '../types';

// Fige le comportement du wizard de programme (ProgrammeWizard.tsx) au moment
// de son découpage (décembre 2026, lots Q-11/Q-71).

function exercice(extra: Partial<Exercice> = {}): Exercice {
  return {
    id: 'x1', nom: 'Marche talon-pointe', categorie: 'equilibre', description: 'Avancer en ligne',
    niveaux: { debutant: '', intermediaire: '', avance: '' }, dureeEstimeeMinutes: 5, ...extra,
  };
}

function niveau(extra: Partial<NiveauConfig> = {}): NiveauConfig {
  return { series: 3, repetitions: 12, duree_secondes: null, description: '', conseil: '', ...extra };
}

function formEx(tempId: string, extra: Partial<FormExercice> = {}): FormExercice {
  return { ...newExercice(), tempId, ...extra };
}

function wizard(extra: Partial<WizardData> = {}): WizardData {
  return { ...EMPTY_WIZARD, ...extra };
}

describe('newExercice', () => {
  it('valeurs par défaut et identifiant unique', () => {
    const a = newExercice();
    const b = newExercice();
    expect(a).toMatchObject({ nom: '', categorie: 'Équilibre', mode: 'reps', series: 3, repetitions: 10, dureeSecondes: 30 });
    expect(a.tempId).not.toBe(b.tempId);
  });
});

describe('modeDepuisNiveau', () => {
  it('répétitions, sinon durée par série, sinon durée totale', () => {
    expect(modeDepuisNiveau({ series: 1, repetitions: 8 })).toBe('reps');
    expect(modeDepuisNiveau({ series: 2, repetitions: null })).toBe('duree');
    expect(modeDepuisNiveau({ series: 1, repetitions: null })).toBe('total');
  });
});

describe('defaultsFromLibrary', () => {
  it('avec configuration du niveau', () => {
    const ex = exercice({
      consigneSecurite: 'Près d’un mur',
      niveau_config: { '1': niveau({ series: 1, repetitions: null, duree_secondes: 45 }), '2': niveau(), '3': niveau() },
    });
    expect(defaultsFromLibrary(ex, '1')).toEqual({
      nom: 'Marche talon-pointe', categorie: 'Équilibre', description: 'Avancer en ligne', conseilSecurite: 'Près d’un mur',
      mode: 'total', series: 1, repetitions: 10, dureeSecondes: 45, exerciceId: 'x1', niveau: '1',
    });
    expect(defaultsFromLibrary(ex)).toMatchObject({ mode: 'reps', series: 3, repetitions: 12, dureeSecondes: 30, niveau: '2' });
  });

  it('sans configuration : selon la catégorie', () => {
    expect(defaultsFromLibrary(exercice({ categorie: 'endurance' }))).toMatchObject({ categorie: 'Endurance', mode: 'total', series: 1, dureeSecondes: 60 });
    expect(defaultsFromLibrary(exercice({ categorie: 'mobilite' }))).toMatchObject({ categorie: 'Souplesse', mode: 'duree', series: 3, dureeSecondes: 30 });
    expect(defaultsFromLibrary(exercice({ categorie: 'force' }), '3')).toMatchObject({ categorie: 'Force', mode: 'reps', series: 3, repetitions: 10, dureeSecondes: 60, niveau: '3' });
    expect(defaultsFromLibrary(exercice({ categorie: 'memoire' }))).toMatchObject({ categorie: 'Coordination', conseilSecurite: '' });
  });
});

describe('defaultNiveauForPatient', () => {
  it('modéré par défaut', () => {
    expect(defaultNiveauForPatient()).toBe('2');
    expect(defaultNiveauForPatient({ bilans: [] })).toBe('2');
  });

  it('facile si le dernier TUG renseigné dépasse 20 s', () => {
    expect(defaultNiveauForPatient({ bilans: [
      { date: '2026-01-01', tug3m: 25 },
      { date: '2026-06-01', tug3m: null },
    ] })).toBe('1');
    expect(defaultNiveauForPatient({ bilans: [
      { date: '2026-01-01', tug3m: 25 },
      { date: '2026-06-01', tug3m: 20 },
    ] })).toBe('2');
  });

  it('facile pour un fauteuil ou une hémiplégie', () => {
    expect(defaultNiveauForPatient({ bilans: [], profilHandicap: 'fauteuil_roulant' })).toBe('1');
    expect(defaultNiveauForPatient({ bilans: [], profilHandicap: 'avc_hemiplegie' })).toBe('1');
    expect(defaultNiveauForPatient({ bilans: [], profilHandicap: 'parkinson' })).toBe('2');
  });
});

describe('filtrerExercices', () => {
  const a = exercice({ id: 'a', nom: 'Squat', categorie: 'force', description: '' });
  const b = exercice({ id: 'b', nom: 'Étirement', categorie: 'mobilite', description: 'Ischio-jambiers', profilsCompatibles: ['parkinson'] });
  const c = exercice({ id: 'c', nom: 'Marche', categorie: 'endurance', profilsCompatibles: [] });
  const tous = [a, b, c];
  const ids = (l: Exercice[]) => l.map(e => e.id);

  it('sans filtre : tout', () => {
    expect(ids(filtrerExercices(tous, '', 'Tous', 'tous'))).toEqual(['a', 'b', 'c']);
  });

  it('recherche sur le nom ou la description, insensible à la casse', () => {
    expect(ids(filtrerExercices(tous, 'ISCHIO', 'Tous', 'tous'))).toEqual(['b']);
    expect(ids(filtrerExercices(tous, 'squ', 'Tous', 'tous'))).toEqual(['a']);
  });

  it('catégorie : Souplesse couvre aussi mobilité', () => {
    expect(ids(filtrerExercices(tous, '', 'Souplesse', 'tous'))).toEqual(['b']);
    expect(ids(filtrerExercices(tous, '', 'Inconnue', 'tous'))).toEqual([]);
  });

  it('profil : un exercice sans profil déclaré reste proposé', () => {
    expect(ids(filtrerExercices(tous, '', 'Tous', 'sep'))).toEqual(['a', 'c']);
    expect(ids(filtrerExercices(tous, '', 'Tous', 'parkinson'))).toEqual(['a', 'b', 'c']);
  });
});

describe('categorieDbDepuisLibelle', () => {
  it('première clé correspondante, equilibre à défaut', () => {
    expect(categorieDbDepuisLibelle('Souplesse')).toBe('mobilite');
    expect(categorieDbDepuisLibelle('Coordination')).toBe('memoire');
    expect(categorieDbDepuisLibelle('Autre')).toBe('equilibre');
  });
});

describe('patchs de l’étape 2', () => {
  const s1 = { tempId: 't1', nom: 'Séance A', exercices: [formEx('e1'), formEx('e2')] };
  const s2 = { tempId: 't2', nom: 'Séance B', exercices: [] };
  const data = wizard({ seances: [s1, s2], planning: { lundi: 't1', mardi: 't2', mercredi: 't1' } });

  it('ajouter un bloc : lettre suivante', () => {
    const { seances } = patchAjouterSeance(data);
    expect(seances?.map(s => s.nom)).toEqual(['Séance A', 'Séance B', 'Séance C']);
    expect(seances?.[2].exercices).toEqual([]);
  });

  it('renommer un bloc', () => {
    expect(patchMajSeance(data, 1, { nom: 'Bis' }).seances?.map(s => s.nom)).toEqual(['Séance A', 'Bis']);
  });

  it('supprimer un bloc libère ses jours planifiés', () => {
    expect(patchSupprimerSeance(data, 0)).toEqual({ seances: [s2], planning: { lundi: null, mardi: 't2', mercredi: null } });
    expect(data.planning).toEqual({ lundi: 't1', mardi: 't2', mercredi: 't1' });
  });

  it('exercices : ajouter, modifier, supprimer dans le bon bloc', () => {
    const e3 = formEx('e3');
    expect(patchAjouterExercice(data, 1, e3).seances?.[1].exercices).toEqual([e3]);
    expect(patchMajExercice(data, 0, 1, { nom: 'Gainage' }).seances?.[0].exercices.map(e => e.nom)).toEqual(['', 'Gainage']);
    expect(patchSupprimerExercice(data, 0, 0).seances?.[0].exercices.map(e => e.tempId)).toEqual(['e2']);
    expect(s1.exercices).toHaveLength(2);
  });

  it('monter ou descendre un exercice, sans effet au bord ni dans les autres blocs', () => {
    const ids = (p: Partial<WizardData>, i = 0) => p.seances?.[i].exercices.map(e => e.tempId);
    expect(ids(patchDeplacerExercice(data, 0, 1, -1))).toEqual(['e2', 'e1']);
    expect(ids(patchDeplacerExercice(data, 0, 0, 1))).toEqual(['e2', 'e1']);
    expect(patchDeplacerExercice(data, 0, 0, -1), 'tout en haut').toEqual({});
    expect(ids(patchDeplacerExercice(data, 0, 1, -1), 1)).toEqual(ids(data, 1));
    expect(s1.exercices.map(e => e.tempId)).toEqual(['e1', 'e2']);
  });
});

describe('édition rapide (Pierre, 24/12/2026)', () => {
  const ex = (tempId: string, nom = tempId) => ({ ...newExercice(), tempId, nom });
  const data = wizard({
    nom: 'P', planning: { lundi: 'A' },
    seances: [{ tempId: 'A', nom: 'A', exercices: [ex('a1'), ex('a2')] }, { tempId: 'B', nom: 'B', exercices: [ex('b1')] }],
  });
  const plan = (p: Partial<WizardData>) => p.seances!.map(s => `${s.nom}:${s.exercices.map(e => e.nom).join(',')}`);

  it('les flèches font passer un exercice d’un bloc à l’autre', () => {
    expect(plan(patchDeplacerExercice(data, 0, 1, 1))).toEqual(['A:a1', 'B:a2,b1']);
    expect(plan(patchDeplacerExercice(data, 1, 0, -1))).toEqual(['A:a1,a2,b1', 'B:']);
    expect(patchDeplacerExercice(data, 1, 0, 1), 'tout en bas').toEqual({});
  });
  it('dupliquer et remplacer un exercice : nouvel identifiant, même place', () => {
    const d = patchDupliquerExercice(data, 0, 0).seances![0].exercices;
    expect(d.map(e => e.nom)).toEqual(['a1', 'a1', 'a2']);
    expect(new Set(d.map(e => e.tempId)).size).toBe(3);
    expect(plan(patchRemplacerExercice(data, 0, 0, ex('n')))).toEqual(['A:n,a2', 'B:b1']);
  });
  it('déplacer et dupliquer un bloc ; la copie n’a pas de jour', () => {
    expect(plan(patchDeplacerSeance(data, 0, 1))).toEqual(['B:b1', 'A:a1,a2']);
    expect(patchDeplacerSeance(data, 0, -1)).toEqual({});
    const copie = patchDupliquerSeance(data, 0);
    expect(plan(copie)).toEqual(['A:a1,a2', 'A (copie):a1,a2', 'B:b1']);
    expect(copie.planning).toBeUndefined();
    expect(copie.seances![1].exercices[0].tempId).not.toBe('a1');
  });
  it('enregistrer depuis n’importe quelle étape : la première à corriger', () => {
    expect(premiereErreur(data)).toBeNull();
    expect(premiereErreur({ ...data, nom: '' })).toEqual({ step: 1, message: 'Donnez un nom au programme' });
    expect(premiereErreur(wizard({ nom: 'P', seances: [{ tempId: 't', nom: '', exercices: [] }] }))?.step).toBe(2);
  });
});

describe('erreurEtape', () => {
  it('nom obligatoire à l’étape 1, selon programme ou modèle', () => {
    expect(erreurEtape(1, wizard({ nom: '  ' }))).toBe('Donnez un nom au programme');
    expect(erreurEtape(1, wizard({ nom: '' }), true)).toBe('Donnez un nom au modèle');
    expect(erreurEtape(1, wizard({ nom: 'P' }))).toBeNull();
  });

  it('chaque bloc nommé à l’étape 2', () => {
    const seances = [{ tempId: 't', nom: ' ', exercices: [] }];
    expect(erreurEtape(2, wizard({ seances }))).toBe('Donnez un nom à chaque bloc de séance');
    expect(erreurEtape(3, wizard({ seances }))).toBeNull();
  });
});

describe('libelleQuantite', () => {
  it('selon le mode', () => {
    expect(libelleQuantite({ mode: 'reps', series: 3, repetitions: 10, dureeSecondes: 30 })).toBe('3 × 10 rép.');
    expect(libelleQuantite({ mode: 'duree', series: 2, repetitions: 10, dureeSecondes: 30 })).toBe('2 × 30s');
    expect(libelleQuantite({ mode: 'total', series: 2, repetitions: 10, dureeSecondes: 90 })).toBe('90s');
  });
});

describe('ajouter un modèle à un programme (23/12/2026)', () => {
  const modele: ProgrammeModele = {
    id: 'm', nom: 'Marche', type: 'domicile', createdAt: '',
    seances: [
      { id: 'b', modeleId: 'm', nom: 'Marche B', ordre: 1, exercices: [] },
      { id: 'a', modeleId: 'm', nom: 'Marche A', ordre: 0, exercices: [
        { id: 'e2', seanceId: 'a', nom: 'Retour au calme', dureeSecondes: 60, ordre: 1 },
        { id: 'e1', seanceId: 'a', nom: 'Marche rapide', series: 2, dureeSecondes: 120, ordre: 0 },
      ] },
    ],
    planning: [{ id: 'p1', modeleId: 'm', seanceId: 'a', jour: 'lundi' }, { id: 'p2', modeleId: 'm', seanceId: 'a', jour: 'mardi' }],
  };
  const avant = wizard({ nom: 'Équilibre', seances: [{ tempId: 's1', nom: 'Séance A', exercices: [formEx('x')] }], planning: { lundi: 's1', mercredi: null } });
  const apres = { ...avant, ...patchAjouterModele(avant, versSeancesModele(modele)) };

  it('ajoute à la suite sans toucher à l’existant, dans l’ordre du modèle', () => {
    expect(apres.nom).toBe('Équilibre');
    expect(apres.seances[0]).toBe(avant.seances[0]);
    expect(apres.seances.map(s => s.nom)).toEqual(['Séance A', 'Marche A', 'Marche B']);
    expect(apres.seances[1].exercices.map(e => [e.nom, e.mode, e.dureeSecondes])).toEqual([['Marche rapide', 'duree', 120], ['Retour au calme', 'total', 60]]);
  });
  it('ne prend que les jours libres', () => {
    expect(apres.planning).toEqual({ lundi: 's1', mercredi: null, mardi: apres.seances[1].tempId });
  });
  it('crée des copies : jamais les identifiants du modèle, même ajouté deux fois', () => {
    const deux = { ...apres, ...patchAjouterModele(apres, versSeancesModele(modele)) };
    const ids = deux.seances.flatMap(s => [s.tempId, ...s.exercices.map(e => e.tempId)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('a');
  });
  it('signale les séances sans jour', () => {
    expect(seancesSansJour(apres).map(s => s.nom)).toEqual(['Marche B']);
  });
});
