// tests/db/reglement-contrats.spec.ts
//
// Règlement des contrats (migration 20261201130000) contre une VRAIE pile Supabase locale : héritage
// contrat → structure → profil, aucun brouillon sans facture, motif du suivi, effet immédiat d'un
// changement, et lecture de la règle effective sous la RLS du praticien.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, lignesDe, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Règlement des contrats : facture, relevé de la structure, CESU déclaratif', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);
  const effectif = async (p: Praticien, contratId: string) => {
    const r = await p.client.rpc('reglement_contrat_effectif', { p_contrat_id: contratId });
    expect(r.error).toBeNull();
    return r.data as string | null;
  };
  const generer = (contratId: string, periode: string) =>
    pg(c => c.query(`SELECT public.generer_brouillon_facture($1, $2::date) AS id`, [contratId, periode]).then(r => r.rows[0].id as string | null));
  const structure = async (p: Praticien) => {
    const id = randomUUID();
    await pg(c => c.query(`INSERT INTO public.structures (id, praticien_id, nom, type, contact_email, token_acces) VALUES ($1, $2, 'Structure test', 'association', 'structure@example.com', md5(random()::text))`, [id, p.id]));
    return id;
  };

  it('par défaut : facture, comme avant', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 3 }] });
    expect(await effectif(p, c.contratId)).toBe('facture');
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
  });

  it('structure qui paie sur relevé : ses bénéficiaires n\'ont plus de brouillon ; un contrat peut faire exception', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 4 }] });
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
    const s = await structure(p);
    await pg(cl => cl.query(`UPDATE public.participants SET structure_id = $2 WHERE id = $1`, [c.participantId, s]));
    await pg(cl => cl.query(`UPDATE public.structures SET reglement_beneficiaires = 'releve_structure' WHERE id = $1`, [s]));
    expect(await effectif(p, c.contratId)).toBe('releve_structure');
    expect(await generer(c.contratId, M.periode)).toBeNull();
    expect((await lignesDe(c.contratId, M.periode)).factures).toHaveLength(0);
    await pg(cl => cl.query(`UPDATE public.contrats SET reglement = 'facture' WHERE id = $1`, [c.contratId]));
    expect(await effectif(p, c.contratId)).toBe('facture');
    expect(await generer(c.contratId, M.periode)).not.toBeNull();
  });

  it('CESU déclaratif sur le contrat : pas de brouillon, séance « réglée sans facture » dans le suivi', async () => {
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

  it('profil en CESU déclaratif : hérité par tous les contrats sans choix propre', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [{ jour: 6 }] });
    await pg(cl => cl.query(`UPDATE public.praticiens SET reglement_defaut = 'cesu_declaratif' WHERE id = $1`, [p.id]));
    expect(await effectif(p, c.contratId)).toBe('cesu_declaratif');
  });

  it('valeurs refusées par la base', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    await expect(pg(cl => cl.query(`UPDATE public.contrats SET reglement = 'autre' WHERE id = $1`, [c.contratId]))).rejects.toThrow(/contrats_reglement_valide/);
    await expect(pg(cl => cl.query(`UPDATE public.praticiens SET reglement_defaut = 'releve_structure' WHERE id = $1`, [p.id]))).rejects.toThrow(/praticiens_reglement_defaut_valide/);
  });

  it('un autre praticien ne lit pas le règlement d\'un contrat qui n\'est pas le sien', async () => {
    const p = await pro();
    const autre = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    expect(await effectif(autre, c.contratId)).toBeNull();
  });
});
