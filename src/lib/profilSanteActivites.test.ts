import { describe, it, expect } from 'vitest';
import type { ActiviteHistorique, AntecedentMedical } from '../types';
import {
  historiqueActivites, rubriquesHeritees, activitesPreferees, activitesNonAimees,
  pathologiesChroniquesAReprendre, pathologieDepuisAntecedent, sousLignePathologie, resumeActivites, nettoyer, classementNettoye,
} from './profilSanteActivites';

describe('historiqueActivites', () => {
  it("reprend les deux anciennes rubriques sans perte : en cours, terminées, période et niveau", () => {
    const h = historiqueActivites({
      activitesActuelles: ['🚶 Marche / Randonnée', 'Pilates du mardi'],
      activitesPrecedentes: [{ nom: '🎾 Raquettes (tennis, badminton, ping-pong)', periode: 'jusqu\'à 45 ans', niveau: 'Compétition' }],
    });
    expect(h).toEqual([
      { id: 'ancienne-actuelle-0', categorie: 'Marche et randonnée', nom: 'Marche et randonnée', enCours: true },
      { id: 'ancienne-actuelle-1', nom: 'Pilates du mardi', enCours: true },
      { id: 'ancienne-precedente-0', categorie: 'Sports de raquette', nom: 'Sports de raquette', enCours: false, debut: 'jusqu\'à 45 ans', niveau: 'Compétition' },
    ]);
  });

  it("garde l'historique enregistré tel quel", () => {
    const historique: ActiviteHistorique[] = [{ id: 'a', nom: 'Aquagym', categorie: 'Activités aquatiques', enCours: true }];
    expect(historiqueActivites({ historique, activitesActuelles: ['Autre chose'] })).toBe(historique);
  });
});

describe('rubriquesHeritees', () => {
  it('réécrit les anciennes rubriques pour les écrans qui les lisent', () => {
    const r = rubriquesHeritees([
      { id: 'a', categorie: 'Sports de raquette', nom: 'Tennis de table', enCours: true },
      { id: 'b', nom: 'Handball', enCours: false, debut: 'entre 20 et 30 ans', fin: '2005', niveau: 'Loisir' },
      { id: 'c', nom: '', enCours: false },
    ]);
    expect(r).toEqual({
      activitesActuelles: ['Tennis de table'],
      activitesPrecedentes: [{ nom: 'Handball', periode: 'entre 20 et 30 ans – 2005', niveau: 'Loisir' }],
    });
  });
});

describe('préférences', () => {
  const h: ActiviteHistorique[] = [
    { id: 'velo', nom: 'Vélo', enCours: false, appreciation: 'aime_bien' },
    { id: 'marche', nom: 'Marche nordique', enCours: true, appreciation: 'aime_beaucoup' },
    { id: 'tennis', nom: 'Tennis de table', enCours: false, appreciation: 'aime_beaucoup' },
    { id: 'muscu', nom: 'Musculation en salle', enCours: false, appreciation: 'naime_pas' },
    { id: 'nage', nom: 'Natation', enCours: false },
  ];

  it('suit le classement du praticien, puis les autres appréciées (aime beaucoup d’abord)', () => {
    expect(activitesPreferees(h, ['tennis', 'velo']).map(a => a.id)).toEqual(['tennis', 'velo', 'marche']);
    expect(activitesPreferees(h, undefined).map(a => a.id)).toEqual(['marche', 'tennis', 'velo']);
  });

  it('une activité retirée des appréciées quitte le classement', () => {
    expect(activitesPreferees(h, ['muscu', 'nage', 'velo']).map(a => a.id)).toEqual(['velo', 'marche', 'tennis']);
  });

  it('les activités non aimées sont listées à part', () => {
    expect(activitesNonAimees(h).map(a => a.id)).toEqual(['muscu']);
  });
});

describe('pathologies chroniques des antécédents', () => {
  const antecedents: AntecedentMedical[] = [
    { id: '1', type: 'pathologie_chronique', titre: 'Diabète de type 2', date: '2015', consequence: 'neuropathie' },
    { id: '2', type: 'fracture', titre: 'Poignet' },
    { id: '3', type: 'chirurgie', typesAssocies: ['pathologie_chronique'], titre: 'BPCO' },
  ];

  it('propose celles qui ne sont pas déjà des pathologies actuelles, sans doublon', () => {
    expect(pathologiesChroniquesAReprendre(antecedents, []).map(a => a.id)).toEqual(['1', '3']);
    expect(pathologiesChroniquesAReprendre(antecedents, [{ id: 'p', nom: 'diabète de type 2' }]).map(a => a.id)).toEqual(['3']);
  });

  it('reprend nom, date et retentissement', () => {
    expect(pathologieDepuisAntecedent(antecedents[0])).toMatchObject({ nom: 'Diabète de type 2', diagnostic: '2015', retentissement: 'neuropathie' });
  });
});

describe('affichage dans la fiche', () => {
  it('résume une pathologie, la date de diagnostic avant l’ancienneté', () => {
    expect(sousLignePathologie({ id: 'p', nom: 'HTA', categorie: 'Cardiovasculaire', severite: 'Modérée', diagnostic: '2015', anciennete: 'depuis 10 ans' }))
      .toBe('Cardiovasculaire · modérée · diagnostic 2015');
    expect(sousLignePathologie({ id: 'p', nom: 'HTA', anciennete: 'depuis 10 ans' })).toBe('depuis 10 ans');
    expect(sousLignePathologie({ id: 'p', nom: 'HTA' })).toBe('');
  });

  it('résume les activités, y compris une fiche saisie avant le 21/12/2026', () => {
    expect(resumeActivites({ activitesActuelles: ['🚶 Marche / Randonnée'] }, ['🏊 Natation'])).toEqual({
      enCours: ['Marche et randonnée'], preferees: [], nonAimees: [], aDecouvrir: ['Natation'],
    });
    expect(resumeActivites({
      historique: [
        { id: 'a', nom: 'Vélo', enCours: true, appreciation: 'aime_bien' },
        { id: 'b', nom: 'Tennis de table', enCours: false, appreciation: 'aime_beaucoup' },
        { id: 'c', nom: 'Natation', enCours: false, appreciation: 'naime_pas_du_tout' },
      ],
      classementPreferences: ['a'],
    }, undefined)).toEqual({ enCours: ['Vélo'], preferees: ['Vélo', 'Tennis de table'], nonAimees: ['Natation'], aDecouvrir: [] });
  });
});

describe('nettoyer', () => {
  it('retire un champ facultatif vidé, jamais un champ obligatoire', () => {
    expect(nettoyer({ id: 'p', nom: 'HTA', severite: 'Légère' }, { severite: '', nom: '' })).toEqual({ id: 'p', nom: '' });
  });
});

describe('cas limites relevés en relecture (#336)', () => {
  it("un antécédent chronique sans titre n'est plus reproposé une fois repris, même renommé", () => {
    const sansTitre: AntecedentMedical = { id: 'x', type: 'pathologie_chronique' };
    const reprise = pathologieDepuisAntecedent(sansTitre);
    expect(reprise).toMatchObject({ nom: 'Pathologie chronique', antecedentOrigine: 'x' });
    expect(pathologiesChroniquesAReprendre([sansTitre], [{ ...reprise, nom: 'Polyarthrite' }])).toEqual([]);
  });

  it('le classement perd les activités supprimées et ses doublons', () => {
    const h: ActiviteHistorique[] = [{ id: 'a', nom: 'Vélo', enCours: true, appreciation: 'aime_bien' }];
    expect(classementNettoye(['b', 'a', 'a'], h)).toEqual(['a']);
    expect(classementNettoye(undefined, h)).toBeUndefined();
    expect(activitesPreferees(h, ['a', 'a']).map(x => x.id)).toEqual(['a']);
  });

  it('une ancienne valeur mal formée ne fait pas planter la lecture', () => {
    const malFormee = { activitesActuelles: [null, 'Marche'], activitesPrecedentes: [{}, { nom: 'Judo' }] } as unknown;
    expect(historiqueActivites(malFormee as Parameters<typeof historiqueActivites>[0]).map(a => a.nom)).toEqual(['Marche', 'Judo']);
  });
});
