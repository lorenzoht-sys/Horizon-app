// tests/db/programme-regles-doublons.spec.ts
//
// Retrait des règles praticien_gere_programme_* (migration 20261216110000_programme_regles_doublons.sql)
// contre une VRAIE pile Supabase locale. Les règles retirées doublaient acces_beneficiaire_* : les accès
// doivent être exactement ceux d'avant.
//   * chaque table garde une seule règle, acces_beneficiaire_* (praticien_crud_* retirée à son tour par
//     20261217100000_regle_unique_beneficiaire.sql) ;
//   * le praticien du bénéficiaire lit, ajoute, modifie et supprime séances, exercices et planning ;
//   * un autre praticien ne voit ni ne touche rien ;
//   * un programme au nom d'un autre praticien que celui du bénéficiaire (ligne que la migration du
//     2026-12-17 refuse de trouver en base, écrite ici sous service_role) n'est accessible qu'au praticien
//     du bénéficiaire.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

const TABLES = ['programme_seances', 'programme_exercices', 'programme_planning'] as const;

interface Programme { participantId: string; programmeId: string; seanceId: string; exerciceId: string; planningId: string }

decrire('Programmes des bénéficiaires : règles en double retirées, accès inchangés', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;

  /** Bénéficiaire de `beneficiaireDe`, programme possédé par `proprietaire`, une séance, un exercice, un jour. */
  async function programme(beneficiaireDe: Praticien, proprietaire: Praticien): Promise<Programme> {
    const p = { participantId: randomUUID(), programmeId: randomUUID(), seanceId: randomUUID(), exerciceId: randomUUID(), planningId: randomUUID() };
    await pg(async c => {
      await c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                     VALUES ($1, $2, 'BenefRegles', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [p.participantId, beneficiaireDe.id]);
      await c.query(`INSERT INTO public.programmes (id, praticien_id, participant_id, date_debut, titre)
                     VALUES ($1, $2, $3, '2099-01-01', 'Règles')`, [p.programmeId, proprietaire.id, p.participantId]);
      await c.query(`INSERT INTO public.programme_seances (id, programme_id, nom) VALUES ($1, $2, 'Séance A')`, [p.seanceId, p.programmeId]);
      await c.query(`INSERT INTO public.programme_exercices (id, seance_id, nom) VALUES ($1, $2, 'Exercice')`, [p.exerciceId, p.seanceId]);
      await c.query(`INSERT INTO public.programme_planning (id, programme_id, seance_id, jour) VALUES ($1, $2, $3, 'lundi')`, [p.planningId, p.programmeId, p.seanceId]);
    });
    return p;
  }

  const voit = async (q: Praticien, p: Programme) => ({
    seances: (await q.client.from('programme_seances').select('id').eq('id', p.seanceId)).data?.length ?? -1,
    exercices: (await q.client.from('programme_exercices').select('id').eq('id', p.exerciceId)).data?.length ?? -1,
    planning: (await q.client.from('programme_planning').select('id').eq('id', p.planningId)).data?.length ?? -1,
  });

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
  });

  it('chaque table garde exactement acces_beneficiaire_*', async () => {
    const { rows } = await pg(c => c.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1, 2`,
      [[...TABLES]]));
    expect(rows.map(r => `${r.tablename}:${r.policyname}`)).toEqual([
      'programme_exercices:acces_beneficiaire_programme_exercices',
      'programme_planning:acces_beneficiaire_programme_planning',
      'programme_seances:acces_beneficiaire_programme_seances',
    ]);
  });

  it('le praticien du bénéficiaire lit et écrit, un autre praticien ne voit ni ne touche rien', async () => {
    const p = await programme(A, A);
    expect(await voit(A, p)).toEqual({ seances: 1, exercices: 1, planning: 1 });
    expect(await voit(B, p)).toEqual({ seances: 0, exercices: 0, planning: 0 });

    // A ajoute, modifie, supprime.
    const nouvelle = randomUUID();
    expect((await A.client.from('programme_seances').insert({ id: nouvelle, programme_id: p.programmeId, nom: 'Séance B' })).error).toBeNull();
    expect((await A.client.from('programme_exercices').insert({ seance_id: nouvelle, nom: 'Pont' })).error).toBeNull();
    expect((await A.client.from('programme_planning').insert({ programme_id: p.programmeId, seance_id: nouvelle, jour: 'jeudi' })).error).toBeNull();
    const maj = await A.client.from('programme_exercices').update({ nom: 'Squat' }).eq('id', p.exerciceId).select('id');
    expect(maj.data?.length).toBe(1);
    const sup = await A.client.from('programme_planning').delete().eq('id', p.planningId).select('id');
    expect(sup.data?.length).toBe(1);

    // B n'ajoute rien dans le programme de A, et ses modifications ne touchent aucune ligne.
    expect((await B.client.from('programme_seances').insert({ programme_id: p.programmeId, nom: 'Intrus' })).error).not.toBeNull();
    expect((await B.client.from('programme_exercices').insert({ seance_id: p.seanceId, nom: 'Intrus' })).error).not.toBeNull();
    expect((await B.client.from('programme_planning').insert({ programme_id: p.programmeId, seance_id: p.seanceId, jour: 'mardi' })).error).not.toBeNull();
    expect((await B.client.from('programme_seances').update({ nom: 'Intrus' }).eq('id', p.seanceId).select('id')).data).toEqual([]);
    expect((await B.client.from('programme_exercices').delete().eq('id', p.exerciceId).select('id')).data).toEqual([]);
    const reste = await pg(c => c.query(`SELECT nom FROM public.programme_seances WHERE id = $1`, [p.seanceId]));
    expect(reste.rows).toEqual([{ nom: 'Séance A' }]);
  });

  it('programme au nom d\'un autre praticien que celui du bénéficiaire : seul le praticien du bénéficiaire y accède', async () => {
    const p = await programme(A, B);
    expect(await voit(A, p)).toEqual({ seances: 1, exercices: 1, planning: 1 });
    expect(await voit(B, p)).toEqual({ seances: 0, exercices: 0, planning: 0 });

    const seance = randomUUID();
    expect((await A.client.from('programme_seances').insert({ id: seance, programme_id: p.programmeId, nom: 'Ajout' })).error).toBeNull();
    expect((await A.client.from('programme_exercices').insert({ seance_id: seance, nom: 'Ajout' })).error).toBeNull();
    expect((await A.client.from('programme_planning').insert({ programme_id: p.programmeId, seance_id: seance, jour: 'mardi' })).error).toBeNull();
    expect((await A.client.from('programme_exercices').update({ nom: 'Modifié' }).eq('seance_id', seance).select('id')).data?.length).toBe(1);
    expect((await A.client.from('programme_seances').delete().eq('id', seance).select('id')).data?.length).toBe(1);

    expect((await B.client.from('programme_seances').insert({ programme_id: p.programmeId, nom: 'Intrus' })).error).not.toBeNull();
    expect((await B.client.from('programme_exercices').update({ nom: 'Intrus' }).eq('id', p.exerciceId).select('id')).data).toEqual([]);
  });
});
