import { describe, it, expect } from 'vitest';
import {
  statutBeneficiaire, bilanEstAFaire, libelleProchainBilan, contexteBilanPortail,
  entreesSuivi, tauxPresence, seancesRealiseesDuMois, resumeMois, jourLocal, seancesAVenir,
  type CoursPortail, type PresencePortail,
} from './portailStructure';
import type { BilanPortail, ProfilPortail } from './profilPortail';
import type { Seance } from '../types';

// Cas réel du 02/12/2026, anonymisé : six bénéficiaires rattachés, suivis uniquement en cours
// collectifs (deux cours réalisés, tous présents), un bilan initial chacun.

const AUJ = '2026-12-02';

function bilan(id: string, date: string, profil: ProfilPortail = { equilibre: 3, jambes: 3, prehension: 2, endurance: 3, mobilite: 3 }): BilanPortail {
  return { id, date, profil };
}

function seance(id: string, participantId: string, date: string, statut: Seance['statut'], absenceSignaleeLe?: string) {
  return { id, participantId, date, statut, absenceSignaleeLe };
}

describe('statut d’un bénéficiaire', () => {
  it('un seul bilan : « Bilan initial réalisé », jamais une progression ou un « Stable »', () => {
    const b = [bilan('b1', '2026-11-20')];
    const s = statutBeneficiaire(b, AUJ, {});
    expect(s.label).toBe('Bilan initial réalisé');
  });

  it('aucun bilan : bilan initial à faire, compté dans le résumé', () => {
    expect(statutBeneficiaire([], AUJ, {}).label).toBe('Bilan initial à faire');
    expect(bilanEstAFaire([], AUJ, {})).toBe(true);
  });

  it('deux bilans : tendance réelle entre le premier et le dernier, repère par repère', () => {
    const b = [bilan('b1', '2026-06-01'), bilan('b2', '2026-11-01', { equilibre: 3, jambes: 4, prehension: 2, endurance: 3, mobilite: 4 })];
    expect(statutBeneficiaire(b, AUJ, {}).label).toBe('En progression');
    const baisse = [bilan('b1', '2026-06-01'), bilan('b2', '2026-11-01', { equilibre: 2, jambes: 3, prehension: 2, endurance: 3, mobilite: 3 })];
    expect(statutBeneficiaire(baisse, AUJ, {})).toEqual({ ton: 'vigilance', label: 'À surveiller' });
    const pareil = [bilan('b1', '2026-06-01'), bilan('b2', '2026-11-01')];
    expect(statutBeneficiaire(pareil, AUJ, {}).label).toBe('Stable');
  });

  it('suit la fréquence réglée sur la fiche (règle de tout Horizon), pas 90 jours', () => {
    const b = [bilan('b1', '2026-08-01')];
    // 4 mois après : en retard avec la fréquence par défaut (3 mois)…
    expect(bilanEstAFaire(b, AUJ, {})).toBe(true);
    // … mais pas si la fiche règle un bilan tous les 6 mois.
    expect(bilanEstAFaire(b, AUJ, { suivi: 'regulier', frequenceMois: 6 })).toBe(false);
    expect(statutBeneficiaire(b, AUJ, { suivi: 'regulier', frequenceMois: 6 }).label).toBe('Bilan initial réalisé');
  });

  it('un bilan planifié dans l’agenda remplace le rappel par sa date', () => {
    const b = [bilan('b1', '2026-08-01')];
    const ctx = contexteBilanPortail(false, undefined, ['2026-11-10', '2026-12-15', '2027-01-10'], AUJ);
    expect(ctx.prochainPlanifie).toBe('2026-12-15');
    expect(bilanEstAFaire(b, AUJ, ctx)).toBe(false);
    expect(libelleProchainBilan(b, AUJ, ctx)).toBe('Prochain bilan prévu le 15/12');
  });

  it('libellé du prochain bilan en suivi régulier', () => {
    expect(libelleProchainBilan([bilan('b1', '2026-11-20')], AUJ, {})).toMatch(/^Prochain bilan dans /);
    expect(libelleProchainBilan([], AUJ, {})).toBe('Bilan initial : à faire');
    expect(libelleProchainBilan([], AUJ, { suivi: 'aucun' })).toBeNull();
  });

});

describe('séances et présences', () => {
  const cours: CoursPortail[] = [
    { id: 'c1', date: '2026-11-18', statut: 'realise' },
    { id: 'c2', date: '2026-11-25', statut: 'realise' },
    { id: 'c3', date: '2026-12-09', statut: 'planifie' },
  ];
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
  const presences: PresencePortail[] = ids.flatMap(id => cours.map(c => ({ coursId: c.id, participantId: id, statutPresence: 'present' as const })));

  it('les cours collectifs réalisés comptent comme séances réalisées de la structure (un par cours)', () => {
    const lignes = seancesRealiseesDuMois('2026-11', [], cours, presences);
    expect(lignes).toHaveLength(2);
    expect(lignes[0]).toMatchObject({ nature: 'collective', date: '2026-11-25', titre: 'Séance collective', presents: 6, inscrits: 6 });
  });

  it('taux de présence réel : 12 présences sur 12, et non séances ÷ (bénéficiaires × 4)', () => {
    const r = resumeMois('2026-11', ids, [], cours, presences);
    expect(r).toEqual({ seancesRealisees: 2, beneficiairesPresents: 6, taux: 100 });
  });

  it('un cours à venir n’entre ni dans les séances réalisées ni dans le taux', () => {
    const r = resumeMois('2026-12', ids, [], cours, presences);
    expect(r).toEqual({ seancesRealisees: 0, beneficiairesPresents: 0, taux: null });
    expect(entreesSuivi('p1', [], cours, presences).map(e => e.etat)).toEqual(['prevu', 'present', 'present']);
  });

  it('absent et excusé comptent dans le taux ; une annulation du praticien non', () => {
    const pres: PresencePortail[] = [
      { coursId: 'c1', participantId: 'p1', statutPresence: 'present' },
      { coursId: 'c2', participantId: 'p1', statutPresence: 'absent' },
    ];
    const seances = [
      seance('s1', 'p1', '2026-11-03', 'realisee'),
      seance('s2', 'p1', '2026-11-05', 'annulee'),
      seance('s3', 'p1', '2026-11-07', 'annulee', '2026-11-06T10:00:00Z'),
    ];
    const e = entreesSuivi('p1', seances, cours, pres);
    expect(e.filter(x => x.date.startsWith('2026-11')).map(x => x.etat).sort())
      .toEqual(['absent', 'annule', 'excuse', 'present', 'present']);
    // 2 présences sur 4 attendus (l'annulation du praticien est hors calcul).
    expect(tauxPresence(e)).toBe(50);
  });

  it('séances individuelles et cours se cumulent dans la liste du mois', () => {
    const lignes = seancesRealiseesDuMois('2026-11', [seance('s1', 'p1', '2026-11-20', 'realisee'), seance('s2', 'p1', '2026-11-21', 'planifiee')], cours, presences);
    expect(lignes.map(l => l.nature)).toEqual(['collective', 'individuelle', 'collective']);
  });
});

describe('séances à venir', () => {
  const cours: CoursPortail[] = [
    { id: 'c1', date: '2026-12-09', statut: 'planifie', titre: 'Gym douce', heureDebut: '10:00:00', dureeMinutes: 60 },
    { id: 'c0', date: '2026-11-25', statut: 'planifie', titre: 'Oublié' },
    { id: 'c2', date: '2026-12-16', statut: 'annule', titre: 'Annulé' },
    { id: 'c3', date: '2026-12-03', statut: 'planifie', titre: '  ' },
  ];
  const presences: PresencePortail[] = [
    { coursId: 'c1', participantId: 'p1', statutPresence: 'present' },
    { coursId: 'c1', participantId: 'p2', statutPresence: 'present' },
    { coursId: 'c3', participantId: 'p2', statutPresence: 'present' },
  ];
  const seances = [{ ...seance('s1', 'p1', '2026-12-05', 'planifiee'), heureDebut: '14:30', dureeMinutes: 45 }];

  it('cours planifiés à partir d’aujourd’hui et séances individuelles, dans l’ordre', () => {
    const l = seancesAVenir(AUJ, seances, cours, presences);
    expect(l.map(x => x.cle)).toEqual(['c-c3', 's-s1', 'c-c1']);
    expect(l[0]).toMatchObject({ nature: 'collective', titre: 'Séance collective', inscrits: 1 });
    expect(l[2]).toMatchObject({ titre: 'Gym douce', heure: '10:00', dureeMinutes: 60, inscrits: 2 });
  });

  it('pour un bénéficiaire : ses cours (par inscription) et ses séances', () => {
    expect(seancesAVenir(AUJ, seances, cours, presences, 'p1').map(x => x.cle)).toEqual(['s-s1', 'c-c1']);
    expect(seancesAVenir(AUJ, seances, cours, presences, 'p3')).toEqual([]);
  });
});

describe('jourLocal', () => {
  it('donne la date civile locale, sans passer par UTC', () => {
    expect(jourLocal(new Date(2026, 11, 2, 0, 30))).toBe('2026-12-02');
  });
});
