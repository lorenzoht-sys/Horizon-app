// tests/db/renouveler-code-acces.spec.ts
//
// Renouvellement du code d'accès (migration 20270102100000), contre une VRAIE pile Supabase locale.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Renouveler le code d’accès', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const options = { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } };
  let A: Praticien;
  let B: Praticien;
  const dossier = randomUUID();
  const lire = () => pg(async c => (await c.query('SELECT code_acces, code_acces_change_le FROM public.participants WHERE id = $1', [dossier])).rows[0]);

  beforeAll(async () => {
    const serviceClient = createClient(API_URL, service, options);
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
    const { error } = await A.client.from('participants').insert({ id: dossier, praticien_id: A.id, nom: 'BenefCode', prenom: 'Fictif', rgpd: { consentementObtenu: true } });
    expect(error).toBeNull();
    await pg(c => c.query(`INSERT INTO public.push_subscriptions (participant_id, endpoint, p256dh, auth_key) VALUES ($1, $2, 'cle', 'auth')`, [dossier, `https://push.invalid/${dossier}`]));
  });

  it('un autre praticien ou un visiteur : refusé, code inchangé', async () => {
    const avant = await lire();
    expect((await B.client.rpc('renouveler_code_acces', { p_participant_id: dossier })).error?.code).toBe('P0002');
    expect((await createClient(API_URL, anon, options).rpc('renouveler_code_acces', { p_participant_id: dossier })).error?.code).toBe('42501');
    expect(await lire()).toEqual(avant);
    expect(avant.code_acces_change_le).toBeNull();
  });

  it('son praticien : nouveau code tiré par la base, daté, appareils oubliés, journalisé', async () => {
    const avant = await lire();
    const { data, error } = await A.client.rpc('renouveler_code_acces', { p_participant_id: dossier });
    expect(error).toBeNull();
    const apres = await lire();
    expect(data).toBe(apres.code_acces);
    expect(apres.code_acces).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    expect(apres.code_acces).not.toBe(avant.code_acces);
    expect(apres.code_acces_change_le).not.toBeNull();
    const traces = await pg(async c => (await c.query(
      `SELECT (SELECT count(*)::int FROM public.push_subscriptions WHERE participant_id = $1) AS appareils,
              (SELECT count(*)::int FROM public.audit_logs WHERE participant_id = $1 AND event_type = 'praticien_code_acces_renouvele') AS journal`, [dossier])).rows[0]);
    expect(traces).toEqual({ appareils: 0, journal: 1 });
  });

  it('écrire directement le code ou sa date ne change rien', async () => {
    const avant = await lire();
    const { error } = await A.client.from('participants').update({ code_acces: 'ABCDEFGH', code_acces_change_le: null }).eq('id', dossier);
    expect(error).toBeNull();
    expect(await lire()).toEqual(avant);
  });
});
