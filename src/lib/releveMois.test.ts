import { describe, expect, it } from 'vitest';
import {
  actionPrincipale, aFacturerDuMois, dureeTexte, envoiPossible, enPreparation, etatLigne, lireLigneReleve, moisAFacturer, moisTermine, montantLigne,
  moyenFactureHorizon, moyenParDefaut, rapprocher,
  texteFactureExterne, totaux, type LigneReleve,
} from './releveMois';
import type { TarifContrat } from '../types';

// Données entièrement fictives.
const ligne = (o: Partial<LigneReleve> = {}): LigneReleve => ({
  contratId: 'c1', participantId: 'p1', reglement: 'facture_externe', forfait: false, sap: true, nbSeances: 4, minutes: 180,
  montantCalcule: 200, seancesSansTarif: 0, seancesAConfirmer: 0, facture: null, externe: null, ...o,
});
const externe = (o: Partial<NonNullable<LigneReleve['externe']>> = {}) => ({ id: 'e1', montant: 200, reference: null, regleLe: null, moyen: null, ...o });
const tarif = (o: Partial<TarifContrat>): TarifContrat => ({ id: 't', contratId: 'c1', tarifSeance: 45, fraisDeplacement: 5, dateDebutValidite: '2026-01-01', createdAt: '', ...o });

describe('lecture du relevé', () => {
  it('lit une ligne complète et retombe sur des valeurs sûres', () => {
    const l = lireLigneReleve({
      contrat_id: 'c1', participant_id: 'p1', reglement: 'facture_externe', mode_facturation: 'seance', beneficiaire_sap: true,
      nb_seances: 4, minutes: 180, montant_calcule: '200.00', seances_sans_tarif: 0, seances_a_confirmer: 1,
      facture_id: null, externe_id: 'e1', externe_montant: '200.00', externe_reference: 'SIN-1', externe_regle_le: null, externe_moyen: 'pas-un-moyen',
    });
    expect(l).toMatchObject({ reglement: 'facture_externe', sap: true, montantCalcule: 200, seancesAConfirmer: 1, facture: null });
    expect(l.externe).toEqual({ id: 'e1', montant: 200, reference: 'SIN-1', regleLe: null, moyen: null });
    expect(lireLigneReleve({ reglement: 'autre', montant_calcule: null })).toMatchObject({ reglement: 'facture', montantCalcule: null, facture: null, externe: null });
  });
});

describe('état et montant', () => {
  it('une facturation enregistrée prime ; réglée si une date de règlement existe', () => {
    expect(etatLigne(ligne({ externe: externe() }))).toBe('facture');
    expect(etatLigne(ligne({ externe: externe({ regleLe: '2026-12-10', moyen: 'avance_immediate' }) }))).toBe('regle');
    expect(etatLigne(ligne({ reglement: 'facture', facture: { id: 'f', numero: '2026-0001', statut: 'validee', totalHt: 210 } }))).toBe('facture');
    expect(etatLigne(ligne({ reglement: 'facture', facture: { id: 'f', numero: '2026-0001', statut: 'payee', totalHt: 210 } }))).toBe('regle');
  });
  it('sans facturation : bloqué sans tarif, à confirmer, à valider dans Horizon, à facturer ailleurs', () => {
    expect(etatLigne(ligne({ montantCalcule: null, seancesSansTarif: 1 }))).toBe('bloque');
    expect(etatLigne(ligne({ nbSeances: 0, montantCalcule: 0, seancesAConfirmer: 2 }))).toBe('a_confirmer');
    expect(etatLigne(ligne({ reglement: 'facture', facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 200 } }))).toBe('a_valider');
    expect(etatLigne(ligne())).toBe('a_facturer');
    expect(etatLigne(ligne({ forfait: true, nbSeances: 0, montantCalcule: 300 }))).toBe('a_facturer');
  });
  it('le montant enregistré fait foi, sinon le montant calculé', () => {
    expect(montantLigne(ligne({ externe: externe({ montant: 190 }) }))).toBe(190);
    expect(montantLigne(ligne({ reglement: 'facture', facture: { id: 'f', numero: '1', statut: 'envoyee', totalHt: 210 } }))).toBe(210);
    expect(montantLigne(ligne({ reglement: 'facture', facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 999 } }))).toBe(200);
    expect(montantLigne(ligne({ montantCalcule: null }))).toBe(0);
  });
});

describe('totaux', () => {
  it('réalisé, part SAP, facturé, encaissé, en attente ; CESU à part ; au centime', () => {
    const t = totaux([
      ligne({ contratId: 'a', montantCalcule: 100.1, externe: externe({ montant: 100.1, regleLe: '2026-12-10', moyen: 'virement' }) }),
      ligne({ contratId: 'b', montantCalcule: 200.2, sap: false, externe: externe({ montant: 200.2 }) }),
      ligne({ contratId: 'c', montantCalcule: 50 }),
      ligne({ contratId: 'd', reglement: 'cesu_declaratif', montantCalcule: 90, sap: false, externe: externe({ montant: 90 }) }),
      ligne({ contratId: 'e', montantCalcule: null, nbSeances: 2 }),
    ]);
    expect(t).toEqual({ realise: 440.3, realiseSap: 150.1, realiseCesu: 90, facture: 300.3, encaisse: 100.1, enAttente: 200.2, cesu: 90, nbSeances: 18 });
  });
});

describe('enPreparation', () => {
  it('séances faites pas encore facturées, dans Horizon ou ailleurs', () => {
    expect(enPreparation([
      ligne({ contratId: 'ailleurs', montantCalcule: 50.1 }),
      ligne({ contratId: 'horizon', reglement: 'facture', montantCalcule: 100.2, facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 100.2 } }),
    ])).toBe(150.3);
  });
  it('ni ce qui est facturé, ni le CESU, ni un brouillon supprimé, ni une ligne sans tarif', () => {
    expect(enPreparation([
      ligne({ externe: externe({ montant: 200 }) }),
      ligne({ reglement: 'facture', facture: { id: 'f', numero: '1', statut: 'validee', totalHt: 210 } }),
      ligne({ reglement: 'cesu_declaratif', montantCalcule: 90 }),
      ligne({ reglement: 'facture', facture: { id: 'g', numero: null, statut: 'brouillon', totalHt: 80, ecartee: true } }),
      ligne({ montantCalcule: null, seancesSansTarif: 1 }),
    ])).toBe(0);
  });
  it('un brouillon modifié à la main compte pour son total', () => {
    expect(enPreparation([ligne({ reglement: 'facture', montantCalcule: 54, facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 35, modifiee: true } })])).toBe(35);
  });
});

describe('règlement', () => {
  it('moyen par défaut selon le contrat', () => {
    expect(moyenParDefaut({ reglement: 'facture_externe', sap: true })).toBe('avance_immediate');
    expect(moyenParDefaut({ reglement: 'facture_externe', sap: false })).toBe('virement');
    expect(moyenParDefaut({ reglement: 'releve_structure', sap: true })).toBe('virement');
    expect(moyenParDefaut({ reglement: 'cesu_declaratif', sap: false })).toBe('cesu');
  });
  it('moyen d\'une facture Horizon : ramené à la liste de marquer_facture_payee', () => {
    expect(moyenFactureHorizon('avance_immediate')).toBe('virement');
    expect(moyenFactureHorizon('cesu')).toBe('autre');
    expect(moyenFactureHorizon('cheque')).toBe('cheque');
  });
  it('rapprochement : la combinaison exacte du virement reçu, au centime ; null sinon', () => {
    const c = [{ id: 'a', montant: 200 }, { id: 'b', montant: 150 }, { id: 'c', montant: 250 }, { id: 'd', montant: 45.5 }];
    expect(rapprocher(450, c)).toEqual(['a', 'c']);
    expect(rapprocher(395.5, c)).toEqual(['a', 'b', 'd']);
    expect(rapprocher(150, c)).toEqual(['b']);
    expect(rapprocher(10, c)).toBeNull();
    expect(rapprocher(0, c)).toBeNull();
    expect(rapprocher(645.5, c)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('rapprochement : tient sur un mois complet sans exploser', () => {
    const c = Array.from({ length: 40 }, (_, i) => ({ id: String(i), montant: 150 + (i % 7) * 25 }));
    const cible = c.slice(0, 17).reduce((s, x) => s + x.montant, 0);
    const ids = rapprocher(cible, c)!;
    expect(ids.map(id => c[Number(id)].montant).reduce((s, x) => s + x, 0)).toBe(cible);
  });
});

describe('texte pour l\'autre logiciel', () => {
  it('une ligne par séance au tarif de sa date, frais regroupés, total égal au relevé', () => {
    const tarifs = [tarif({ tarifSeance: 45, dateDebutValidite: '2026-10-01', dateFinValidite: '2026-11-14' }), tarif({ tarifSeance: 50, dateDebutValidite: '2026-11-15' })];
    const r = texteFactureExterne('2026-11-01', [
      { date: '2026-11-17', dureeMinutes: 45, type: 'seance' },
      { date: '2026-11-03', dureeMinutes: 45, type: 'seance' },
      { date: '2026-11-24', dureeMinutes: 60, type: 'bilan' },
    ], tarifs);
    expect(r.texte.split('\n')).toEqual([
      'Accompagnement en activité physique adaptée — novembre 2026 : 3 séances',
      'Séance APA du 3 novembre (45 min) : 1 × 45,00 €',
      'Séance APA du 17 novembre (45 min) : 1 × 50,00 €',
      'Bilan APA du 24 novembre (1 h) : 1 × 50,00 €',
      'Frais de déplacement : 3 × 5,00 €',
      'Total HT : 160,00 €',
    ]);
    expect(r).toMatchObject({ total: 160, sansTarif: 0 });
  });
  it('séance sans tarif : écartée et comptée ; durées écrites comme sur les factures', () => {
    const r = texteFactureExterne('2026-12-01', [{ date: '2026-12-01', dureeMinutes: 90, type: 'seance' }, { date: '2025-01-01', dureeMinutes: null, type: 'seance' }], [tarif({ fraisDeplacement: 0, dateDebutValidite: '2026-12-01' })]);
    expect(r.sansTarif).toBe(1);
    expect(r.texte).toContain('Séance APA du 1er décembre (1 h 30) : 1 × 45,00 €');
    expect(r.texte).not.toContain('Frais');
    expect([dureeTexte(45), dureeTexte(60), dureeTexte(135), dureeTexte(null)]).toEqual(['45 min', '1 h', '2 h 15', '']);
  });
});

describe('mois à l\'ouverture', () => {
  it('jusqu\'au 15 : le mois écoulé ; ensuite : le mois en cours ; passage d\'année', () => {
    expect(moisAFacturer('2026-12-03')).toBe('2026-11-01');
    expect(moisAFacturer('2026-12-15')).toBe('2026-11-01');
    expect(moisAFacturer('2026-12-16')).toBe('2026-12-01');
    expect(moisAFacturer('2027-01-02')).toBe('2026-12-01');
  });
});

describe('écran unique : geste principal et tout facturer', () => {
  it('le geste suit le parcours ; rien tant que le mois n\'est pas terminé', () => {
    const brouillon = ligne({ reglement: 'facture', facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 200 } });
    expect(actionPrincipale(brouillon, etatLigne(brouillon), true)).toBe('valider');
    expect(actionPrincipale(brouillon, etatLigne(brouillon), false)).toBeNull();
    expect(actionPrincipale(ligne(), 'a_facturer', true)).toBe('marquer_facture');
    const validee = ligne({ reglement: 'facture', facture: { id: 'f', numero: '1', statut: 'validee', totalHt: 200 } });
    // Retour de Pierre du 2026-12-05 : régler sans envoyer (factures déjà reçues par l'Urssaf).
    expect(actionPrincipale(validee, etatLigne(validee), true)).toBe('regler');
    // Une structure ne reçoit rien par l'Urssaf : l'envoi d'abord (31/12/2026).
    expect(actionPrincipale(validee, etatLigne(validee), true, true)).toBe('envoyer');
    expect(envoiPossible(validee)).toBe(true);
    expect(envoiPossible(brouillon)).toBe(false);
    expect(envoiPossible(ligne({ externe: externe() }))).toBe(false);
    const envoyee = ligne({ reglement: 'facture', facture: { id: 'f', numero: '1', statut: 'envoyee', totalHt: 200 } });
    expect(actionPrincipale(envoyee, etatLigne(envoyee), true)).toBe('regler');
    expect(actionPrincipale(envoyee, etatLigne(envoyee), true, true)).toBe('regler');
    const ext = ligne({ externe: externe() });
    expect(actionPrincipale(ext, etatLigne(ext), true)).toBe('regler');
    expect(actionPrincipale(ligne({ montantCalcule: null }), 'bloque', true)).toBeNull();
    expect(actionPrincipale(ligne({ externe: externe({ regleLe: '2026-12-01', moyen: 'virement' }) }), 'regle', true)).toBeNull();
  });
  it('tout facturer : brouillons à valider et lignes à marquer, total au centime', () => {
    const r = aFacturerDuMois([
      ligne({ contratId: 'a', reglement: 'facture', montantCalcule: 100.1, facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 100.1 } }),
      ligne({ contratId: 'b', montantCalcule: 200.2 }),
      ligne({ contratId: 'c', externe: externe() }),
      ligne({ contratId: 'd', montantCalcule: null }),
    ]);
    expect(r.aValider.map(l => l.contratId)).toEqual(['a']);
    expect(r.aMarquer.map(l => l.contratId)).toEqual(['b']);
    expect(r.total).toBe(300.3);
  });
  it('un mois se facture une fois terminé', () => {
    expect(moisTermine('2026-11-01', '2026-12-01')).toBe(true);
    expect(moisTermine('2026-12-01', '2026-12-01')).toBe(false);
  });
});

describe('brouillon modifié à la main (2026-12-05)', () => {
  const brouillon = (o: Partial<NonNullable<LigneReleve['facture']>> = {}) =>
    ({ id: 'f1', numero: null, statut: 'brouillon', totalHt: 155, ...o });
  it('son total fait foi ; un brouillon automatique garde le montant calculé', () => {
    expect(montantLigne(ligne({ reglement: 'facture', facture: brouillon({ modifiee: true }) }))).toBe(155);
    expect(montantLigne(ligne({ reglement: 'facture', facture: brouillon() }))).toBe(200);
  });
  it('« Tout facturer » laisse de côté un brouillon modifié dont les séances ont changé depuis', () => {
    const a = ligne({ contratId: 'a', reglement: 'facture', facture: brouillon({ id: 'fa', modifiee: true }) });
    const b = ligne({ contratId: 'b', reglement: 'facture', facture: brouillon({ id: 'fb', modifiee: true, aRevoir: true }) });
    const r = aFacturerDuMois([a, b]);
    expect(r.aValider.map(l => l.contratId)).toEqual(['a']);
    expect(r.total).toBe(155);
  });
});

describe('brouillon supprimé (2026-12-05)', () => {
  it('état « Facture supprimée », aucune action, absent de « Tout facturer »', () => {
    const l = ligne({ reglement: 'facture', facture: { id: 'f1', numero: null, statut: 'brouillon', totalHt: 90, ecartee: true } });
    expect(etatLigne(l)).toBe('supprime');
    expect(actionPrincipale(l, etatLigne(l), true)).toBeNull();
    expect(aFacturerDuMois([l]).aValider).toHaveLength(0);
  });
});

describe('total du mois avec un brouillon modifié (retour du 2026-12-05)', () => {
  it('le réalisé prend le total du brouillon modifié (54 € → 35 €)', () => {
    const autre = ligne({ contratId: 'a', reglement: 'facture', montantCalcule: 735, facture: null });
    const modifie = ligne({ contratId: 'b', reglement: 'facture', montantCalcule: 54,
      facture: { id: 'f', numero: null, statut: 'brouillon', totalHt: 35, modifiee: true } });
    expect(totaux([autre, modifie]).realise).toBe(770);
    expect(totaux([autre, { ...modifie, facture: { ...modifie.facture!, modifiee: false } }]).realise).toBe(789);
  });
});
