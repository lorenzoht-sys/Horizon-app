import { describe, expect, it } from 'vitest';
import {
  heuresArrondies, lireMoisActivite, lirePrevision, parTrimestre, plafondHorsSap, prochainesEcheances, totauxAnnee, type MoisActivite,
} from './obligations';

// Données entièrement fictives.
const mois = (m: string, o: Partial<MoisActivite> = {}): MoisActivite => ({
  mois: `2026-${m}-01`, minutesSap: 0, clientsSap: 0, caSap: 0, caHorsSap: 0, encaisse: 0, revenusCesu: 0, ...o,
});

describe('lecture', () => {
  it('lit le récapitulatif et la prévision sans confiance', () => {
    expect(lireMoisActivite({ mois: '2026-11-01', minutes_sap: 285, clients_sap: 1, ca_sap: '310.00', ca_hors_sap: '0', encaisse: null, revenus_cesu: '90' }))
      .toEqual(mois('11', { minutesSap: 285, clientsSap: 1, caSap: 310, revenusCesu: 90 }));
    expect(lirePrevision({ nb_seances: 2, montant_prevu: '105.00', seances_sans_tarif: 0 })).toEqual({ nbSeances: 2, montant: 105, sansTarif: 0 });
    expect(lirePrevision(null)).toEqual({ nbSeances: 0, montant: 0, sansTarif: 0 });
  });
});

describe('heures et trimestres', () => {
  it('heures à l\'heure supérieure', () => {
    expect([heuresArrondies(0), heuresArrondies(45), heuresArrondies(60), heuresArrondies(285)]).toEqual([0, 1, 1, 5]);
  });
  it('regroupe par trimestre, heures arrondies mois par mois, montants au centime', () => {
    const annee = [
      mois('10', { minutesSap: 90, caSap: 100.1, encaisse: 50 }),
      mois('11', { minutesSap: 285, caSap: 200.2, caHorsSap: 30, revenusCesu: 90 }),
      mois('12', { minutesSap: 30, encaisse: 300.3 }),
      mois('03', { minutesSap: 60, caSap: 10 }),
    ];
    const t = parTrimestre(annee);
    expect(t.map(x => x.numero)).toEqual([1, 2, 3, 4]);
    expect(t[0]).toMatchObject({ heures: 1, caSap: 10 });
    expect(t[3]).toMatchObject({ heures: 2 + 5 + 1, caSap: 300.3, caHorsSap: 30, encaisse: 350.3, revenusCesu: 90 });
    expect(totauxAnnee(annee)).toEqual({ caSap: 310.3, caHorsSap: 30, ca: 340.3, encaisse: 350.3, revenusCesu: 90, heures: 9 });
  });
});

describe('plafond de 30 % hors SAP', () => {
  it('30 % du CA total de l\'année précédente ; attention dès 80 % du plafond ; dépassé au-delà', () => {
    expect(plafondHorsSap(2000, 20000, 15000)).toMatchObject({ niveau: 'ok', plafond: 6000 });
    expect(plafondHorsSap(5000, 20000, 15000)).toMatchObject({ niveau: 'attention' });
    expect(plafondHorsSap(6500, 20000, 15000)).toMatchObject({ niveau: 'depasse' });
  });
  it('sans année précédente dans Horizon : plafond inconnu, part de l\'année à titre indicatif', () => {
    const r = plafondHorsSap(300, 0, 1200);
    expect(r).toMatchObject({ niveau: 'inconnu', plafond: null });
    expect(r.partAnnee).toBeCloseTo(0.25);
  });
});

describe('échéances', () => {
  it('début décembre : 3e trimestre passé, donc le 4e (fin janvier), puis les attestations au 31 mars', () => {
    expect(prochainesEcheances('2026-12-03').map(x => [x.quoi, x.date])).toEqual([
      ['Déclarations du 4e trimestre 2026', '2027-01-31'],
      ['Attestations fiscales 2026', '2027-03-31'],
    ]);
  });
  it('fin octobre : le 3e trimestre se déclare encore jusqu\'au 31 octobre', () => {
    expect(prochainesEcheances('2026-10-20')[0]).toMatchObject({ quoi: 'Déclarations du 3e trimestre 2026', date: '2026-10-31' });
  });
  it('mi-janvier : déclarations du 4e trimestre de l\'année écoulée fin janvier, puis attestations', () => {
    const e = prochainesEcheances('2027-01-10');
    expect(e.map(x => [x.quoi, x.date])).toEqual([
      ['Déclarations du 4e trimestre 2026', '2027-01-31'],
      ['Attestations fiscales 2026', '2027-03-31'],
    ]);
  });
  it('début avril : 1er trimestre à déclarer fin avril ; attestations de l\'année en cours plus tard', () => {
    expect(prochainesEcheances('2027-04-02').map(x => [x.quoi, x.date])).toEqual([
      ['Déclarations du 1er trimestre 2027', '2027-04-30'],
      ['Attestations fiscales 2027', '2028-03-31'],
    ]);
  });
});
