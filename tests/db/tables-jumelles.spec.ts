// tests/db/tables-jumelles.spec.ts
//
// Tables réunies par 20261224100000 et 20261225100000, contre une VRAIE base locale : ce que la réunion ne
// doit pas avoir changé. Deux publics partagent maintenant une table d'abonnements et un journal ; un
// praticien ne doit y voir que ce qui le concerne, et ne rien pouvoir écrire au nom de ses bénéficiaires.
// Le cloisonnement des activités est dans regles-doublons-beneficiaire.spec.ts.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

const REFUS_RLS = '42501';
const CONTRAINTE = '23514';
const DOUBLON = '23505';

decrire('Tables jumelles réunies', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;
  const pA = randomUUID();
  const structureA = randomUUID();
  const appareil = () => ({ endpoint: `https://push.invalid/${randomUUID()}`, p256dh: 'cle', auth_key: 'auth' });

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
    await pg(async c => {
      await c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                     VALUES ($1, $2, 'BenefJumelles', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [pA, A.id]);
      await c.query(`INSERT INTO public.structures (id, praticien_id, nom, contact_email) VALUES ($1, $2, 'Structure fictive', 'test@example.invalid')`, [structureA, A.id]);
    });
  });

  it('les anciennes tables ont disparu', async () => {
    const { rows } = await pg(c => c.query<{ t: string }>(
      `SELECT t FROM unnest(ARRAY['tests_etalons_activations', 'tests_etalons_resultats', 'exercices_libres_activations',
        'exercices_libres_validations', 'praticien_push_subscriptions', 'structure_access_logs']) t WHERE to_regclass('public.' || t) IS NOT NULL`));
    expect(rows).toEqual([]);
  });

  it('notifications : le praticien gère SES appareils, un autre ne les voit pas', async () => {
    const a = appareil();
    const cree = await A.client.from('push_subscriptions').upsert({ ...a, praticien_id: A.id }, { onConflict: 'praticien_id,endpoint' }).select('id').single();
    expect(cree.error).toBeNull();
    const id = cree.data!.id as string;
    expect((await B.client.from('push_subscriptions').select('id').eq('id', id)).data).toEqual([]);
    expect((await B.client.from('push_subscriptions').delete().eq('id', id).select('id')).data).toEqual([]);
    expect((await B.client.from('push_subscriptions').insert({ ...appareil(), praticien_id: A.id })).error?.code).toBe(REFUS_RLS);
    expect((await A.client.from('push_subscriptions').delete().eq('id', id).select('id')).data).toHaveLength(1);
  });

  it('notifications : l\'appareil d\'un bénéficiaire reste en lecture seule pour son praticien', async () => {
    const cree = await serviceClient.from('push_subscriptions').insert({ ...appareil(), participant_id: pA }).select('id').single();
    expect(cree.error).toBeNull();
    const id = cree.data!.id as string;
    expect((await A.client.from('push_subscriptions').select('id').eq('id', id)).data).toHaveLength(1);
    expect((await B.client.from('push_subscriptions').select('id').eq('id', id)).data).toEqual([]);
    expect((await A.client.from('push_subscriptions').update({ praticien_id: A.id, participant_id: null }).eq('id', id).select('id')).data ?? []).toEqual([]);
    expect((await A.client.from('push_subscriptions').delete().eq('id', id).select('id')).data).toEqual([]);
    expect((await A.client.from('push_subscriptions').insert({ ...appareil(), participant_id: pA })).error?.code).toBe(REFUS_RLS);
  });

  it('notifications : un appareil a un propriétaire et un seul', async () => {
    expect((await serviceClient.from('push_subscriptions').insert(appareil())).error?.code).toBe(CONTRAINTE);
    expect((await serviceClient.from('push_subscriptions').insert({ ...appareil(), participant_id: pA, praticien_id: A.id })).error?.code).toBe(CONTRAINTE);
  });

  it('journal : les accès d\'une structure ne sont lus que par son praticien, et personne ne les écrit ni ne les change', async () => {
    const cree = await serviceClient.from('audit_logs').insert({ event_type: 'structure_acces', structure_id: structureA, ip: '203.0.113.9', success: true }).select('id').single();
    expect(cree.error).toBeNull();
    const id = cree.data!.id as number;
    expect((await A.client.from('audit_logs').select('id').eq('id', id)).data).toHaveLength(1);
    expect((await B.client.from('audit_logs').select('id').eq('id', id)).data).toEqual([]);
    expect((await A.client.from('audit_logs').insert({ event_type: 'structure_acces', structure_id: structureA, ip: '0.0.0.0', success: true })).error?.code).toBe(REFUS_RLS);
    expect((await serviceClient.from('audit_logs').update({ ip: '0.0.0.0' }).eq('id', id)).error).not.toBeNull();
    expect((await serviceClient.from('audit_logs').delete().eq('id', id)).error).not.toBeNull();

    // Supprimer la structure garde la trace, sans le lien (comme pour un bénéficiaire).
    await pg(c => c.query('DELETE FROM public.structures WHERE id = $1', [structureA]));
    const apres = await serviceClient.from('audit_logs').select('structure_id, ip').eq('id', id).single();
    expect(apres.data).toEqual({ structure_id: null, ip: '203.0.113.9' });
  });

  it('activités : un exercice par jour, un test autant de fois que voulu', async () => {
    const exercice = { participant_id: pA, type: 'exercice', reference: 'marche', date: '2099-03-01', fait: true };
    const test = { participant_id: pA, type: 'test', reference: 'lever-chaise', date: '2099-03-01', valeur: 12 };
    expect((await serviceClient.from('activites_autonomes_resultats').insert(exercice)).error).toBeNull();
    expect((await serviceClient.from('activites_autonomes_resultats').insert(exercice)).error?.code).toBe(DOUBLON);
    expect((await serviceClient.from('activites_autonomes_resultats').insert([test, test])).error).toBeNull();
    expect((await serviceClient.from('activites_autonomes_resultats').insert({ ...test, valeur: -1 })).error?.code).toBe(CONTRAINTE);
  });
});
