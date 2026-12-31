// tests/db/structure-payeuse.spec.ts
//
// Une structure paie les séances d'une personne (2026-12-23, migration 20261228100000), contre une VRAIE pile
// Supabase locale : ce que les écrans écrivent, ce que la facture fige, qui la voit, et ce que la base refuse.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).

import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SELECT_BROUILLON_EDITION, lireBrouillon } from '../../src/lib/facturesAValider.js';
import { SELECT_FACTURATION_STRUCTURE, facturationStructureVersMiseAJour, lireStructurePayeuse } from '../../src/lib/facturationStructure.js';
import { payeurVersMiseAJour } from '../../src/lib/payeurContrat.js';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

const FICHE = {
  raisonSociale: 'Association Test', siret: '732 829 320 00074', rue: '1 rue Fictive', codePostal: '00000', ville: 'Villetest',
  email: 'compta@example.com', delai: '45', mentions: 'Bon de commande 12',
};

decrire('Structure payeuse', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);
  const creerStructure = async (p: Praticien, fiche: typeof FICHE | null = FICHE) => {
    const id = randomUUID();
    expect((await p.client.from('structures').insert({ id, praticien_id: p.id, nom: 'Résidence Test', contact_email: 'contact@example.com' })).error).toBeNull();
    if (fiche) {
      const r = await p.client.from('structures').update(facturationStructureVersMiseAJour(fiche)).eq('id', id).select(SELECT_FACTURATION_STRUCTURE);
      expect(r.error).toBeNull();
      expect(lireStructurePayeuse((r.data as unknown as Record<string, unknown>[])[0]).facturation).toEqual({ ...FICHE, siret: '73282932000074' });
    }
    return id;
  };
  const payeePar = (p: Praticien, contratId: string, structureId: string) =>
    p.client.from('contrats').update(payeurVersMiseAJour({ type: 'structure', nom: '', adresse: '', email: '', structureId, reglement: 'facture' })).eq('id', contratId).select('id');
  const brouillonDe = async (contratId: string) =>
    (await pg(c => c.query(`SELECT id FROM public.factures WHERE contrat_id = $1 AND type = 'facture'`, [contratId]))).rows[0].id as string;
  const facture = async (id: string) =>
    (await pg(c => c.query(`SELECT snapshot_destinataire AS d, echeance - date_emission AS delai, statut FROM public.factures WHERE id = $1`, [id]))).rows[0];

  it('la facture part à la structure, sans l\'adresse du bénéficiaire (même manquante), au délai de la structure', async () => {
    const p = await pro();
    const s = await creerStructure(p);
    const ct = await creerContrat(p, moisDuTest(), { seances: [{ jour: 3 }], adresse: false });
    expect((await payeePar(p, ct.contratId, s)).error).toBeNull();
    const id = await brouillonDe(ct.contratId);
    const lu = await p.client.from('factures').select(SELECT_BROUILLON_EDITION).eq('id', id).single();
    expect(lu.error).toBeNull();
    expect(lireBrouillon(lu.data as never).payeur).toEqual({ type: 'structure', nom: 'Association Test', adresse: '1 rue Fictive\n00000 Villetest', structureId: s });

    expect((await p.client.rpc('valider_facture', { p_facture_id: id })).error).toBeNull();
    const f = await facture(id);
    expect(f.delai).toBe(45);
    expect(f.d).toEqual({
      role: 'structure', nom: 'Association Test', siret: '73282932000074', email: 'compta@example.com', mentions: 'Bon de commande 12',
      adresse: { rue: '1 rue Fictive', code_postal: '00000', ville: 'Villetest' }, eligible_credit_impot: false,
      beneficiaire: { nom: 'BenefCron', prenom: 'Alice' },
    });
    const vus = await serviceClient.rpc('documents_du_beneficiaire', { p_participant_id: ct.participantId });
    expect(vus.data).toEqual([]);
  });

  it('« Cette structure paie » depuis sa fiche : jamais à la place d\'un proche ou d\'un règlement sans facture', async () => {
    const p = await pro();
    const s = await creerStructure(p);
    const ct = await creerContrat(p, moisDuTest(), { seances: [{ jour: 3 }] });
    // Même requête que fairePayerParStructure (src/lib/acces/contrats.ts).
    const clic = () => p.client.from('contrats').update({ payeur_type: 'structure', payeur_structure_id: s })
      .eq('id', ct.contratId).eq('payeur_type', 'beneficiaire').eq('reglement', 'facture').select('id');
    const poser = (f: Partial<Parameters<typeof payeurVersMiseAJour>[0]>) => p.client.from('contrats')
      .update(payeurVersMiseAJour({ type: 'beneficiaire', nom: '', adresse: '', email: '', structureId: '', reglement: 'facture', ...f })).eq('id', ct.contratId).select('id');
    expect((await poser({ type: 'proche', nom: 'Proche Test', adresse: '1 rue A', email: 'proche@example.com' })).error).toBeNull();
    expect((await clic()).data).toEqual([]);
    expect((await poser({ reglement: 'cesu_declaratif' })).error).toBeNull();
    expect((await clic()).data).toEqual([]);
    expect((await poser({})).error).toBeNull();
    expect((await clic()).data).toHaveLength(1);
  });

  it('un avoir part chez celui qui a reçu la facture, même si le payeur a changé depuis', async () => {
    const p = await pro();
    const s = await creerStructure(p);
    const ct = await creerContrat(p, moisDuTest(), { seances: [{ jour: 3 }] });
    await payeePar(p, ct.contratId, s);
    const id = await brouillonDe(ct.contratId);
    expect((await p.client.rpc('valider_facture', { p_facture_id: id })).error).toBeNull();
    const retour = payeurVersMiseAJour({ type: 'beneficiaire', nom: '', adresse: '', email: '', structureId: '', reglement: 'facture' });
    expect((await p.client.from('contrats').update(retour).eq('id', ct.contratId)).error).toBeNull();
    const [l] = (await pg(c => c.query(`SELECT id FROM public.lignes_facture WHERE facture_id = $1`, [id]))).rows;
    const a = await p.client.rpc('creer_avoir', { p_facture_id: id, p_motif: 'Erreur', p_lignes: [{ ligne_id: l.id, quantite: 1 }], p_geste: null, p_total_attendu: 45 });
    expect(a.error).toBeNull();
    const avoir = (await pg(c => c.query(`SELECT snapshot_destinataire AS d FROM public.factures WHERE facture_origine_id = $1`, [id]))).rows[0];
    expect(avoir.d).toEqual((await facture(id)).d);
  });

  it('refuse une facture sans adresse de structure, en le disant', async () => {
    const p = await pro();
    const s = await creerStructure(p, null);
    const ct = await creerContrat(p, moisDuTest(), { seances: [{ jour: 3 }] });
    await payeePar(p, ct.contratId, s);
    const r = await p.client.rpc('valider_facture', { p_facture_id: await brouillonDe(ct.contratId) });
    expect(r.error?.message).toMatch(/Adresse de facturation de la structure incomplète/);
  });

  it('la structure d\'un autre praticien est refusée, et une structure qui paie ne se supprime pas', async () => {
    const p = await pro();
    const autre = await pro();
    const ct = await creerContrat(p, moisDuTest());
    expect((await payeePar(p, ct.contratId, await creerStructure(autre))).error?.message).toMatch(/Structure payeuse introuvable/);
    const s = await creerStructure(p);
    await payeePar(p, ct.contratId, s);
    expect((await p.client.from('structures').delete().eq('id', s).select('id')).error?.code).toBe('23503');
  });

  it('régime « exonéré » : accepté sans taux, refusé avec un taux, aucune TVA sur la facture', async () => {
    const p = await pro();
    expect((await p.client.from('praticiens').update({ regime_tva: 'exonere', taux_tva: 10 }).eq('id', p.id)).error?.message).toMatch(/praticiens_taux_tva_coherent/);
    expect((await p.client.from('praticiens').update({ regime_tva: 'exonere', taux_tva: null }).eq('id', p.id)).error).toBeNull();
    const ct = await creerContrat(p, moisDuTest(), { seances: [{ jour: 3 }] });
    const id = await brouillonDe(ct.contratId);
    expect((await p.client.rpc('valider_facture', { p_facture_id: id })).error).toBeNull();
    const r = (await pg(c => c.query(`SELECT total::float8 AS total, montant_tva::float8 AS tva, snapshot_emetteur->>'regime_tva' AS regime FROM public.factures WHERE id = $1`, [id]))).rows[0];
    expect(r).toEqual({ total: 45, tva: 0, regime: 'exonere' });
  });
});
