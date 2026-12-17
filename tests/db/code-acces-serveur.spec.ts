// tests/db/code-acces-serveur.spec.ts
//
// Le code d'accès patient est tiré par la base, jamais choisi par le praticien (migration
// 20261220120000_code_acces_tire_serveur.sql, audit du 2026-12-09, F201), contre une VRAIE pile
// Supabase locale :
//   * à la création, le code proposé par le praticien est remplacé par un code au bon format ;
//   * proposer le code d'un bénéficiaire d'un AUTRE praticien ne renvoie plus de refus 23505 : le
//     test d'existence est fermé ;
//   * en modification (et en upsert de restauration), le code ne change pas, sans erreur ;
//   * une session serveur (postgres) écrit toujours le code de son choix.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clesLocales, clientLocal, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

const FORMAT = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const RGPD = { consentementObtenu: true };

decrire('Code d\'accès patient tiré par la base', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  let A: Praticien;
  let B: Praticien;
  const crees: string[] = [];
  // Code fixé par une session serveur pour le bénéficiaire de B : la cible du test d'existence.
  const codeDeB = `ZZ${randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`;

  beforeAll(async () => {
    A = await creerPraticien(clientLocal(service), anon, true);
    B = await creerPraticien(clientLocal(service), anon, true);
    const idB = randomUUID();
    await pg(c => c.query(
      `INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd, code_acces)
       VALUES ($1, $2, 'BenefCode', 'Bea', '{"consentementObtenu": true}'::jsonb, $3)`, [idB, B.id, codeDeB]));
    crees.push(idB);
  });

  afterAll(async () => {
    for (const id of crees) {
      await pg(c => c.query('DELETE FROM public.participants WHERE id = $1', [id]));
    }
  });

  it('une session serveur garde le code qu\'elle écrit', async () => {
    const { rows } = await pg(c => c.query<{ code_acces: string }>(
      'SELECT code_acces FROM public.participants WHERE id = $1', [crees[0]]));
    expect(rows[0]?.code_acces).toBe(codeDeB);
  });

  it('à la création, le code proposé par le praticien est remplacé par un code tiré par la base', async () => {
    const id = randomUUID();
    const { data, error } = await A.client.from('participants')
      .insert({ id, nom: 'BenefCode', prenom: 'Alain', rgpd: RGPD, code_acces: 'CHOISI12' })
      .select('code_acces').single();
    expect(error).toBeNull();
    crees.push(id);
    expect(data?.code_acces).not.toBe('CHOISI12');
    expect(data?.code_acces).toMatch(FORMAT);
  });

  it('proposer le code d\'un bénéficiaire d\'un autre praticien ne révèle rien', async () => {
    const id = randomUUID();
    const { data, error } = await A.client.from('participants')
      .insert({ id, nom: 'BenefCode', prenom: 'Anne', rgpd: RGPD, code_acces: codeDeB })
      .select('code_acces').single();
    expect(error).toBeNull();
    crees.push(id);
    expect(data?.code_acces).not.toBe(codeDeB);
    expect(data?.code_acces).toMatch(FORMAT);
  });

  it('en modification, le code ne change pas et rien n\'est refusé', async () => {
    const id = randomUUID();
    const ajout = await A.client.from('participants')
      .insert({ id, nom: 'BenefCode', prenom: 'Aude', rgpd: RGPD }).select('code_acces').single();
    expect(ajout.error).toBeNull();
    crees.push(id);
    const avant = ajout.data?.code_acces;
    expect(avant).toMatch(FORMAT);

    const modif = await A.client.from('participants').update({ code_acces: codeDeB }).eq('id', id).select('code_acces').single();
    expect(modif.error).toBeNull();
    expect(modif.data?.code_acces).toBe(avant);

    const efface = await A.client.from('participants').update({ code_acces: null }).eq('id', id).select('code_acces').single();
    expect(efface.error).toBeNull();
    expect(efface.data?.code_acces).toBe(avant);

    // Restauration d'une sauvegarde : upsert de la fiche entière (src/lib/acces/sauvegarde.ts).
    const restaure = await A.client.from('participants')
      .upsert({ id, nom: 'BenefCode', prenom: 'Aude', rgpd: RGPD, code_acces: 'AUTRE234' }).select('code_acces').single();
    expect(restaure.error).toBeNull();
    expect(restaure.data?.code_acces).toBe(avant);
  });

  it('les codes tirés sont distincts', async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const id = randomUUID();
      const { data, error } = await A.client.from('participants')
        .insert({ id, nom: 'BenefCode', prenom: `N${i}`, rgpd: RGPD }).select('code_acces').single();
      expect(error).toBeNull();
      crees.push(id);
      codes.add(String(data?.code_acces));
    }
    expect(codes.size).toBe(5);
  });
});
