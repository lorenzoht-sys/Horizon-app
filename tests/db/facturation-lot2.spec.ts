// tests/db/facturation-lot2.spec.ts
//
// Facturation, lot 2 (migration 20261203120000) contre une VRAIE pile Supabase locale : relevé du mois égal au
// brouillon Horizon, facturation hors Horizon (nature posée par la base, une seule ligne par contrat et par mois,
// règlement), jamais deux facturations pour un même contrat et un même mois, CESU hors chiffre d'affaires,
// cloisonnement entre praticiens.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, lignesDe, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Facturation lot 2 : hors Horizon, règlements, relevé du mois', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);
  const generer = (contratId: string, periode: string) =>
    pg(c => c.query(`SELECT public.generer_brouillon_facture($1, $2::date) AS id`, [contratId, periode]).then(r => r.rows[0].id as string | null));
  const regler = (contratId: string, reglement: string) =>
    pg(c => c.query(`UPDATE public.contrats SET reglement = $2 WHERE id = $1`, [contratId, reglement]));
  const releve = async (p: Praticien, mois: string) => {
    const r = await p.client.rpc('releve_facturation_mois', { p_mois: mois });
    expect(r.error).toBeNull();
    return r.data as Record<string, unknown>[];
  };
  const horsHorizon = (p: Praticien, participantId: string, contratId: string, mois: string, montant: number, extra: Record<string, unknown> = {}) =>
    p.client.from('ca_externe').insert({ praticien_id: p.id, participant_id: participantId, contrat_id: contratId, mois, libelle: '', montant, ...extra })
      .select('id, nature, libelle, reference').single();

  it('relevé : même montant que le brouillon Horizon, séances et minutes comptées', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 3 }, { jour: 10 }, { jour: 17 }, { jour: 20, statut: 'annulee' }] });
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
    const ht = (await lignesDe(c.contratId, M.periode)).factures[0].ht;
    const ligne = (await releve(p, M.periode)).find(l => l.contrat_id === c.contratId)!;
    expect(Number(ligne.montant_calcule)).toBe(ht);
    expect(ht).toBe(135);
    expect(ligne).toMatchObject({ nb_seances: 3, minutes: 135, seances_sans_tarif: 0, facture_statut: 'brouillon', externe_id: null });
  });

  it('sans tarif : montant inconnu (NULL), séances signalées', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { tarif: false, seances: [{ jour: 4 }] });
    const ligne = (await releve(p, M.periode)).find(l => l.contrat_id === c.contratId)!;
    expect(ligne).toMatchObject({ montant_calcule: null, seances_sans_tarif: 1 });
  });

  it('facturé avec un autre logiciel : pas de brouillon ; nature et libellé posés par la base ; une seule ligne par mois ; règlement', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 5 }, { jour: 12 }] });
    await regler(c.contratId, 'facture_externe');
    expect(await generer(c.contratId, M.periode)).toBeNull();
    const r = await horsHorizon(p, c.participantId, c.contratId, M.periode, 90, { nature: 'saisie', reference: 'SIN-0042' });
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ nature: 'facture_externe', libelle: 'Facturé hors Horizon', reference: 'SIN-0042' });
    expect((await horsHorizon(p, c.participantId, c.contratId, M.periode, 90)).error?.message).toMatch(/ca_externe_contrat_mois_unique|duplicate/);
    const sansDate = await p.client.from('ca_externe').update({ moyen_reglement: 'virement' }).eq('id', r.data!.id);
    expect(sansDate.error?.message).toMatch(/ca_externe_reglement_coherent/);
    const regle = await p.client.from('ca_externe').update({ regle_le: M.jour(28), moyen_reglement: 'avance_immediate', nature: 'saisie' })
      .eq('id', r.data!.id).select('nature, regle_le, moyen_reglement').single();
    expect(regle.error).toBeNull();
    expect(regle.data).toMatchObject({ nature: 'facture_externe', regle_le: M.jour(28), moyen_reglement: 'avance_immediate' });
    const ligne = (await releve(p, M.periode)).find(l => l.contrat_id === c.contratId)!;
    expect(ligne).toMatchObject({ reglement: 'facture_externe', facture_id: null, externe_nature: 'facture_externe', externe_moyen: 'avance_immediate' });
    expect(Number(ligne.montant_calcule)).toBe(90);
    expect(Number(ligne.externe_montant)).toBe(90);
  });

  it('jamais deux facturations : validation Horizon refusée si le mois est facturé ailleurs, et l\'inverse', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 6 }] });
    const factureId = (await generer(c.contratId, M.periode))!;
    const ext = await horsHorizon(p, c.participantId, c.contratId, M.periode, 45);
    expect(ext.error).toBeNull();
    expect((await p.client.rpc('valider_facture', { p_facture_id: factureId })).error?.message).toMatch(/déjà facturé hors Horizon/);
    await p.client.from('ca_externe').delete().eq('id', ext.data!.id);
    expect((await p.client.rpc('valider_facture', { p_facture_id: factureId })).error).toBeNull();
    expect((await horsHorizon(p, c.participantId, c.contratId, M.periode, 45)).error?.message).toMatch(/déjà facturé par Horizon/);
  });

  it('chiffre d\'affaires : Horizon et hors Horizon additionnés, CESU déclaratif à part', async () => {
    const p = await pro();
    const M = moisDuTest();
    const externe = await creerContrat(p, M, { seances: [{ jour: 7 }] });
    await regler(externe.contratId, 'facture_externe');
    const cesu = await creerContrat(p, M, { seances: [{ jour: 8 }] });
    await regler(cesu.contratId, 'cesu_declaratif');
    expect((await horsHorizon(p, externe.participantId, externe.contratId, M.periode, 45)).error).toBeNull();
    expect((await horsHorizon(p, cesu.participantId, cesu.contratId, M.periode, 90)).data).toMatchObject({ nature: 'cesu_declaratif', libelle: 'CESU déclaratif' });
    const r = await p.client.rpc('chiffre_affaires_mensuel', { p_debut: M.periode, p_fin: M.periode });
    expect(r.error).toBeNull();
    const lignes = r.data as { participant_id: string; ca_externe: number | string; revenus_cesu: number | string }[];
    const de = (id: string) => lignes.find(l => l.participant_id === id)!;
    expect([Number(de(externe.participantId).ca_externe), Number(de(externe.participantId).revenus_cesu)]).toEqual([45, 0]);
    expect([Number(de(cesu.participantId).ca_externe), Number(de(cesu.participantId).revenus_cesu)]).toEqual([0, 90]);
  });

  it('cloisonnement : un autre praticien ne lit pas le relevé et ne rattache rien aux contrats d\'un autre', async () => {
    const a = await pro();
    const b = await pro();
    const M = moisDuTest();
    const c = await creerContrat(a, M, { seances: [{ jour: 9 }] });
    expect((await releve(b, M.periode)).find(l => l.contrat_id === c.contratId)).toBeUndefined();
    const autreBenef = await creerContrat(b, M, { seances: [] });
    // Contrat de A sous un bénéficiaire de B : refusé par la RLS.
    const croise = await b.client.from('ca_externe').insert({ praticien_id: b.id, participant_id: autreBenef.participantId, contrat_id: c.contratId, mois: M.periode, libelle: 'x', montant: 1 });
    expect(croise.error).not.toBeNull();
  });
});
