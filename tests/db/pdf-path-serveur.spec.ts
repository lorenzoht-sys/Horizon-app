// tests/db/pdf-path-serveur.spec.ts
//
// Le chemin du PDF d'une facture n'est écrit que par le serveur (migration
// 20261220100000_pdf_path_reserve_serveur.sql, audit du 2026-12-09, F303), contre une VRAIE pile
// Supabase locale :
//   * un praticien ne peut pas faire pointer sa facture validée vers le PDF d'un autre praticien, et
//     l'espace patient ne signe donc jamais ce fichier ;
//   * il ne peut pas non plus écrire son propre chemin, ni l'effacer : seul le serveur l'attribue ;
//   * le serveur (service_role) et une session postgres l'écrivent comme avant ;
//   * une écriture qui renvoie la même valeur n'est pas refusée (et le trigger, déclaré
//     `UPDATE OF pdf_path`, ne se déclenche pas sur les autres colonnes).
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { urlPdfFacturePatient } from '../../api/_lib/facturesPatient.js';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

/** Code Postgres du refus (droit insuffisant) : toute autre erreur ne prouverait rien. */
const REFUS = '42501';

decrire('pdf_path des factures réservé au serveur', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });

  let A: Praticien;
  let B: Praticien;
  let factureA: { id: string; participantId: string; chemin: string };
  let factureB: { id: string; participantId: string; chemin: string };

  /** Facture validée, avec son PDF déposé comme le ferait l'Edge Function (absente en local). */
  async function factureValidee(p: Praticien, contenu: string) {
    const ct = await creerContrat(p, moisDuTest(), { seances: [{ jour: 3 }] });
    const id = (await pg(c => c.query(`SELECT id FROM public.factures WHERE contrat_id = $1 AND type = 'facture'`, [ct.contratId]))).rows[0].id as string;
    expect((await p.client.rpc('valider_facture', { p_facture_id: id })).error).toBeNull();
    const numero = (await pg(c => c.query(`SELECT numero FROM public.factures WHERE id = $1`, [id]))).rows[0].numero as string;
    const chemin = `${p.id}/${numero}.pdf`;
    const up = await serviceClient.storage.from('factures').upload(chemin, new Blob([contenu], { type: 'application/pdf' }), { upsert: true });
    expect(up.error).toBeNull();
    const maj = await serviceClient.from('factures').update({ pdf_path: chemin }).eq('id', id).select('id');
    expect(maj.error).toBeNull();
    expect(maj.data).toHaveLength(1);
    return { id, participantId: ct.participantId, chemin };
  }

  const cheminDe = async (id: string) =>
    (await pg(c => c.query(`SELECT pdf_path FROM public.factures WHERE id = $1`, [id]))).rows[0].pdf_path as string | null;

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
    factureA = await factureValidee(A, '%PDF-1.4 facture A');
    factureB = await factureValidee(B, '%PDF-1.4 facture B');
  });

  it('le serveur attribue le chemin (service_role), et la ligne le garde', async () => {
    expect(await cheminDe(factureA.id)).toBe(factureA.chemin);
    expect(await cheminDe(factureB.id)).toBe(factureB.chemin);
  });

  it('un praticien ne peut pas faire pointer sa facture vers le PDF d\'un autre praticien', async () => {
    const { error } = await A.client.from('factures').update({ pdf_path: factureB.chemin }).eq('id', factureA.id);
    expect(error?.code).toBe(REFUS);
    expect(await cheminDe(factureA.id)).toBe(factureA.chemin);

    // L'espace patient du bénéficiaire de A continue de servir le PDF de A, jamais celui de B.
    const r = await urlPdfFacturePatient(serviceClient, factureA.participantId, factureA.id);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await (await fetch(r.url)).text()).toBe('%PDF-1.4 facture A');
  });

  it('un praticien ne peut ni réécrire ni effacer le chemin de sa propre facture', async () => {
    const autre = await A.client.from('factures').update({ pdf_path: `${A.id}/autre.pdf` }).eq('id', factureA.id);
    expect(autre.error?.code).toBe(REFUS);
    const efface = await A.client.from('factures').update({ pdf_path: null }).eq('id', factureA.id);
    expect(efface.error?.code).toBe(REFUS);
    expect(await cheminDe(factureA.id)).toBe(factureA.chemin);
  });

  it('un praticien ne peut pas créer une facture qui porte déjà un chemin de PDF', async () => {
    const M = moisDuTest();
    const ct = await creerContrat(A, M);
    const { error } = await A.client.from('factures').insert({
      praticien_id: A.id, contrat_id: ct.contratId, participant_id: ct.participantId,
      periode: M.periode, circuit: 'classique', pdf_path: factureB.chemin,
    });
    expect(error?.code).toBe(REFUS);
    const n = (await pg(c => c.query(`SELECT count(*)::int AS n FROM public.factures WHERE pdf_path = $1`, [factureB.chemin]))).rows[0].n;
    expect(n).toBe(1);
  });

  it('renvoyer la même valeur reste permis (le trigger ne refuse qu\'un changement)', async () => {
    const meme = await A.client.from('factures').update({ pdf_path: factureA.chemin }).eq('id', factureA.id).select('id');
    expect(meme.error).toBeNull();
    expect(meme.data).toHaveLength(1);
    expect(await cheminDe(factureA.id)).toBe(factureA.chemin);
  });

  it('une session postgres directe (SQL Editor) écrit le chemin comme avant', async () => {
    await pg(c => c.query(`UPDATE public.factures SET pdf_path = NULL WHERE id = $1`, [factureB.id]));
    expect(await cheminDe(factureB.id)).toBeNull();
    await pg(c => c.query(`UPDATE public.factures SET pdf_path = $2 WHERE id = $1`, [factureB.id, factureB.chemin]));
    expect(await cheminDe(factureB.id)).toBe(factureB.chemin);
  });
});
