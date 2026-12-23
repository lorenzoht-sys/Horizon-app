import { describe, expect, it } from 'vitest';
import type { Contrat } from '../types';
import { LIBELLES_MOTIF, lireLigneSuivi, seancesHorsFacture } from './suiviSeances';

const brut = (surcharge: Record<string, unknown> = {}) => ({
  seance_id: 's1', date: '2026-09-03', heure_debut: '10:00', type: 'seance', participant_id: 'p1', contrat_id: 'c1',
  etat: 'facturee', motif: null, facture_id: 'f1', numero: '2026-0001', avant_debut_contrat: false, avoir_id: null, numero_avoir: null, ...surcharge,
});

describe('suivi des séances', () => {
  it('lit une ligne de suivi_facturation_seances', () => {
    expect(lireLigneSuivi(brut())).toEqual({
      seanceId: 's1', date: '2026-09-03', heure: '10:00', type: 'seance', participantId: 'p1', contratId: 'c1',
      etat: 'facturee', motif: null, factureId: 'f1', numero: '2026-0001', avantDebutContrat: false, avoirId: null, numeroAvoir: null,
    });
    expect(lireLigneSuivi(brut({ avant_debut_contrat: true })).avantDebutContrat).toBe(true);
    expect(lireLigneSuivi(brut({ avant_debut_contrat: null })).avantDebutContrat).toBe(false);
  });
  it('un état inconnu est traité comme « à corriger », un motif inconnu est ignoré', () => {
    const l = lireLigneSuivi(brut({ etat: 'bizarre', motif: 'inconnu', facture_id: null, numero: null }));
    expect(l.etat).toBe('a_facturer');
    expect(l.motif).toBeNull();
  });
  it('séances hors facture : sans contrat (avec le contrat proposé), par date ; ni les tarifs manquants, ni les facturées', () => {
    const contrat = { id: 'c1', participantId: 'p1', statut: 'actif', dateDebut: '2026-09-01', dateFin: '2026-12-31' } as Contrat;
    const lignes = [
      brut({ seance_id: 'a' }),
      brut({ seance_id: 'b', etat: 'a_facturer', motif: 'sans_tarif' }),
      brut({ seance_id: 'c', etat: 'a_facturer', motif: 'sans_contrat', contrat_id: null, date: '2026-09-20' }),
      brut({ seance_id: 'g', etat: 'a_facturer', motif: 'sans_contrat', contrat_id: null, heure_debut: '17:00' }),
      brut({ seance_id: 'd', etat: 'a_facturer', motif: 'sans_contrat', contrat_id: null, date: '2026-09-05', participant_id: 'p2' }),
      brut({ seance_id: 'e', etat: 'a_facturer', motif: 'mois_deja_facture', date: '2026-09-25' }),
      brut({ seance_id: 'f', etat: 'a_facturer', motif: 'en_attente' }),
    ].map(lireLigneSuivi);
    expect(seancesHorsFacture(lignes, [contrat]).map(l => [l.seanceId, l.contrat?.id ?? null, l.dejaCeJour])).toEqual([['g', 'c1', true], ['d', null, false], ['c', 'c1', false], ['e', null, false]]);
  });
  it('chaque motif a une phrase', () => {
    for (const m of Object.values(LIBELLES_MOTIF)) expect(m.length).toBeGreaterThan(10);
  });
});

describe('séance créditée par un avoir (PR 9)', () => {
  it('lit l\'état « créditée » avec le numéro de la facture et celui de l\'avoir', () => {
    const l = lireLigneSuivi({ seance_id: 's', date: '2026-09-03', heure_debut: '10:00', type: 'seance', etat: 'creditee', motif: null,
      facture_id: 'f1', numero: '2026-0001', avant_debut_contrat: false, avoir_id: 'a1', numero_avoir: '2026-0004' });
    expect(l).toMatchObject({ etat: 'creditee', numero: '2026-0001', avoirId: 'a1', numeroAvoir: '2026-0004' });
    expect(seancesHorsFacture([l], [])).toEqual([]);
  });
});
