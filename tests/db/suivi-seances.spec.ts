// tests/db/suivi-seances.spec.ts
//
// suivi_facturation_seances (migration 20261024100000) contre une VRAIE pile Supabase locale : chaque état
// et chaque motif, appelés avec le jeton du praticien comme le fait l'écran, et leur concordance avec la
// génération réelle des brouillons (generer_brouillon_facture).
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, lignesDe, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Suivi de la facturation des séances : états et motifs', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);

  const suivi = async (p: Praticien, periode: string) => {
    const r = await p.client.rpc('suivi_facturation_seances', { p_mois: periode });
    expect(r.error).toBeNull();
    return (r.data ?? []) as { seance_id: string; etat: string; motif: string | null; numero: string | null; contrat_id: string | null; avant_debut_contrat: boolean }[];
  };
  const de = (lignes: Awaited<ReturnType<typeof suivi>>, seanceId: string) => lignes.find(l => l.seance_id === seanceId);
  const seance = async (p: Praticien, participantId: string, contratId: string | null, date: string, type = 'seance') => {
    const id = randomUUID();
    await pg(c => c.query(`INSERT INTO public.seances (id, participant_id, praticien_id, contrat_id, date, heure_debut, heure_fin, duree_minutes, type, statut)
                           VALUES ($1, $2, $3, $4, $5, '10:00', '10:45', 45, $6, 'realisee')`, [id, participantId, p.id, contratId, date, type]));
    return id;
  };
  const generer = (contratId: string, periode: string) =>
    pg(c => c.query(`SELECT public.generer_brouillon_facture($1, $2::date) AS id`, [contratId, periode]).then(r => r.rows[0].id as string | null, (e: Error) => e.message));

  it('en préparation (brouillon), puis facturée avec son numéro après validation', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 3 }] });
    expect(de(await suivi(p, M.periode), c.seanceIds[0])).toMatchObject({ etat: 'en_preparation', motif: null });
    const f = (await lignesDe(c.contratId, M.periode)).factures[0];
    const v = await p.client.rpc('valider_facture', { p_facture_id: f.id });
    expect(v.error).toBeNull();
    expect(de(await suivi(p, M.periode), c.seanceIds[0])).toMatchObject({ etat: 'facturee', motif: null, numero: v.data });
  });

  it('à corriger « sans tarif » : concorde avec le refus de generer_brouillon_facture', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 4 }], tarif: false });
    expect(de(await suivi(p, M.periode), c.seanceIds[0])).toMatchObject({ etat: 'a_facturer', motif: 'sans_tarif' });
    expect(await generer(c.contratId, M.periode)).toMatch(/Aucun tarif applicable/);
  });

  it('à corriger « mois déjà facturé » : séance réalisée après la validation de la facture du mois', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 5 }] });
    const f = (await lignesDe(c.contratId, M.periode)).factures[0];
    expect((await p.client.rpc('valider_facture', { p_facture_id: f.id })).error).toBeNull();
    const tardive = await seance(p, c.participantId, c.contratId, M.jour(20));
    expect(de(await suivi(p, M.periode), tardive)).toMatchObject({ etat: 'a_facturer', motif: 'mois_deja_facture' });
    expect(await generer(c.contratId, M.periode)).toBe(f.id);   // la facture émise est renvoyée telle quelle
  });

  it('à corriger « en attente » : brouillon retiré, la séance attend le prochain calcul ; il la reprend', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 6 }] });
    await pg(cl => cl.query(`DELETE FROM public.factures WHERE contrat_id = $1 AND statut = 'brouillon'`, [c.contratId]));
    expect(de(await suivi(p, M.periode), c.seanceIds[0])).toMatchObject({ etat: 'a_facturer', motif: 'en_attente' });
    expect(await generer(c.contratId, M.periode)).toMatch(/^[0-9a-f-]{36}$/);
    expect(de(await suivi(p, M.periode), c.seanceIds[0])).toMatchObject({ etat: 'en_preparation' });
  });

  it('à corriger : sans contrat, contrat qui ne couvre pas le mois, contrat à venir', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const sansContrat = await seance(p, c.participantId, null, M.jour(7));
    // Contrat qui commence le mois suivant : ni la facture progressive ni la tâche du 1er ne le facturent.
    // (Une séance antérieure au début d'un contrat qui couvre le mois, elle, EST facturée : règle existante.)
    const suivant = moisDuTest();
    await pg(cl => cl.query(`UPDATE public.contrats SET date_debut = $2, date_fin = $3 WHERE id = $1`, [c.contratId, suivant.debut, suivant.fin]));
    const avantDebut = await seance(p, c.participantId, c.contratId, M.jour(8));
    const M2 = moisDuTest();
    const c2 = await creerContrat(p, M2, { seances: [] });
    // Statut déduit des dates (20261201120000) : « à venir » = début dans le futur.
    await pg(cl => cl.query(`UPDATE public.contrats SET date_debut = '2099-01-01', date_fin = '2099-12-31' WHERE id = $1`, [c2.contratId]));
    const aVenir = await seance(p, c2.participantId, c2.contratId, M2.jour(9));
    const l = await suivi(p, M.periode);
    expect(de(l, sansContrat)).toMatchObject({ etat: 'a_facturer', motif: 'sans_contrat' });
    expect(de(l, avantDebut)).toMatchObject({ etat: 'a_facturer', motif: 'hors_periode_contrat' });
    expect(de(await suivi(p, M2.periode), aVenir)).toMatchObject({ etat: 'a_facturer', motif: 'contrat_a_venir' });
    expect((await lignesDe(c.contratId, M.periode)).factures).toHaveLength(0);
  });

  it('bilan automatique inséré sans contrat : la base pose le contrat qui couvre la date ; une séance ordinaire reste sans contrat (20261201100000)', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const auto = randomUUID();
    await pg(cl => cl.query(`INSERT INTO public.seances (id, participant_id, praticien_id, contrat_id, date, heure_debut, heure_fin, duree_minutes, type, statut, bilan_auto)
                             VALUES ($1, $2, $3, NULL, $4, '10:00', '10:45', 45, 'bilan', 'planifiee', true)`, [auto, c.participantId, p.id, M.jour(7)]));
    const ordinaire = await seance(p, c.participantId, null, M.jour(8));
    const r = await pg(cl => cl.query(`SELECT id, contrat_id FROM public.seances WHERE id = ANY($1)`, [[auto, ordinaire]]));
    const contratDe = (id: string) => r.rows.find((x: { id: string }) => x.id === id)?.contrat_id;
    expect(contratDe(auto)).toBe(c.contratId);
    expect(contratDe(ordinaire)).toBeNull();
  });

  it('non facturables : forfait, bilans quand le praticien ne les facture pas ; un SAP est facturé (20261201100000)', async () => {
    const p = await pro();
    const M = moisDuTest();
    const sap = await creerContrat(p, M, { seances: [] });
    await pg(cl => cl.query(`UPDATE public.participants SET beneficiaire_sap = true WHERE id = $1`, [sap.participantId]));
    const sSap = await seance(p, sap.participantId, sap.contratId, M.jour(10));
    const forfait = await creerContrat(p, M, { seances: [] });
    await pg(cl => cl.query(`UPDATE public.contrats SET mode_facturation = 'forfait', montant_forfait = 200 WHERE id = $1`, [forfait.contratId]));
    const sForfait = await seance(p, forfait.participantId, forfait.contratId, M.jour(11));
    const b = await creerContrat(p, M, { seances: [] });
    const sInitial = await seance(p, b.participantId, b.contratId, M.jour(12), 'bilan_initial');
    const sBilan = await seance(p, b.participantId, b.contratId, M.jour(13), 'bilan');
    const l = await suivi(p, M.periode);
    expect(de(l, sSap)).toMatchObject({ etat: 'en_preparation' });
    expect(de(l, sForfait)).toMatchObject({ etat: 'non_facturable', motif: 'forfait' });
    expect(de(l, sInitial)).toMatchObject({ etat: 'non_facturable', motif: 'bilan_non_facture' });
    expect(de(l, sBilan)).toMatchObject({ etat: 'non_facturable', motif: 'bilan_non_facture' });
    // Concordance : le SAP a son brouillon, le contrat aux seuls bilans n'en a pas.
    expect(await generer(sap.contratId, M.periode)).not.toBeNull();
    expect(await generer(b.contratId, M.periode)).toBeNull();
  });

  it('signal « avant le début du contrat » : la séance reste facturée (règle inchangée), seulement signalée', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    await pg(cl => cl.query(`UPDATE public.contrats SET date_debut = $2 WHERE id = $1`, [c.contratId, M.jour(15)]));
    const avant = await seance(p, c.participantId, c.contratId, M.jour(8));
    const apres = await seance(p, c.participantId, c.contratId, M.jour(20));
    const l = await suivi(p, M.periode);
    expect(de(l, avant)).toMatchObject({ etat: 'en_preparation', avant_debut_contrat: true });
    expect(de(l, apres)).toMatchObject({ etat: 'en_preparation', avant_debut_contrat: false });
  });

  it('seulement les séances RÉALISÉES du mois demandé', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 3 }, { jour: 4, statut: 'annulee' }, { jour: 5, statut: 'planifiee' }] });
    expect((await suivi(p, M.periode)).map(l => l.seance_id)).toEqual([c.seanceIds[0]]);
  });

  // « Regrouper en une facture » de « Mon mois » (23/12/2026) : l'écran ne déplace que les séances, la base refait les brouillons.
  it('deux contrats le même mois : regrouper les séances donne une seule facture, au même total', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 3 }] });
    const second = randomUUID();
    await pg(async cl => {
      await cl.query(`INSERT INTO public.contrats (id, participant_id, praticien_id, date_debut, date_fin, duree_indeterminee, statut, jours_fixe)
                      VALUES ($1, $2, $3, $4, $5, false, 'actif', ARRAY['mar'])`, [second, c.participantId, p.id, M.debut, M.fin]);
      await cl.query(`INSERT INTO public.tarifs_contrats (contrat_id, tarif_seance, date_debut_validite) VALUES ($1, 45, $2)`, [second, M.debut]);
    });
    const deplacees = [await seance(p, c.participantId, second, M.jour(10)), await seance(p, c.participantId, second, M.jour(17))];
    expect((await lignesDe(c.contratId, M.periode)).factures[0].ht).toBe(45);
    expect((await lignesDe(second, M.periode)).factures[0].ht).toBe(90);

    const r = await p.client.from('seances').update({ contrat_id: c.contratId })
      .in('id', deplacees).eq('contrat_id', second).eq('statut', 'realisee').select('id');
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(2);
    expect((await lignesDe(second, M.periode)).factures).toEqual([]);
    const une = await lignesDe(c.contratId, M.periode);
    expect(une.factures).toHaveLength(1);
    expect(une.factures[0].ht).toBe(135);
    expect(une.lignes).toHaveLength(3);
  });

  it('cloisonnement : un autre praticien ne voit rien ; anon ne peut pas appeler la fonction', async () => {
    const a = await pro();
    const b = await pro();
    const M = moisDuTest();
    await creerContrat(a, M, { seances: [{ jour: 3 }] });
    expect(await suivi(b, M.periode)).toEqual([]);
    const anonyme = createClient(API_URL, anon, { auth: { persistSession: false } });
    expect((await anonyme.rpc('suivi_facturation_seances', { p_mois: M.periode })).error?.message ?? '').toMatch(/permission denied/);
  });
});
