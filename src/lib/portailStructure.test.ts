import { describe, it, expect } from 'vitest';
import {
  scoreGlobal, statutBeneficiaire, bilanEstAFaire, libelleProchainBilan, contexteBilanPortail,
  entreesSuivi, tauxPresence, seancesRealiseesDuMois, resumeMois, jourLocal,
  type CoursPortail, type PresencePortail,
} from './portailStructure';
import type { Bilan, Seance } from '../types';

// Cas réel du 02/12/2026, anonymisé : six bénéficiaires rattachés, suivis uniquement en cours
// collectifs (deux cours réalisés, tous présents), un bilan initial chacun.

const AUJ = '2026-12-02';

function bilan(id: string, date: string, mesures: Partial<Bilan> = {}): Bilan {
  return {
    id, date,
    equilibre: { droite: 15, gauche: null },
    chairStand30: 10,
    handGrip: { droite: 20, gauche: null },
    tug3m: 10,
    tm6: { distanceMetres: 300 },
    ...mesures,
  } as unknown as Bilan;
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

  it('deux bilans : tendance réelle entre le premier et le dernier', () => {
    const b = [bilan('b1', '2026-06-01'), bilan('b2', '2026-11-01', { chairStand30: 20, tug3m: 6 })];
    expect(statutBeneficiaire(b, AUJ, {}).label).toBe('En progression');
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

  it('score global calculé sur les mesures présentes', () => {
    expect(scoreGlobal(bilan('b1', AUJ))).not.toBeNull();
    expect(scoreGlobal(bilan('b1', AUJ, {
      equilibre: { droite: null, gauche: null }, chairStand30: null, handGrip: { droite: null, gauche: null },
      tug3m: null, tm6: {},
    } as Partial<Bilan>))).toBeNull();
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
    expect(lignes[0]).toMatchObject({ nature: 'collective', date: '2026-11-25', presents: 6, inscrits: 6 });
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

describe('jourLocal', () => {
  it('donne la date civile locale, sans passer par UTC', () => {
    expect(jourLocal(new Date(2026, 11, 2, 0, 30))).toBe('2026-12-02');
  });
});
