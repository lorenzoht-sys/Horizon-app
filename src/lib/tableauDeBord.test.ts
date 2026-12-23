import { describe, it, expect } from 'vitest';
import type { Bilan, Seance } from '../types';
import { apercuBilans,
  echeanceBilan, bilanAFaire, contextesBilans, prochainsBilans, resultatsCles, prochaineSeance, libelleRendezVous,
  seancesNonConfirmees, elementsATraiter, regrouperASurveiller,
} from './tableauDeBord';

const JOUR = '2026-11-23'; // lundi

function seance(id: string, date: string, heureDebut: string, statut: Seance['statut'] = 'planifiee', participantId = 'p1'): Seance {
  return { id, participantId, date, heureDebut, heureFin: `${String(Number(heureDebut.slice(0, 2)) + 1).padStart(2, '0')}:00`, dureeMinutes: 60, type: 'seance', statut, adresse: '' } as Seance;
}

describe('echeanceBilan', () => {
  it('demande un bilan initial quand il n’y en a aucun', () => {
    expect(echeanceBilan([], JOUR)).toEqual({ etat: 'initial', libelle: 'Bilan initial à faire' });
  });
  it('compte 3 mois après le dernier bilan quand la fiche ne règle rien', () => {
    expect(echeanceBilan([{ date: '2026-11-01' }], JOUR)).toEqual({ etat: 'a_jour', libelle: 'Dans 10 sem.' });
    expect(echeanceBilan([{ date: '2026-09-02' }], JOUR)).toEqual({ etat: 'bientot', libelle: 'Dans 9 j' });
    expect(echeanceBilan([{ date: '2026-08-23' }], JOUR)).toEqual({ etat: 'retard', libelle: 'À faire aujourd’hui' });
    expect(echeanceBilan([{ date: '2026-07-26' }], JOUR)).toEqual({ etat: 'retard', libelle: 'En retard de 4 sem.' });
  });
  it('suit la fréquence réglée sur la fiche (audit du 30/11 : 6 mois paraissait en retard à 3)', () => {
    expect(echeanceBilan([{ date: '2026-07-26' }], JOUR, { frequenceMois: 6 }).etat).toBe('a_jour');
    expect(echeanceBilan([{ date: '2026-10-23' }], JOUR, { frequenceMois: 1 })).toEqual({ etat: 'retard', libelle: 'À faire aujourd’hui' });
  });
  it('reste au dernier jour du mois (31/08 + 3 mois = 30/11)', () => {
    expect(echeanceBilan([{ date: '2026-08-31' }], JOUR)).toEqual({ etat: 'bientot', libelle: 'Dans 7 j' });
  });
  it('un bilan planifié dans l’agenda remplace le rappel par sa date', () => {
    expect(echeanceBilan([{ date: '2026-07-26' }], JOUR, { prochainPlanifie: '2026-12-04' })).toEqual({ etat: 'planifie', libelle: 'Prévu le 04/12' });
    expect(echeanceBilan([], JOUR, { prochainPlanifie: JOUR }).etat).toBe('planifie');
    // Un rendez-vous passé non confirmé ne compte pas comme planifié.
    expect(echeanceBilan([], JOUR, { prochainPlanifie: '2026-11-20' }).etat).toBe('initial');
  });
  it('suivi « aucun » : pas de rappel, mais un bilan posé dans l’agenda reste affiché', () => {
    expect(echeanceBilan([], JOUR, { suivi: 'aucun' })).toEqual({ etat: 'aucun', libelle: 'Pas de bilan prévu' });
    expect(bilanAFaire([{ date: '2026-01-01' }], JOUR, { suivi: 'aucun' })).toBe(false);
    expect(echeanceBilan([], JOUR, { suivi: 'aucun', prochainPlanifie: '2026-12-04' }).etat).toBe('planifie');
  });
  it('suivi ponctuel : échéance à la date choisie, close dès qu’un bilan est saisi dans le mois qui précède', () => {
    expect(echeanceBilan([], JOUR, { suivi: 'ponctuel', datePonctuel: '2026-12-01' })).toEqual({ etat: 'bientot', libelle: 'Dans 8 j' });
    expect(echeanceBilan([{ date: '2026-03-01' }], JOUR, { suivi: 'ponctuel', datePonctuel: '2026-11-02' }))
      .toEqual({ etat: 'retard', libelle: 'En retard de 3 sem.' });
    expect(echeanceBilan([{ date: '2026-11-10' }], JOUR, { suivi: 'ponctuel', datePonctuel: '2026-12-01' }))
      .toEqual({ etat: 'aucun', libelle: 'Bilan ponctuel fait' });
    expect(echeanceBilan([], JOUR, { suivi: 'ponctuel', datePonctuel: '2027-03-01' }).etat).toBe('a_jour');
  });
  it('un bénéficiaire archivé n’a plus d’échéance', () => {
    expect(echeanceBilan([], JOUR, { archive: true })).toEqual({ etat: 'aucun', libelle: 'Plus suivi' });
    expect(bilanAFaire([{ date: '2026-01-01' }], JOUR, { archive: true })).toBe(false);
  });
  it('prend le bilan le plus récent quel que soit l’ordre', () => {
    expect(echeanceBilan([{ date: '2026-11-01' }, { date: '2026-01-01' }], JOUR).etat).toBe('a_jour');
  });
  it('bilanAFaire suit la même règle', () => {
    expect(bilanAFaire([], JOUR)).toBe(true);
    expect(bilanAFaire([{ date: '2026-07-26' }], JOUR)).toBe(true);
    expect(bilanAFaire([{ date: '2026-11-01' }], JOUR)).toBe(false);
    expect(bilanAFaire([], JOUR, { prochainPlanifie: '2026-12-01' })).toBe(false);
  });
});

describe('contextesBilans et prochainsBilans', () => {
  let n = 0;
  const s = (participantId: string, date: string, type: Seance['type'], statut: Seance['statut'] = 'planifiee', categorieId?: string) =>
    ({ id: `s${++n}`, participantId, date, type, statut, categorieId });
  it('retient le prochain bilan planifié, séance violette « Bilan » comprise, jamais un annulé ; un passé reste à confirmer', () => {
    const ctx = contextesBilans(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd', archive: true }],
      [
        s('a', '2027-01-10', 'bilan'), s('a', '2026-12-15', 'bilan'),
        s('b', '2026-12-01', 'seance', 'planifiee', 'cat-bilan'), s('b', '2026-11-30', 'seance'),
        s('c', '2026-12-01', 'bilan', 'annulee'), s('c', '2026-11-01', 'bilan'),
      ],
      new Map([['c', { frequenceMois: 6 }]]),
      JOUR,
      'cat-bilan',
    );
    expect(ctx.get('a')).toEqual({ archive: undefined, prochainPlanifie: '2026-12-15', aSaisir: null, aConfirmer: null, seanceId: 's2' });
    expect(ctx.get('b')?.prochainPlanifie).toBe('2026-12-01');
    expect(ctx.get('c')).toEqual({ archive: undefined, frequenceMois: 6, prochainPlanifie: null, aSaisir: null, aConfirmer: '2026-11-01', seanceId: 's6' });
    expect(ctx.get('d')?.archive).toBe(true);
  });
  it('bilan fait dans l\'agenda sans fiche saisie : « résultats à saisir » (audit du 2026-12-01)', () => {
    const fait = { id: 'fait', participantId: 'a', date: '2026-11-20', type: 'bilan' as const, statut: 'realisee' as const };
    const lie = { id: 'lie', participantId: 'b', date: '2026-11-20', type: 'bilan' as const, statut: 'realisee' as const };
    const ancien = { id: 'ancien', participantId: 'c', date: '2026-09-01', type: 'bilan' as const, statut: 'realisee' as const };
    const memeJour = { id: 'meme', participantId: 'd', date: '2026-11-20', type: 'bilan' as const, statut: 'realisee' as const };
    const ctx = contextesBilans(
      [
        { id: 'a', bilans: [{ date: '2026-08-01' }] },
        { id: 'b', bilans: [{ date: '2026-11-20', seanceId: 'lie' }] },
        { id: 'c', bilans: [{ date: '2026-10-01' }] },
        { id: 'd', bilans: [{ date: '2026-11-20' }] },
      ],
      [fait, lie, ancien, memeJour],
      new Map(), JOUR,
    );
    expect(ctx.get('a')?.aSaisir).toBe('2026-11-20');
    expect(ctx.get('b')?.aSaisir).toBeNull();          // fiche liée
    expect(ctx.get('c')?.aSaisir).toBeNull();          // antérieur au dernier bilan saisi
    expect(ctx.get('d')?.aSaisir).toBeNull();          // saisi le même jour, sans lien (données d'avant le lien)
    const e = echeanceBilan([{ date: '2026-08-01' }], JOUR, ctx.get('a'));
    expect(e).toEqual({ etat: 'a_saisir', libelle: 'Résultats du 20/11 à saisir' });
    expect(bilanAFaire([{ date: '2026-08-01' }], JOUR, ctx.get('a'))).toBe(true);
  });
  it('bilan prévu, date passée : reste affiché jusqu’à la saisie ou l’annulation (Pierre, 21/12/2026)', () => {
    const prevu = { id: 'x', participantId: 'a', date: '2026-11-20', type: 'bilan' as const, statut: 'planifiee' as const };
    const suivant = { ...prevu, id: 'y', date: '2027-02-20' };
    const de = (bilans: { date: string; seanceId?: string }[], statut: Seance['statut'] = 'planifiee') =>
      echeanceBilan(bilans, JOUR, contextesBilans([{ id: 'a', bilans }], [{ ...prevu, statut }, suivant], new Map(), JOUR).get('a'));
    expect(de([{ date: '2026-11-01' }])).toEqual({ etat: 'a_confirmer', libelle: '20/11, à confirmer' });
    expect(de([{ date: '2026-11-21' }]).etat, 'saisi depuis, même sans lien').toBe('planifie');
    expect(de([{ date: '2026-11-01' }], 'annulee').etat).toBe('planifie');
    expect(bilanAFaire([], JOUR, { aConfirmer: '2026-11-20' })).toBe(true);
  });
  it('les bilans prévus gardent leur place sur l’accueil, même avec beaucoup de retards, du plus proche au plus lointain', () => {
    const retards = ['r1', 'r2', 'r3', 'r4', 'r5'].map(id => ({ id, bilans: [{ date: '2026-07-01' }] }));
    const liste = prochainsBilans(
      [...retards, { id: 'loin', bilans: [{ date: '2026-01-01' }] }, { id: 'proche', bilans: [{ date: '2026-09-01' }] }], JOUR,
      new Map([['loin', { prochainPlanifie: '2027-01-10', seanceId: 's-loin' }], ['proche', { prochainPlanifie: '2026-11-25' }]]),
    );
    expect(liste).toHaveLength(7);
    expect(liste.at(-1)).toMatchObject({ participantId: 'loin', seanceId: 's-loin' });
    expect(apercuBilans(liste).map(b => b.participantId)).toEqual(['r1', 'r2', 'proche', 'loin']);
    expect(apercuBilans(liste.slice(0, 5)).map(b => b.participantId)).toEqual(['r1', 'r2', 'r3', 'r4']);
  });
  it('résultats à saisir passent avant un bilan déjà planifié ; un archivé n\'a rien à saisir', () => {
    expect(echeanceBilan([], JOUR, { aSaisir: '2026-11-20', prochainPlanifie: '2027-01-10' }).etat).toBe('a_saisir');
    expect(echeanceBilan([], JOUR, { aSaisir: '2026-11-20', archive: true }).etat).toBe('aucun');
  });
  it('prochainsBilans écarte les archivés et place les bilans planifiés après les retards', () => {
    const liste = prochainsBilans(
      [{ id: 'retard', bilans: [{ date: '2026-07-01' }] }, { id: 'prevu', bilans: [{ date: '2026-06-01' }] }, { id: 'parti', bilans: [] }],
      JOUR,
      new Map([['prevu', { prochainPlanifie: '2026-12-01' }], ['parti', { archive: true }]]),
    );
    expect(liste.map(b => [b.participantId, b.etat])).toEqual([['retard', 'retard'], ['prevu', 'planifie']]);
  });
});

describe('resultatsCles', () => {
  const base = {
    tug3m: 9, chairStand30: 13, handGrip: { droite: 21, gauche: null },
    tm6: { distanceMetres: 410 },
  } as unknown as Bilan;

  it('donne les quatre résultats avec leur niveau', () => {
    const r = resultatsCles(base);
    expect(r.map(x => x.cle)).toEqual(['tug', 'lever', 'grip', 'tm6']);
    // Normes de norms.ts : TUG 9 s → note 4 (dans la norme) ; TM6 410 m → note 4.
    expect(r[0]).toMatchObject({ valeur: '9 s', niveau: 'norme' });
    expect(r[3]).toMatchObject({ valeur: '410 m', niveau: 'norme' });
    expect(resultatsCles({ ...base, tug3m: 12 } as Bilan)[0].niveau).toBe('surveiller');
    expect(resultatsCles({ ...base, tug3m: 25 } as Bilan)[0].niveau).toBe('difficulte');
  });
  it('omet un test non fait au lieu d’afficher 0', () => {
    expect(resultatsCles({ ...base, tug3m: null } as Bilan).map(x => x.cle)).toEqual(['lever', 'grip', 'tm6']);
  });
  it('ne colore pas un TM6 en pas (aucune norme commune avec les mètres)', () => {
    const r = resultatsCles({ ...base, tm6: { mode: 'stepper', repetitions: 650, distanceMetres: null } } as unknown as Bilan);
    expect(r.at(-1)?.niveau).toBeNull();
  });
  it('rien sans bilan', () => {
    expect(resultatsCles(undefined)).toEqual([]);
  });
});

describe('prochaineSeance', () => {
  const liste = [
    seance('passee', JOUR, '08:00'),
    seance('annulee', JOUR, '15:00', 'annulee'),
    seance('apres', '2026-11-25', '09:00'),
    seance('ce-soir', JOUR, '17:00'),
    seance('autre', JOUR, '16:00', 'planifiee', 'p2'),
  ];
  it('prend la première séance planifiée à venir de ce bénéficiaire', () => {
    expect(prochaineSeance(liste, 'p1', JOUR, '10:00')?.id).toBe('ce-soir');
    expect(prochaineSeance(liste, 'p1', JOUR, '18:00')?.id).toBe('apres');
  });
});

describe('libelleRendezVous', () => {
  it('parle comme un agenda', () => {
    expect(libelleRendezVous({ date: JOUR, heureDebut: '14:30:00' }, JOUR)).toBe('Aujourd’hui · 14:30');
    expect(libelleRendezVous({ date: '2026-11-24', heureDebut: '09:00' }, JOUR)).toBe('Demain · 09:00');
    expect(libelleRendezVous({ date: '2026-11-26', heureDebut: '09:00' }, JOUR)).toBe('Jeu. 26 · 09:00');
  });
});

describe('seancesNonConfirmees', () => {
  it('séances passées encore planifiées, sans limite de date (retour de Pierre)', () => {
    const r = seancesNonConfirmees([
      seance('hier', '2026-11-22', '10:00'),
      seance('faite', '2026-11-22', '11:00', 'realisee'),
      seance('vieille', '2026-08-01', '10:00'),
      seance('matin', JOUR, '08:00'),
      seance('plus-tard', JOUR, '15:00'),
    ], JOUR, '12:00');
    expect(r.map(s => s.id).sort()).toEqual(['hier', 'matin', 'vieille']);
  });
});

describe('elementsATraiter', () => {
  const vide = { douleurs: [], ressentis: [], brouillons: [], contratsARenouveler: [] };
  it('ne montre rien quand tout est à jour', () => {
    expect(elementsATraiter(vide)).toEqual([]);
  });
  it('regroupe les points dans l’ordre santé, administratif', () => {
    const l = elementsATraiter({
      douleurs: [{ id: 'd', nom: 'C D', date: '2026-11-20', texte: '« mal au dos »' }],
      ressentis: [{ id: 'r', nom: 'A B' }],
      brouillons: [{ participantId: 'b', nom: 'C D', etape: 1 }],
      contratsARenouveler: [{ id: 'k', participantId: 'c', nom: 'E F', joursRestants: 1 }],
    });
    expect(l.map(x => x.type)).toEqual(['douleur', 'ressentis', 'brouillon', 'contrat']);
    expect(l[0].gravite).toBe('haute');
    expect(l[0].detail).toBe('C D · le 20/11, « mal au dos »');
    expect(l[0].lien).toBe('/participant/d?onglet=assiduite');
    expect(l[2].detail).toBe('C D · arrêté à l’étape 2');
    expect(l[3].detail).toBe('E F · dans 1 jour');
    expect(l[3].lien).toBe('/participant/c?onglet=contrats&poursuivre=k');
  });
});

describe('regrouperASurveiller', () => {
  it('une pastille par type, la santé d’abord, avec le nombre accordé', () => {
    const l = elementsATraiter({
      douleurs: [{ id: 'd', nom: 'C D', date: '2026-11-20', texte: '« mal au dos »' }],
      ressentis: [{ id: 'r', nom: 'A B' }],
      brouillons: [{ participantId: 'b1', nom: 'C D', etape: 1 }, { participantId: 'b2', nom: 'E F', etape: 2 }],
      contratsARenouveler: [{ id: 'k', participantId: 'c', nom: 'G H', joursRestants: 3 }],
    });
    const g = regrouperASurveiller(l);
    expect(g.map(x => x.libelle)).toEqual(['1 douleur signalée', '1 bénéficiaire aux ressentis dégradés', '2 bilans commencés', '1 contrat bientôt terminé']);
    expect(g[0].gravite).toBe('haute');
    expect(g[2].elements.map(e => e.lien)).toEqual(['/participant/b1/bilan/new', '/participant/b2/bilan/new']);
  });
});
