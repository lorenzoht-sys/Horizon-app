import { describe, it, expect } from 'vitest';
import {
  filtrerBeneficiaires, libelleFiltreZones, construireEvenementsCalendrier, nomBeneficiaireDe,
  messageConflits, evenementFantome, styleCreneau, styleEvenementCalendrier,
  seancesACreerDepuisDepot, titreSemaine, messageSeancesPlanifiees, seanceReportee, contratDeSeance,
} from './agendaV2';
import type { CalEvent } from './agendaCommun';
import type { Seance, Participant, Contrat, CoursCollectif, ParticipationCoursCollectif, EvenementAgenda, Indisponibilite } from '../types';

// Fige le comportement de l'agenda desktop (AgendaV2Page.tsx) au moment de
// son découpage (décembre 2026, lots Q-11/Q-71). Noms fictifs.

function participant(id: string, prenom: string, nom: string, extra: Partial<Participant> = {}): Participant {
  return { id, prenom, nom, dateNaissance: '1950-01-01', dateCreation: '2026-01-01', bilans: [], ...extra };
}

function seance(extra: Partial<Seance> = {}): Seance {
  return {
    id: 's1', participantId: 'p1', date: '2026-10-05', heureDebut: '09:00', heureFin: '09:45',
    dureeMinutes: 45, type: 'seance', statut: 'planifiee', adresse: '', ...extra,
  };
}

function contrat(extra: Partial<Contrat> = {}): Contrat {
  return {
    id: 'c1', participantId: 'p1', dateDebut: '2026-10-01', dateFin: '2026-10-31', joursFixe: ['lun'],
    nbSeancesSemaine: 1, heureDebut: '09:00', dureeMinutes: 60, dureesSeances: [60], statut: 'actif',
    dateCreation: '2026-09-01', seancesRealiseesHistorique: 0, ...extra,
  };
}

function cours(extra: Partial<CoursCollectif> = {}): CoursCollectif {
  return {
    id: 'k1', praticienId: 'pr', titre: 'Gym douce', date: '2026-10-06', heureDebut: '14:00', dureeMinutes: 90,
    modeFacturation: 'individuel', statut: 'planifie', createdAt: '2026-09-01', ...extra,
  };
}

function participation(id: string, coursId: string, extra: Partial<ParticipationCoursCollectif> = {}): ParticipationCoursCollectif {
  return { id, coursId, participantId: 'p' + id, statutPresence: 'present', createdAt: '2026-09-01', ...extra };
}

const ALICE = participant('p1', 'Alice', 'Martin');
const BRUNO = participant('p2', 'Bruno', 'Durand');
const CLARA = participant('p3', 'clara', 'Bernard');

describe('filtrerBeneficiaires', () => {
  const zones: Record<string, { id: string }> = { p1: { id: 'z1' }, p2: { id: 'z2' } };
  const zoneDe = (id: string) => zones[id];

  it('sans recherche ni zone : tous, triés par nom', () => {
    expect(filtrerBeneficiaires([ALICE, BRUNO, CLARA], '', new Set(), zoneDe).map(p => p.id)).toEqual(['p3', 'p2', 'p1']);
  });

  it('recherche insensible à la casse et aux espaces autour, sur « prénom nom »', () => {
    expect(filtrerBeneficiaires([ALICE, BRUNO, CLARA], '  ALICE MAR ', new Set(), zoneDe).map(p => p.id)).toEqual(['p1']);
    expect(filtrerBeneficiaires([ALICE, BRUNO, CLARA], 'martin alice', new Set(), zoneDe)).toEqual([]);
  });

  it('filtre par zone : un bénéficiaire sans zone est exclu dès qu’une zone est cochée', () => {
    expect(filtrerBeneficiaires([ALICE, BRUNO, CLARA], '', new Set(['z1', 'z2']), zoneDe).map(p => p.id)).toEqual(['p2', 'p1']);
    expect(filtrerBeneficiaires([ALICE, BRUNO, CLARA], '', new Set(['z2']), zoneDe).map(p => p.id)).toEqual(['p2']);
  });

  it('ne modifie pas le tableau reçu', () => {
    const liste = [ALICE, BRUNO];
    filtrerBeneficiaires(liste, '', new Set(), zoneDe);
    expect(liste.map(p => p.id)).toEqual(['p1', 'p2']);
  });
});

describe('libelleFiltreZones', () => {
  it('accorde au pluriel', () => {
    expect(libelleFiltreZones(0)).toBe('Toutes les zones');
    expect(libelleFiltreZones(1)).toBe('1 zone sélectionnée');
    expect(libelleFiltreZones(3)).toBe('3 zones sélectionnées');
  });
});

describe('construireEvenementsCalendrier', () => {
  const map = new Map([[ALICE.id, ALICE]]);
  const evenement: EvenementAgenda = {
    id: 'e1', type: 'reunion', titre: 'Équipe', date: '2026-10-07', heureDebut: '10:00', heureFin: '11:00', couleur: '#123456',
  };

  it('ordre séances, événements, cours ; cours annulés exclus', () => {
    const evts = construireEvenementsCalendrier(
      [seance()], [evenement], [cours(), cours({ id: 'k2', statut: 'annule' })], [], map,
    );
    expect(evts.map(e => [e.kind, e.id])).toEqual([['seance', 's1'], ['evenement', 'e1'], ['cours_collectif', 'k1']]);
  });

  it('titres et bornes horaires', () => {
    const [s, e, c] = construireEvenementsCalendrier(
      [seance()], [evenement], [cours()],
      [participation('1', 'k1', { presenceAnnoncee: 'vient' }), participation('2', 'k1'), participation('3', 'autre')],
      map,
    );
    expect(s.title).toBe('Alice Martin');
    expect([s.start.getHours(), s.start.getMinutes(), s.end.getHours(), s.end.getMinutes()]).toEqual([9, 0, 9, 45]);
    expect(e.title).toBe('Réunion — Équipe');
    expect(c.title).toBe('Gym douce — 2 participants · ✓1 ?1');
    expect(c.end.getTime() - c.start.getTime()).toBe(90 * 60000);
  });

  it('cours réalisé : pas de résumé des annonces, singulier', () => {
    const [c] = construireEvenementsCalendrier([], [], [cours({ statut: 'realise' })], [participation('1', 'k1', { presenceAnnoncee: 'vient' })], map);
    expect(c.title).toBe('Gym douce — 1 participant');
  });

  it('séance d’un bénéficiaire inconnu : libellé du type', () => {
    const [s] = construireEvenementsCalendrier([seance({ participantId: 'inconnu', type: 'bilan' })], [], [], [], map);
    expect(s.title).toBe('Bilan');
  });
});

describe('nomBeneficiaireDe', () => {
  it('nom complet, ou libellé du type', () => {
    const map = new Map([[ALICE.id, ALICE]]);
    expect(nomBeneficiaireDe(seance(), map)).toBe('Alice Martin');
    expect(nomBeneficiaireDe(seance({ participantId: 'x', type: 'bilan_initial' }), map)).toBe('Bilan initial');
  });
});

describe('messages', () => {
  it('conflits à confirmer : une date, plusieurs, liste écourtée', () => {
    const map = new Map([[ALICE.id, ALICE]]);
    expect(messageConflits([{ date: '2026-10-05', occupePar: 'p1' }], map)).toBe('Ce créneau est déjà pris le 5 oct. 2026 (Alice).');
    expect(messageConflits([{ date: '2026-10-05', occupePar: 'p1' }, { date: '2026-10-12', occupePar: 'x' }], map))
      .toBe('Le créneau est déjà pris à 2 dates : 5 oct. 2026 (Alice), 12 oct. 2026 (une autre séance).');
    expect(messageConflits(Array.from({ length: 7 }, () => ({ date: '2026-10-05', occupePar: 'p1' })), map)).toMatch(/ et 2 autres\.$/);
  });

  it('séances planifiées', () => {
    expect(messageSeancesPlanifiees(1, 'Alice', 0)).toBe('1 séance planifiée pour Alice');
    expect(messageSeancesPlanifiees(3, 'Alice', 1)).toBe('3 séances planifiées pour Alice (1 date en conflit laissée de côté)');
    expect(messageSeancesPlanifiees(2, 'Alice', 2)).toBe('2 séances planifiées pour Alice (2 dates en conflit laissées de côté)');
  });
});

describe('evenementFantome', () => {
  const debut = new Date(2026, 9, 5, 23, 30);

  it('durée du contrat, date et heures locales (passage de minuit)', () => {
    const e = evenementFantome(ALICE, contrat(), debut);
    expect(e.title).toBe('Alice Martin');
    expect(e.kind).toBe('seance');
    expect(e.end.getTime() - e.start.getTime()).toBe(60 * 60000);
    expect(e.resource).toMatchObject({
      id: 'apercu-externe', participantId: 'p1', contratId: 'c1', date: '2026-10-05',
      heureDebut: '23:30', heureFin: '00:30', dureeMinutes: 60, statut: 'planifiee',
    });
  });

  it('sans bénéficiaire ni contrat : 45 min et titre de repli', () => {
    const e = evenementFantome(null, undefined, debut);
    expect(e.title).toBe('…');
    expect(e.resource).toMatchObject({ participantId: '', contratId: undefined, dureeMinutes: 45, heureFin: '00:15' });
  });
});

describe('styleCreneau', () => {
  const indispos: Indisponibilite[] = [{ id: 'i1', jour: 'lun', heureDebut: '12:00', heureFin: '13:00', recurrente: true }];
  const indisposDuJour = (j: Indisponibilite['jour']) => indispos.filter(i => i.jour === j);
  const org = { joursDisponibles: ['Lun'], creneauxParJour: { Lun: [{ debut: '12:30', fin: '14:00' }] } };
  const lundi = (h: number, m: number) => new Date(2026, 9, 5, h, m);

  it('rien hors indispo et sans bénéficiaire sélectionné', () => {
    expect(styleCreneau(lundi(9, 0), indisposDuJour, null)).toEqual({});
  });

  it('indispo : hachuré, borne de fin exclue', () => {
    expect(styleCreneau(lundi(12, 0), indisposDuJour, null)).toEqual({
      style: { backgroundImage: 'repeating-linear-gradient(45deg,#fee2e2,#fee2e2 3px,#fef2f2 3px,#fef2f2 9px)', opacity: 0.85 },
    });
    expect(styleCreneau(lundi(13, 0), indisposDuJour, null)).toEqual({});
  });

  it('dispo du bénéficiaire et indispo se superposent', () => {
    expect(styleCreneau(lundi(12, 45), indisposDuJour, org).style).toEqual({
      backgroundImage: 'repeating-linear-gradient(45deg,#fee2e2,#fee2e2 3px,#fef2f2 3px,#fef2f2 9px)',
      opacity: 0.85,
      backgroundColor: 'rgba(13, 148, 136, 0.16)',
    });
    expect(styleCreneau(lundi(13, 30), indisposDuJour, org)).toEqual({ style: { backgroundColor: 'rgba(13, 148, 136, 0.16)' } });
  });

  it('mode strict : jour non coché, aucune dispo', () => {
    expect(styleCreneau(new Date(2026, 9, 6, 13, 30), indisposDuJour, org)).toEqual({});
  });
});

describe('styleEvenementCalendrier', () => {
  const evtSeance = (s: Seance): CalEvent => ({ id: s.id, title: '', start: new Date(), end: new Date(), kind: 'seance', resource: s });

  it('événement d’agenda : couleur libre, bordure en tirets', () => {
    const e: CalEvent = {
      id: 'e1', title: '', start: new Date(), end: new Date(), kind: 'evenement',
      resource: { id: 'e1', type: 'autre', titre: '', date: '2026-10-05', heureDebut: '10:00', heureFin: '11:00', couleur: '#abcdef' },
    };
    expect(styleEvenementCalendrier(e, null, [])).toEqual({
      style: { backgroundColor: '#abcdef', border: '1px dashed rgba(0,0,0,0.45)', borderRadius: 6, color: 'white', fontSize: 12 },
    });
  });

  it('cours collectif : magenta, opacité selon le statut', () => {
    const c = (statut: CoursCollectif['statut']): CalEvent => ({ id: 'k', title: '', start: new Date(), end: new Date(), kind: 'cours_collectif', resource: cours({ statut }) });
    expect(styleEvenementCalendrier(c('realise'), null, []).style).toEqual({
      backgroundColor: '#DB2777', opacity: 1, borderRadius: 6, border: 'none', color: 'white', fontSize: 12, fontWeight: 600,
    });
    expect(styleEvenementCalendrier(c('planifie'), null, []).style.opacity).toBe(0.85);
  });

  it('séance du bénéficiaire sélectionné : teal, mais annulée reste à demi-opacité', () => {
    expect(styleEvenementCalendrier(evtSeance(seance()), { id: 'p1' }, []).style).toEqual({
      backgroundColor: '#0d9488', opacity: 1, borderRadius: 6, border: 'none', color: 'white', fontSize: 12,
    });
    expect(styleEvenementCalendrier(evtSeance(seance({ statut: 'annulee' })), { id: 'p1' }, []).style)
      .toMatchObject({ backgroundColor: '#0d9488', opacity: 0.5 });
  });

  it('autre séance : couleur de catégorie, sinon couleur par statut', () => {
    const s = seance({ categorieId: 'cat', statut: 'realisee' });
    expect(styleEvenementCalendrier(evtSeance(s), { id: 'p2' }, [{ id: 'cat', couleur: '#111111' }]).style.backgroundColor).toBe('#111111');
    expect(styleEvenementCalendrier(evtSeance(s), null, []).style.backgroundColor).toBe('#3B6D11');
  });
});

describe('seancesACreerDepuisDepot', () => {
  const alice = participant('p1', 'Alice', 'Martin', {
    adresseRue: '1 rue des Lilas', adresseVille: 'Lyon', coordonnees: { lat: 45.7, lng: 4.8, geocodeeAt: '2026-01-01' },
  });
  // Lundi 5 octobre 2026 déposé tard le soir : le jour vient de l'heure locale.
  const depot = { participant: alice, contrat: contrat(), date: new Date(2026, 9, 5, 23, 45) };

  it('les lundis du contrat à partir du jour déposé, moins existantes et exclues', () => {
    const existantes = [
      seance({ id: 'a', date: '2026-10-12', contratId: 'c1' }),
      seance({ id: 'b', date: '2026-10-19', contratId: 'c1', statut: 'annulee' }),
    ];
    const data = seancesACreerDepuisDepot(depot, existantes, '10:00', '11:00', 60, ['2026-10-26'], false);
    expect(data.map(d => d.date)).toEqual(['2026-10-05', '2026-10-19']);
    expect(data[0]).toEqual({
      participantId: 'p1', contratId: 'c1', date: '2026-10-05', heureDebut: '10:00', heureFin: '11:00', dureeMinutes: 60,
      type: 'seance', statut: 'planifiee', adresse: '1 rue des Lilas, Lyon', coordonnees: { lat: 45.7, lng: 4.8 },
    });
  });

  it('aucune date restante : tableau vide', () => {
    expect(seancesACreerDepuisDepot({ ...depot, date: new Date(2026, 10, 2, 9, 0) }, [], '10:00', '11:00', 60, [], false)).toEqual([]);
  });

  it('« cette séance seulement » : une seule date, celle visée', () => {
    expect(seancesACreerDepuisDepot(depot, [], '10:00', '11:00', 60, [], true).map(d => d.date)).toEqual(['2026-10-05']);
    // Un mardi, hors du rythme du contrat : accepté. Après la fin du contrat : rien.
    expect(seancesACreerDepuisDepot({ ...depot, date: new Date(2026, 9, 6, 9, 0) }, [], '10:00', '11:00', 60, [], true).map(d => d.date)).toEqual(['2026-10-06']);
    expect(seancesACreerDepuisDepot({ ...depot, date: new Date(2030, 0, 1, 9, 0) }, [], '10:00', '11:00', 60, [], true)).toEqual([]);
  });
});

describe('seanceReportee', () => {
  it('même heure et adresse, note d’origine, coordonnées du bénéficiaire à défaut', () => {
    const s = seance({ contratId: 'c1', adresse: 'ici' });
    expect(seanceReportee(s, '2026-10-09', participant('p1', 'A', 'B', { coordonnees: { lat: 1, lng: 2, geocodeeAt: '2026-01-01' } }))).toEqual({
      participantId: 'p1', contratId: 'c1', type: 'seance', date: '2026-10-09', heureDebut: '09:00', heureFin: '09:45',
      dureeMinutes: 45, statut: 'planifiee', notes: 'Reportée depuis le 5 oct. 2026', adresse: 'ici', coordonnees: { lat: 1, lng: 2 },
    });
    expect(seanceReportee({ ...s, coordonnees: { lat: 3, lng: 4 } }, '2026-10-09', undefined).coordonnees).toEqual({ lat: 3, lng: 4 });
    expect(seanceReportee(s, '2026-10-09', undefined).coordonnees).toBeUndefined();
  });

  it('le mémo suit la séance, une seule trace d’origine après deux reports', () => {
    const s = seance({ objectif: 'Travailler l’équilibre', notes: 'Apporter les élastiques' });
    const une = seanceReportee(s, '2026-10-09', undefined);
    expect(une).toMatchObject({ objectif: 'Travailler l’équilibre', notes: 'Apporter les élastiques\nReportée depuis le 5 oct. 2026' });
    expect(seanceReportee({ ...une, id: 'x' }, '2026-10-12', undefined).notes).toBe('Apporter les élastiques\nReportée depuis le 9 oct. 2026');
  });
});

describe('contratDeSeance', () => {
  const c1 = contrat({ id: 'c1', statut: 'termine' });
  const c2 = contrat({ id: 'c2', statut: 'actif' });

  it('contrat de la séance en priorité, puis contrat actif du bénéficiaire, sinon null', () => {
    expect(contratDeSeance([c2, c1], { contratId: 'c1', participantId: 'p1' })).toBe(c1);
    expect(contratDeSeance([c1, c2], { contratId: undefined, participantId: 'p1' })).toBe(c2);
    expect(contratDeSeance([c1], { contratId: 'zz', participantId: 'p1' })).toBeNull();
  });
});

describe('titreSemaine', () => {
  it('ordre français, avec l’année', () => {
    expect(titreSemaine(new Date(2026, 11, 21), new Date(2026, 11, 27))).toBe('21 – 27 décembre 2026');
    expect(titreSemaine(new Date(2026, 10, 30), new Date(2026, 11, 6))).toBe('30 nov. – 6 déc. 2026');
    expect(titreSemaine(new Date(2026, 11, 28), new Date(2027, 0, 3))).toBe('28 déc. 2026 – 3 janv. 2027');
  });
});
