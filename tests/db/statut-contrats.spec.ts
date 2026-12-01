// tests/db/statut-contrats.spec.ts
//
// Statut des contrats déduit des dates (migration 20261201120000) contre une VRAIE pile Supabase locale :
// la règle à l'écriture (trigger), l'actualisation quotidienne (service_role seul) et les cas limites.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Statut des contrats déduit des dates', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);
  const statutDe = (id: string) => pg(c => c.query(`SELECT statut FROM public.contrats WHERE id = $1`, [id]).then(r => r.rows[0].statut as string));
  const majDates = (id: string, debut: string, fin: string, extra = '') =>
    pg(c => c.query(`UPDATE public.contrats SET date_debut = $2, date_fin = $3 ${extra} WHERE id = $1`, [id, debut, fin]));

  it('date de fin passée : « terminé » dès l\'écriture, même écrit « actif »', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });   // mois passé (fixtures)
    expect(await statutDe(c.contratId)).toBe('termine');
  });

  it('début dans le futur : « à venir » ; « actif » une fois commencé', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    await pg(cl => cl.query(`UPDATE public.contrats SET statut = 'actif' WHERE id = $1`, [c.contratId]));
    await majDates(c.contratId, '2099-01-01', '2099-12-31', `, statut = 'actif'`);
    expect(await statutDe(c.contratId)).toBe('a_venir');
    await majDates(c.contratId, '2001-01-01', '2099-12-31');
    expect(await statutDe(c.contratId)).toBe('actif');
  });

  it('« suspendu » reste un choix, sauf si la date de fin est passée', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    await majDates(c.contratId, '2001-01-01', '2099-12-31', `, statut = 'suspendu'`);
    expect(await statutDe(c.contratId)).toBe('suspendu');
    await majDates(c.contratId, '2001-01-01', '2001-12-31');
    expect(await statutDe(c.contratId)).toBe('termine');
  });

  it('« terminé » ne se défait pas seul : ni par l\'actualisation, ni en touchant au début', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    // Fin anticipée avec une date de fin encore future (données d'avant « Terminer » qui avance la fin).
    await majDates(c.contratId, '2001-01-01', '2099-12-31', `, statut = 'actif'`);
    await pg(cl => cl.query(`UPDATE public.contrats SET statut = 'termine' WHERE id = $1`, [c.contratId]));
    expect(await statutDe(c.contratId)).toBe('termine');
    expect((await serviceClient.rpc('actualiser_statuts_contrats')).error).toBeNull();
    expect(await statutDe(c.contratId)).toBe('termine');
    await pg(cl => cl.query(`UPDATE public.contrats SET date_debut = '2002-01-01' WHERE id = $1`, [c.contratId]));
    expect(await statutDe(c.contratId)).toBe('termine');
  });

  it('repousser la fin d\'un contrat terminé le prolonge : rouvert puis reclassé par ses dates', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });   // échu : terminé
    expect(await statutDe(c.contratId)).toBe('termine');
    await majDates(c.contratId, '2001-01-01', '2099-12-31');
    expect(await statutDe(c.contratId)).toBe('actif');
    const c2 = await creerContrat(p, moisDuTest(), { seances: [] });
    await majDates(c2.contratId, '2099-01-01', '2099-12-31');
    expect(await statutDe(c2.contratId)).toBe('a_venir');
    // Repousser la fin… dans le passé ne rouvre rien.
    const c3 = await creerContrat(p, moisDuTest(), { seances: [] });
    await majDates(c3.contratId, '2001-01-01', '2001-06-30');
    expect(await statutDe(c3.contratId)).toBe('termine');
    // Passer en durée indéterminée, c'est aussi prolonger.
    const c4 = await creerContrat(p, moisDuTest(), { seances: [] });
    await pg(cl => cl.query(`UPDATE public.contrats SET duree_indeterminee = true WHERE id = $1`, [c4.contratId]));
    expect(await statutDe(c4.contratId)).toBe('actif');
  });

  it('durée indéterminée : jamais terminé par sa date', async () => {
    const p = await pro();
    const c = await creerContrat(p, moisDuTest(), { seances: [] });
    await pg(cl => cl.query(`UPDATE public.contrats SET duree_indeterminee = true, statut = 'actif', date_debut = '2001-01-01', date_fin = '2001-12-31' WHERE id = $1`, [c.contratId]));
    expect(await statutDe(c.contratId)).toBe('actif');
  });

  it('actualisation quotidienne : service_role seulement, un praticien est refusé', async () => {
    const p = await pro();
    expect((await p.client.rpc('actualiser_statuts_contrats')).error).not.toBeNull();
    const r = await serviceClient.rpc('actualiser_statuts_contrats');
    expect(r.error).toBeNull();
    expect(typeof r.data).toBe('number');
  });
});
