// tests/db/brouillon-modifiable.spec.ts
//
// Brouillon de facture modifiable à la main (migration 20261205100000) contre une VRAIE pile Supabase locale :
//   - modifier_brouillon_facture remplace les lignes (quantité, prix, libellé, ligne libre, suppression) et
//     recalcule les totaux ; le total affiché doit être exact ;
//   - un brouillon modifié n'est plus recalculé par les séances, le tarif ni un appel direct : seule l'alerte
//     « des séances ont changé » suit ;
//   - retablir_brouillon_automatique revient au calcul depuis les séances ;
//   - un autre praticien ne peut rien ; une facture validée ne se modifie plus ;
//   - la durée d'une séance réalisée met à jour le libellé d'un brouillon automatique ;
//   - un brouillon supprimé (20261205110000) ne revient pas, ne se valide pas, se rétablit ; les séances restent.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

interface Ligne { id: string; libelle: string; quantite: number; prix_unitaire: number; seance_id: string | null }

decrire('Brouillon modifiable à la main', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);

  const facture = (contratId: string, periode: string) => pg(async c => {
    const f = (await c.query(
      `SELECT id, statut, total::float8 AS total, modifiee_le, seances_changees_le FROM public.factures WHERE contrat_id = $1 AND periode = $2`,
      [contratId, periode])).rows[0];
    const lignes = f
      ? (await c.query(`SELECT id, libelle, quantite::float8 AS quantite, prix_unitaire::float8 AS prix_unitaire, seance_id
                          FROM public.lignes_facture WHERE facture_id = $1 ORDER BY libelle`, [f.id])).rows as Ligne[]
      : [];
    return { f, lignes };
  });

  const ajouterSeance = (c: { participantId: string; contratId: string }, praticienId: string, date: string) =>
    pg(cl => cl.query(
      `INSERT INTO public.seances (participant_id, praticien_id, contrat_id, date, heure_debut, heure_fin, duree_minutes, type, statut)
       VALUES ($1, $2, $3, $4, '10:00', '11:00', 60, 'seance', 'realisee')`,
      [c.participantId, praticienId, c.contratId, date]));

  it('modifie quantité, prix et libellé, ajoute et retire des lignes ; totaux recalculés', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }, { jour: 10 }] });
    const avant = await facture(c.contratId, mois.periode);
    expect(avant.f.total).toBe(90);
    const [l1, l2] = avant.lignes;

    const { data, error } = await p.client.rpc('modifier_brouillon_facture', {
      p_facture_id: avant.f.id,
      p_lignes: [
        { id: l1.id, libelle: `${l1.libelle} — 1 h réalisée`, quantite: 0.5, prix_unitaire: 45 },
        { libelle: 'Matériel', quantite: 1, prix_unitaire: 10 },
      ],
      p_total_attendu: 32.5,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ total: 32.5 });

    const apres = await facture(c.contratId, mois.periode);
    expect(apres.f.total).toBe(32.5);
    expect(apres.f.modifiee_le).not.toBeNull();
    expect(apres.lignes.map(l => l.libelle)).toEqual(['Matériel', `${l1.libelle} — 1 h réalisée`]);
    expect(apres.lignes.find(l => l.id === l1.id)?.seance_id).toBe(c.seanceIds[0]);   // la séance reste liée
    expect(apres.lignes.some(l => l.id === l2.id)).toBe(false);
  });

  it('refuse un total affiché faux, une quantité nulle, une facture vide', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const { f } = await facture(c.contratId, mois.periode);
    const essai = (lignes: unknown[], total: number) =>
      p.client.rpc('modifier_brouillon_facture', { p_facture_id: f.id, p_lignes: lignes, p_total_attendu: total });
    expect((await essai([{ libelle: 'x', quantite: 1, prix_unitaire: 10 }], 11)).error?.message).toMatch(/total/);
    expect((await essai([{ libelle: 'x', quantite: 0, prix_unitaire: 10 }], 0)).error?.message).toMatch(/quantité/);
    expect((await essai([{ libelle: ' ', quantite: 1, prix_unitaire: 10 }], 10)).error?.message).toMatch(/libellé/);
    expect((await essai([], 0)).error?.message).toMatch(/au moins une ligne/);
    expect((await facture(c.contratId, mois.periode)).f.total).toBe(45);              // rien n'a changé
  });

  it('un brouillon modifié ne suit plus les séances : alerte, puis retour au calcul automatique', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const { f, lignes } = await facture(c.contratId, mois.periode);
    await p.client.rpc('modifier_brouillon_facture', {
      p_facture_id: f.id, p_lignes: [{ id: lignes[0].id, libelle: lignes[0].libelle, quantite: 1, prix_unitaire: 40 }], p_total_attendu: 40,
    });

    // Un appel direct (cron du 1er, « Refaire ») ne change rien et ne lève pas d'alerte.
    await p.client.rpc('generer_brouillon_facture', { p_contrat_id: c.contratId, p_periode: mois.periode });
    expect((await facture(c.contratId, mois.periode)).f).toMatchObject({ total: 40, seances_changees_le: null });

    // Une nouvelle séance réalisée : le brouillon reste tel que modifié, l'alerte est posée.
    await ajouterSeance(c, p.id, mois.jour(12));
    const alerte = await facture(c.contratId, mois.periode);
    expect(alerte.f.total).toBe(40);
    expect(alerte.f.seances_changees_le).not.toBeNull();

    // Corriger le tarif ne recalcule pas non plus.
    await pg(cl => cl.query(`UPDATE public.tarifs_contrats SET tarif_seance = 50 WHERE contrat_id = $1`, [c.contratId]));
    expect((await facture(c.contratId, mois.periode)).f.total).toBe(40);

    const { error } = await p.client.rpc('retablir_brouillon_automatique', { p_facture_id: f.id });
    expect(error).toBeNull();
    expect((await facture(c.contratId, mois.periode)).f).toMatchObject({ total: 100, modifiee_le: null, seances_changees_le: null });
  });

  it('un autre praticien ne peut ni modifier ni rétablir ; une facture validée ne se modifie plus', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const autre = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const { f, lignes } = await facture(c.contratId, mois.periode);
    const corps = { p_facture_id: f.id, p_lignes: [{ id: lignes[0].id, libelle: 'x', quantite: 1, prix_unitaire: 1 }], p_total_attendu: 1 };

    expect((await autre.client.rpc('modifier_brouillon_facture', corps)).error?.message).toMatch(/introuvable/);
    expect((await autre.client.rpc('retablir_brouillon_automatique', { p_facture_id: f.id })).error?.message).toMatch(/introuvable/);
    expect((await facture(c.contratId, mois.periode)).f.total).toBe(45);

    const v = await p.client.rpc('valider_facture', { p_facture_id: f.id });
    expect(v.error).toBeNull();
    expect((await p.client.rpc('modifier_brouillon_facture', corps)).error?.message).toMatch(/déjà validée/);
  });

  it('corriger la durée d\'une séance réalisée met à jour le libellé du brouillon automatique', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    expect((await facture(c.contratId, mois.periode)).lignes[0].libelle).toContain('(45 min)');
    await pg(cl => cl.query(`UPDATE public.seances SET duree_minutes = 60 WHERE id = $1`, [c.seanceIds[0]]));
    expect((await facture(c.contratId, mois.periode)).lignes[0].libelle).toContain('(1 h)');
  });

  it('un brouillon supprimé ne revient pas, ne se valide pas, se rétablit ; les séances restent', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const { f } = await facture(c.contratId, mois.periode);
    expect((await p.client.rpc('supprimer_brouillon_facture', { p_facture_id: f.id })).error).toBeNull();

    await ajouterSeance(c, p.id, mois.jour(12));
    const g = await p.client.rpc('generer_brouillon_facture', { p_contrat_id: c.contratId, p_periode: mois.periode });
    expect(g.data).toBeNull();
    const apres = await facture(c.contratId, mois.periode);
    expect(apres.f).toMatchObject({ id: f.id, total: 45 });
    expect(await pg(async cl => (await cl.query(`SELECT count(*)::int AS n FROM public.seances WHERE contrat_id = $1`, [c.contratId])).rows[0].n)).toBe(2);

    expect((await p.client.rpc('valider_facture', { p_facture_id: f.id })).error?.message).toMatch(/supprimé/);
    expect((await p.client.rpc('restaurer_brouillon_facture', { p_facture_id: f.id })).error).toBeNull();
    expect((await facture(c.contratId, mois.periode)).f.total).toBe(90);
  });

  it('une facture émise ne se supprime pas ; un autre praticien ne peut rien', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const autre = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const { f } = await facture(c.contratId, mois.periode);
    expect((await autre.client.rpc('supprimer_brouillon_facture', { p_facture_id: f.id })).error?.message).toMatch(/introuvable/);
    expect((await p.client.rpc('valider_facture', { p_facture_id: f.id })).error).toBeNull();
    expect((await p.client.rpc('supprimer_brouillon_facture', { p_facture_id: f.id })).error?.message).toMatch(/déjà émise/);
  });
});
