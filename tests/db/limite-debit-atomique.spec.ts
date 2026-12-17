// tests/db/limite-debit-atomique.spec.ts
//
// consommer_limite_debit (migration 20261220110000_limites_debit_atomique.sql, audit du 2026-12-09,
// F204) contre une VRAIE pile Supabase locale :
//   * des appels SIMULTANÉS sur la même clé ne dépassent jamais le plafond (avant : compter puis
//     enregistrer en deux requêtes, toutes lisaient le même compte et passaient) ;
//   * un refus n'est pas compté ; deux clés différentes ont chacune leur budget ;
//   * seul service_role peut l'appeler.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { clesLocales, clientLocal, creerPraticien, pg, pileDisponible } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('consommer_limite_debit : plafond tenu face aux requêtes simultanées', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = clientLocal(service);
  const ips = [`test-${randomUUID()}`, `test-${randomUUID()}`];

  const connexion = (ip: string) => serviceClient.rpc('consommer_limite_debit', {
    p_portee: 'connexion_patient', p_ip: ip, p_participant_id: null, p_type: null, p_max: 5, p_fenetre_minutes: 15,
  });
  const compte = async (ip: string) =>
    (await pg(c => c.query(`SELECT count(*)::int AS n FROM public.limites_debit WHERE portee = 'connexion_patient' AND ip = $1`, [ip]))).rows[0].n as number;

  afterAll(async () => {
    // Nettoyage par identifiant précis (les deux IP de test), jamais hérité d'une lecture.
    await pg(c => c.query(`DELETE FROM public.limites_debit WHERE portee = 'connexion_patient' AND ip = ANY($1::text[])`, [ips]));
  });

  it('20 tentatives simultanées sur une IP : exactement 5 passent, 5 sont comptées', async () => {
    const reponses = await Promise.all(Array.from({ length: 20 }, () => connexion(ips[0])));
    expect(reponses.map(r => r.error)).toEqual(Array(20).fill(null));
    expect(reponses.filter(r => r.data === true)).toHaveLength(5);
    expect(reponses.filter(r => r.data === false)).toHaveLength(15);
    expect(await compte(ips[0])).toBe(5);
  });

  it('une autre IP garde son propre budget', async () => {
    const r = await connexion(ips[1]);
    expect(r.error).toBeNull();
    expect(r.data).toBe(true);
    expect(await compte(ips[1])).toBe(1);
  });

  it('activité : 12 actions simultanées d\'un bénéficiaire pour un type, plafond 10', async () => {
    const pro = await creerPraticien(serviceClient, anon, true);
    const participantId = randomUUID();
    await pg(c => c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                           VALUES ($1, $2, 'BenefLimite', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [participantId, pro.id]));
    const action = (type: string) => serviceClient.rpc('consommer_limite_debit', {
      p_portee: 'activite_patient', p_ip: null, p_participant_id: participantId, p_type: type, p_max: 10, p_fenetre_minutes: 10,
    });
    const reponses = await Promise.all(Array.from({ length: 12 }, () => action('absence')));
    expect(reponses.filter(r => r.data === true)).toHaveLength(10);
    expect((await action('retour-seance')).data).toBe(true);
    // Nettoyage par identifiant précis : les seules lignes de ce bénéficiaire de test.
    await pg(c => c.query(`DELETE FROM public.limites_debit WHERE portee = 'activite_patient' AND participant_id = $1`, [participantId]));
  });

  it('un rôle client ne peut pas l\'appeler', async () => {
    const anonClient = clientLocal(anon);
    const r = await anonClient.rpc('consommer_limite_debit', {
      p_portee: 'connexion_patient', p_ip: ips[1], p_participant_id: null, p_type: null, p_max: 5, p_fenetre_minutes: 15,
    });
    expect(r.error).not.toBeNull();
    expect(await compte(ips[1])).toBe(1);
  });

  it('une portée non prise en charge est refusée', async () => {
    const r = await serviceClient.rpc('consommer_limite_debit', {
      p_portee: 'assistant', p_ip: null, p_participant_id: null, p_type: null, p_max: 5, p_fenetre_minutes: 15,
    });
    expect(r.error?.message).toMatch(/non prise en charge/);
  });
});
