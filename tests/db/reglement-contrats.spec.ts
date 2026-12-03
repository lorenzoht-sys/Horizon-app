// tests/db/reglement-contrats.spec.ts
//
// Règlement des contrats (migration 20261201130000) contre une VRAIE pile Supabase locale : une colonne
// par contrat (facture par défaut), aucun brouillon sans facture, motif du suivi, écriture par l'écran
// sous la RLS du praticien.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { SELECT_PAYEUR, lirePayeur, payeurVersMiseAJour } from '../../src/lib/payeurContrat.js';
import { API_URL, clesLocales, creerContrat, creerPraticien, lignesDe, moisDuTest, pg, pileDisponible } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Règlement des contrats : facture, relevé d\'une structure, CESU déclaratif', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);
  const generer = (contratId: string, periode: string) =>
    pg(c => c.query(`SELECT public.generer_brouillon_facture($1, $2::date) AS id`, [contratId, periode]).then(r => r.rows[0].id as string | null));
  const reglementDe = (contratId: string) =>
    pg(c => c.query(`SELECT reglement FROM public.contrats WHERE id = $1`, [contratId]).then(r => r.rows[0].reglement as string));

  it('par défaut : facture, comme avant', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 3 }] });
    expect(await reglementDe(c.contratId)).toBe('facture');
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
  });

  it('payé par une structure sur relevé, choisi à l\'écran : plus de brouillon ; revenir à la facture le rétablit', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 4 }] });
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
    const avant = lirePayeur(null);
    const r = await p.client.from('contrats').update(payeurVersMiseAJour({ ...avant, reglement: 'releve_structure' })).eq('id', c.contratId).select(SELECT_PAYEUR);
    expect(r.error).toBeNull();
    expect(lirePayeur(r.data![0] as Record<string, unknown>).reglement).toBe('releve_structure');
    expect(await generer(c.contratId, M.periode)).toBeNull();
    expect((await lignesDe(c.contratId, M.periode)).factures).toHaveLength(0);
    await p.client.from('contrats').update(payeurVersMiseAJour({ ...avant, reglement: 'facture' })).eq('id', c.contratId);
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
  });

  it('CESU déclaratif : pas de brouillon, séance « réglée sans facture » dans le suivi', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 5 }] });
    await pg(cl => cl.query(`UPDATE public.contrats SET reglement = 'cesu_declaratif' WHERE id = $1`, [c.contratId]));
    expect(await generer(c.contratId, M.periode)).toBeNull();
    const r = await p.client.rpc('suivi_facturation_seances', { p_mois: M.periode });
    expect(r.error).toBeNull();
    const ligne = (r.data as { seance_id: string; etat: string; motif: string | null }[]).find(l => l.seance_id === c.seanceIds[0]);
    expect(ligne).toMatchObject({ etat: 'non_facturable', motif: 'reglement_sans_facture' });
  });

  it('facturé avec un autre logiciel (avance immédiate) : le brouillon existant disparaît, rien n\'est validable', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 6 }] });
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
    const avant = lirePayeur(null);
    const r = await p.client.from('contrats').update(payeurVersMiseAJour({ ...avant, reglement: 'facture_externe' })).eq('id', c.contratId).select(SELECT_PAYEUR);
    expect(r.error).toBeNull();
    expect(lirePayeur(r.data![0] as Record<string, unknown>).reglement).toBe('facture_externe');
    expect(await generer(c.contratId, M.periode)).toBeNull();
    expect((await lignesDe(c.contratId, M.periode)).factures).toHaveLength(0);
    const s = await p.client.rpc('suivi_facturation_seances', { p_mois: M.periode });
    const ligne = (s.data as { seance_id: string; etat: string; motif: string | null }[]).find(l => l.seance_id === c.seanceIds[0]);
    expect(ligne).toMatchObject({ etat: 'non_facturable', motif: 'reglement_sans_facture' });
  });

  it('valeur inconnue ou vide refusée par la base', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    await expect(pg(cl => cl.query(`UPDATE public.contrats SET reglement = 'autre' WHERE id = $1`, [c.contratId]))).rejects.toThrow(/contrats_reglement_valide/);
    await expect(pg(cl => cl.query(`UPDATE public.contrats SET reglement = NULL WHERE id = $1`, [c.contratId]))).rejects.toThrow(/null/i);
  });

  it('un autre praticien ne modifie pas le règlement d\'un contrat qui n\'est pas le sien (RLS : 0 ligne)', async () => {
    const p = await pro();
    const autre = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    const r = await autre.client.from('contrats').update({ reglement: 'cesu_declaratif' }).eq('id', c.contratId).select('id');
    expect(r.data ?? []).toHaveLength(0);
    expect(await reglementDe(c.contratId)).toBe('facture');
  });
});
