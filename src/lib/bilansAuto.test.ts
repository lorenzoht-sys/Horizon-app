import { describe, it, expect } from 'vitest';
import type { Seance } from '../types';
import {
  referenceBilan, datesBilansAPrevoir, bilansAutoARetirer, choisirSeancesATransformer,
  estSeanceTransformeeEnBilan, majTransformerEnBilan, majRemettreEnSeance, seancesPourDeplacerLeBilan,
} from './bilansAuto';

function seance(p: Partial<Seance>): Seance {
  return {
    id: 's', participantId: 'p1', date: '2026-09-10', heureDebut: '10:00', heureFin: '11:00', dureeMinutes: 60,
    type: 'bilan', statut: 'realisee', adresse: '', ...p,
  };
}

describe('referenceBilan', () => {
  it('prend le dernier bilan vivant du bénéficiaire, pas une séance ni un bilan annulé', () => {
    const r = referenceBilan([
      seance({ id: 'a', date: '2026-06-10' }),
      seance({ id: 'b', date: '2026-09-10', heureDebut: '14:00', dureeMinutes: 45 }),
      seance({ id: 'c', date: '2026-10-01', statut: 'annulee' }),
      seance({ id: 'd', date: '2026-10-05', type: 'seance' }),
      seance({ id: 'e', date: '2026-11-05', participantId: 'p2' }),
    ], 'p1');
    expect(r).toEqual({ date: '2026-09-10', heureDebut: '14:00', dureeMinutes: 45 });
  });

  it('retombe sur la date d’un bilan saisi dans la fiche, ou null', () => {
    expect(referenceBilan([], 'p1', ['2026-03-01', '2026-06-01'])).toEqual({ date: '2026-06-01', heureDebut: null, dureeMinutes: null });
    expect(referenceBilan([], 'p1')).toBeNull();
  });
});

describe('datesBilansAPrevoir', () => {
  it('exemple du cahier des charges : bilan le 10/09, tous les 3 mois', () => {
    expect(datesBilansAPrevoir({ reference: '2026-09-10', frequenceMois: 3, aujourdhui: '2026-09-15' }))
      .toEqual(['2026-12-10', '2027-03-10', '2027-06-10', '2027-09-10']);
  });

  it('calcule depuis la référence : pas de dérive après un 31', () => {
    expect(datesBilansAPrevoir({ reference: '2026-01-31', frequenceMois: 1, aujourdhui: '2026-01-31', horizonMois: 4 }))
      .toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('écarte le passé et les dates déjà occupées par un bilan (idempotent)', () => {
    expect(datesBilansAPrevoir({
      reference: '2026-01-10', frequenceMois: 3, aujourdhui: '2026-10-25', datesExistantes: ['2026-10-10', '2027-01-10'], horizonMois: 12,
    })).toEqual(['2027-04-10', '2027-07-10', '2027-10-10']);
  });

  it('fréquence invalide : rien', () => {
    expect(datesBilansAPrevoir({ reference: '2026-09-10', frequenceMois: 0, aujourdhui: '2026-09-10' })).toEqual([]);
  });
});

describe('bilansAutoARetirer', () => {
  it('ne retient que les bilans auto planifiés à venir du bénéficiaire', () => {
    const l = bilansAutoARetirer([
      seance({ id: '1', bilanAuto: true, statut: 'planifiee', date: '2026-12-10' }),
      seance({ id: '2', bilanAuto: true, statut: 'planifiee', date: '2026-01-10' }),
      seance({ id: '3', bilanAuto: false, statut: 'planifiee', date: '2026-12-10' }),
      seance({ id: '4', bilanAuto: true, statut: 'realisee', date: '2026-12-10' }),
      seance({ id: '5', bilanAuto: true, statut: 'planifiee', date: '2026-12-10', participantId: 'p2' }),
    ], 'p1', '2026-10-25');
    expect(l.map(s => s.id)).toEqual(['1']);
  });
});

// Retour de Pierre (28/11/2026) : le bilan remplace la séance habituelle de la semaine.
describe('choisirSeancesATransformer', () => {
  const CAT = 'cat-bilan';
  // Séance habituelle du jeudi 14:00 (contrat c1), du 03/12/2026 au 25/03/2027.
  const jeudis = ['2026-12-03', '2026-12-10', '2026-12-17', '2027-03-04', '2027-03-11', '2027-03-18', '2027-03-25'];
  const habituelles = jeudis.map((date, i) => seance({
    id: `j${i}`, date, type: 'seance', statut: 'planifiee', contratId: 'c1', heureDebut: '14:00', heureFin: '15:00', categorieId: 'cat-apa',
  }));

  it('prend la séance du jeudi de la semaine du bilan, sans rien créer ni toucher aux autres', () => {
    // Bilan prévu le mardi 09/03/2027 : la séance du jeudi 11/03 devient le bilan.
    const r = choisirSeancesATransformer({ dates: ['2027-03-09'], seances: habituelles, participantId: 'p1', aujourdhui: '2026-12-01', categorieBilanId: CAT });
    expect(r.aTransformer.map(t => t.seance.id)).toEqual(['j4']);
    expect(r.sansSeance).toEqual([]);
    expect(majTransformerEnBilan(CAT)).toEqual({ categorieId: CAT, bilanAuto: true });
  });

  it('semaine sans séance habituelle : rien n’est créé, la date est signalée', () => {
    const r = choisirSeancesATransformer({ dates: ['2027-02-10'], seances: habituelles, participantId: 'p1', aujourdhui: '2026-12-01', categorieBilanId: CAT });
    expect(r).toEqual({ aTransformer: [], sansSeance: ['2027-02-10'] });
  });

  it('un seul bilan par semaine, même avec deux séances habituelles (lundi + jeudi)', () => {
    const lundi = seance({ id: 'l', date: '2027-03-08', type: 'seance', statut: 'planifiee', contratId: 'c1' });
    const r = choisirSeancesATransformer({ dates: ['2027-03-08', '2027-03-11'], seances: [...habituelles, lundi], participantId: 'p1', aujourdhui: '2026-12-01', categorieBilanId: CAT });
    expect(r.aTransformer.map(t => t.seance.id)).toEqual(['l']);
  });

  it('idempotent : une semaine qui a déjà son bilan n’en reçoit pas un second', () => {
    const dejaFait = habituelles.map(s => s.id === 'j4' ? { ...s, ...majTransformerEnBilan(CAT) } : s);
    const r = choisirSeancesATransformer({ dates: ['2027-03-09'], seances: dejaFait, participantId: 'p1', aujourdhui: '2026-12-01', categorieBilanId: CAT });
    expect(r).toEqual({ aTransformer: [], sansSeance: [] });
  });

  it('écarte les séances passées, annulées, réalisées, sans contrat ou d’un autre bénéficiaire', () => {
    const base = { type: 'seance' as const, date: '2027-03-11' };
    const r = choisirSeancesATransformer({
      dates: ['2027-03-11'],
      seances: [
        seance({ ...base, id: 'a', statut: 'annulee', contratId: 'c1' }),
        seance({ ...base, id: 'b', statut: 'realisee', contratId: 'c1' }),
        seance({ ...base, id: 'c', statut: 'planifiee' }),
        seance({ ...base, id: 'd', statut: 'planifiee', contratId: 'c2', participantId: 'p2' }),
      ],
      participantId: 'p1', aujourdhui: '2026-12-01', categorieBilanId: CAT,
    });
    expect(r).toEqual({ aTransformer: [], sansSeance: ['2027-03-11'] });
  });

  it('remise en séance : reprend la catégorie de la série, reste facturable (type seance)', () => {
    const transformee = { ...habituelles[4], ...majTransformerEnBilan(CAT) };
    expect(estSeanceTransformeeEnBilan(transformee, CAT)).toBe(true);
    expect(transformee.type).toBe('seance');
    const autres = habituelles.map(s => s.id === transformee.id ? transformee : s);
    expect(majRemettreEnSeance(transformee, autres, CAT)).toEqual({ categorieId: 'cat-apa', bilanAuto: false });
  });

  it('déplacer le bilan : seulement les autres séances habituelles à deux semaines au plus', () => {
    const transformee = { ...habituelles[4], ...majTransformerEnBilan(CAT) }; // 11/03/2027
    const autres = habituelles.map(s => s.id === transformee.id ? transformee : s);
    expect(seancesPourDeplacerLeBilan(autres, transformee, '2026-12-01', CAT).map(s => s.date))
      .toEqual(['2027-03-04', '2027-03-18', '2027-03-25']);
  });

  it('un rendez-vous de bilan créé à part n’est pas une séance transformée (il reste supprimable)', () => {
    expect(estSeanceTransformeeEnBilan(seance({ type: 'bilan', bilanAuto: true, categorieId: CAT }), CAT)).toBe(false);
  });
});
