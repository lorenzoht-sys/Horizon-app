// tests/db/facturation-obligations.spec.ts
//
// « Mes obligations » et prévision du mois (migration 20261203130000) contre une VRAIE pile Supabase locale :
// recapitulatif_activite (heures et clients SAP pour NOVA, chiffre d'affaires SAP / hors SAP, encaissé pour
// l'Urssaf, CESU à part) et prevision_mois (séances encore planifiées, valorisées au tarif), avec le
// cloisonnement entre praticiens. Jusqu'au 2026-12-03, ces deux fonctions n'étaient vérifiées qu'à la main
// sur un scénario local : ce fichier rejoue ce scénario en CI.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

type Mois = ReturnType<typeof moisDuTest>;

/** Le mois qui suit le mois courant : toutes ses séances sont à venir, quelle que soit la date du jour. */
function moisProchain(): Mois {
  const d = new Date();
  const annee = d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
  const m = String(((d.getMonth() + 1) % 12) + 1).padStart(2, '0');
  const dernier = new Date(annee, Number(m), 0).getDate();
  return { periode: `${annee}-${m}-01`, debut: `${annee}-${m}-01`, fin: `${annee}-${m}-${dernier}`, jour: j => `${annee}-${m}-${String(j).padStart(2, '0')}` };
}

decrire('Facturation : obligations (NOVA, Urssaf) et prévision du mois', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);
  const regler = (contratId: string, reglement: string) =>
    pg(c => c.query(`UPDATE public.contrats SET reglement = $2 WHERE id = $1`, [contratId, reglement]));
  const sap = (participantId: string) =>
    pg(c => c.query(`UPDATE public.participants SET beneficiaire_sap = true WHERE id = $1`, [participantId]));
  const horsHorizon = (p: Praticien, participantId: string, contratId: string, mois: string, montant: number, extra: Record<string, unknown> = {}) =>
    p.client.from('ca_externe').insert({ praticien_id: p.id, participant_id: participantId, contrat_id: contratId, mois, libelle: '', montant, ...extra });
  const recap = async (p: Praticien, annee: number) => {
    const r = await p.client.rpc('recapitulatif_activite', { p_annee: annee });
    expect(r.error).toBeNull();
    return r.data as Record<string, unknown>[];
  };
  const ligneDu = (lignes: Record<string, unknown>[], periode: string) => {
    const l = lignes.find(x => x.mois === periode)!;
    return {
      minutes: Number(l.minutes_sap), clients: Number(l.clients_sap), caSap: Number(l.ca_sap),
      caHorsSap: Number(l.ca_hors_sap), encaisse: Number(l.encaisse), cesu: Number(l.revenus_cesu),
    };
  };

  it('récapitulatif : heures et clients SAP réalisés, CA SAP / hors SAP, encaissé, CESU à part', async () => {
    const p = await pro();
    const M = moisDuTest();
    const annee = Number(M.periode.slice(0, 4));

    // SAP, autre logiciel : 3 séances réalisées (135 min), 1 annulée ; facturé 135 €, réglé le 28.
    const a = await creerContrat(p, M, { seances: [{ jour: 3 }, { jour: 10 }, { jour: 17 }, { jour: 20, statut: 'annulee' }] });
    await sap(a.participantId);
    await regler(a.contratId, 'facture_externe');
    expect((await horsHorizon(p, a.participantId, a.contratId, M.periode, 135, { regle_le: M.jour(28), moyen_reglement: 'virement' })).error).toBeNull();
    // Hors SAP, autre logiciel : facturé 45 €, pas encore réglé.
    const b = await creerContrat(p, M, { seances: [{ jour: 4 }] });
    await regler(b.contratId, 'facture_externe');
    expect((await horsHorizon(p, b.participantId, b.contratId, M.periode, 45)).error).toBeNull();
    // SAP payé en CESU déclaratif : ni heures NOVA, ni chiffre d'affaires, ni encaissé ; revenus CESU.
    const c = await creerContrat(p, M, { seances: [{ jour: 5 }] });
    await sap(c.participantId);
    await regler(c.contratId, 'cesu_declaratif');
    expect((await horsHorizon(p, c.participantId, c.contratId, M.periode, 45, { regle_le: M.jour(6), moyen_reglement: 'cesu' })).error).toBeNull();

    const lignes = await recap(p, annee);
    expect(lignes).toHaveLength(12);
    expect(ligneDu(lignes, M.periode)).toEqual({ minutes: 135, clients: 1, caSap: 135, caHorsSap: 45, encaisse: 135, cesu: 45 });
  });

  it('récapitulatif : facture Horizon payée : CA SAP au mois facturé, encaissé au mois du paiement', async () => {
    const p = await pro();
    const M = moisDuTest();
    const annee = Number(M.periode.slice(0, 4));
    const c = await creerContrat(p, M, { seances: [{ jour: 6 }, { jour: 13 }] });
    await sap(c.participantId);
    const factureId = await pg(x => x.query(`SELECT public.generer_brouillon_facture($1, $2::date) AS id`, [c.contratId, M.periode]).then(r => r.rows[0].id as string));
    expect((await p.client.rpc('valider_facture', { p_facture_id: factureId })).error).toBeNull();
    // Un paiement ne peut pas précéder l'émission (aujourd'hui) : il est daté du jour, donc encaissé ce mois-ci.
    const jour = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    expect((await p.client.rpc('marquer_facture_payee', { p_facture_id: factureId, p_date: jour, p_moyen: 'virement' })).error).toBeNull();

    expect(ligneDu(await recap(p, annee), M.periode)).toEqual({ minutes: 90, clients: 1, caSap: 90, caHorsSap: 0, encaisse: 0, cesu: 0 });
    expect(ligneDu(await recap(p, Number(jour.slice(0, 4))), `${jour.slice(0, 7)}-01`).encaisse).toBe(90);
  });

  it('récapitulatif : un autre praticien ne voit rien', async () => {
    const a = await pro();
    const b = await pro();
    const M = moisDuTest();
    const c = await creerContrat(a, M, { seances: [{ jour: 7 }] });
    await sap(c.participantId);
    await regler(c.contratId, 'facture_externe');
    expect((await horsHorizon(a, c.participantId, c.contratId, M.periode, 45, { regle_le: M.jour(8), moyen_reglement: 'virement' })).error).toBeNull();
    expect(ligneDu(await recap(b, Number(M.periode.slice(0, 4))), M.periode)).toEqual({ minutes: 0, clients: 0, caSap: 0, caHorsSap: 0, encaisse: 0, cesu: 0 });
  });

  it('prévision : séances planifiées à venir valorisées au tarif, sans tarif signalées, réalisées ignorées, cloisonnées', async () => {
    const p = await pro();
    const autre = await pro();
    const M = moisProchain();
    await creerContrat(p, M, { seances: [{ jour: 3, statut: 'planifiee' }, { jour: 10, statut: 'planifiee' }, { jour: 12, statut: 'annulee' }] });
    await creerContrat(p, M, { tarif: false, seances: [{ jour: 11, statut: 'planifiee' }] });

    const r = await p.client.rpc('prevision_mois', { p_mois: M.periode });
    expect(r.error).toBeNull();
    const [prevision] = r.data as Record<string, unknown>[];
    expect({ nb: Number(prevision.nb_seances), montant: Number(prevision.montant_prevu), sansTarif: Number(prevision.seances_sans_tarif) })
      .toEqual({ nb: 3, montant: 90, sansTarif: 1 });

    const vide = (await autre.client.rpc('prevision_mois', { p_mois: M.periode })).data as Record<string, unknown>[];
    expect(Number(vide[0].nb_seances)).toBe(0);
  });

  it('accès anonyme refusé aux deux fonctions', async () => {
    const anonyme = createClient(API_URL, anon, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
    expect((await anonyme.rpc('recapitulatif_activite', { p_annee: 2026 })).error).not.toBeNull();
    expect((await anonyme.rpc('prevision_mois', { p_mois: '2026-12-01' })).error).not.toBeNull();
  });
});
