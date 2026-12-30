// tests/db/regles-par-liste.spec.ts
//
// Règles de lecture par liste (migration 20261231100000), contre une VRAIE pile Supabase locale : pour chaque table,
// ce que voit un praticien est EXACTEMENT ce que donnait l'ancienne règle, acces_participant(participant_id).
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

const TABLES = [
  'activites_autonomes', 'activites_autonomes_resultats', 'bilans', 'comptes_rendus_seances', 'contrats', 'documents_patient',
  'participations_cours_collectifs', 'programmes', 'push_subscriptions', 'rappels_envoyes', 'retours_seance', 'seances', 'seances_patient',
];

decrire('Règles de lecture par liste de bénéficiaires', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const anonClient = createClient(API_URL, anon, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;
  const pA = randomUUID();
  const pB = randomUUID();

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
    await pg(async c => {
      for (const [id, prat] of [[pA, A.id], [pB, B.id]]) {
        await c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                       VALUES ($1, $2, 'BenefListe', 'Fictif', '{"consentementObtenu": true}'::jsonb)`, [id, prat]);
        await c.query(`INSERT INTO public.seances (participant_id, praticien_id, date, heure_debut, heure_fin, duree_minutes, type, statut)
                       VALUES ($1, $2, '2099-02-01', '10:00', '11:00', 60, 'seance', 'planifiee')`, [id, prat]);
        await c.query(`INSERT INTO public.bilans (participant_id, praticien_id, date, type) VALUES ($1, $2, '2099-02-01', 'initial')`, [id, prat]);
        await c.query(`INSERT INTO public.contrats (participant_id, praticien_id, date_debut, date_fin) VALUES ($1, $2, '2099-02-01', '2099-03-01')`, [id, prat]);
        await c.query(`INSERT INTO public.documents_patient (participant_id, titre, contenu) VALUES ($1, 'Liste', 'Texte')`, [id]);
        await c.query(`INSERT INTO public.retours_seance (participant_id, praticien_id, date, borg_rpe, bien_etre) VALUES ($1, $2, '2099-02-01', 5, 3)`, [id, prat]);
        await c.query(`INSERT INTO public.comptes_rendus_seances (participant_id, praticien_id, date_seance) VALUES ($1, $2, '2099-02-01')`, [id, prat]);
        await c.query(`INSERT INTO public.programmes (participant_id, praticien_id, titre, date_debut) VALUES ($1, $2, 'Liste', '2099-02-01')`, [id, prat]);
        await c.query(`INSERT INTO public.activites_autonomes (participant_id, praticien_id, type, reference) VALUES ($1, $2, 'test', 'liste')`, [id, prat]);
        await c.query(`INSERT INTO public.activites_autonomes_resultats (participant_id, type, reference, date, fait) VALUES ($1, 'exercice', 'liste', '2099-02-01', true)`, [id]);
        await c.query(`INSERT INTO public.push_subscriptions (participant_id, endpoint, p256dh, auth_key) VALUES ($1, $2, 'cle-test', 'auth-test')`, [id, `https://push.invalid/${randomUUID()}`]);
        await c.query(`INSERT INTO public.rappels_envoyes (participant_id, type) VALUES ($1, 'rappel_seance')`, [id]);
        await c.query(`INSERT INTO public.seances_patient (participant_id, date_seance) VALUES ($1, '2099-02-01')`, [id]);
        await c.query(`WITH cours AS (INSERT INTO public.cours_collectifs (praticien_id, titre, date, heure_debut, duree_minutes, mode_facturation)
                         VALUES ($2, 'Liste', '2099-02-01', '10:00', 60, 'individuel') RETURNING id)
                       INSERT INTO public.participations_cours_collectifs (cours_id, participant_id) SELECT id, $1 FROM cours`, [id, prat]);
      }
      // Sans bénéficiaire : invisible pour tout praticien, avant comme après.
      await c.query(`INSERT INTO public.seances_patient (participant_id, date_seance) VALUES (NULL, '2099-02-01')`);
    });
  });

  it('mes_participants() : les siens pour chacun, refusée à un visiteur', async () => {
    expect((await A.client.rpc('mes_participants')).data).toEqual([pA]);
    expect((await B.client.rpc('mes_participants')).data).toEqual([pB]);
    expect((await anonClient.rpc('mes_participants')).error).not.toBeNull();
  });

  it('chaque table : les mêmes lignes qu\'avec acces_participant(), pour deux praticiens', async () => {
    for (const praticien of [A, B]) {
      for (const table of TABLES) {
        // Lignes visibles sous la règle, et lignes que l'ancienne condition aurait montrées (lues sans RLS).
        const { vues, attendues } = await pg(async c => {
          await c.query('BEGIN');
          try {
            await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: praticien.id, role: 'authenticated' })]);
            // participations_cours_collectifs a une seconde règle : les cours du praticien.
            const autre = table === 'participations_cours_collectifs' ? ' OR public.est_cours_du_praticien(cours_id)' : '';
            const att = await c.query<{ id: string }>(`SELECT id FROM public.${table} WHERE public.acces_participant(participant_id)${autre}${table === 'push_subscriptions' ? ' OR praticien_id = auth.uid()' : ''} ORDER BY id`);
            await c.query('SET LOCAL ROLE authenticated');
            const vus = await c.query<{ id: string }>(`SELECT id FROM public.${table} ORDER BY id`);
            return { vues: vus.rows.map(r => r.id), attendues: att.rows.map(r => r.id) };
          } finally {
            await c.query('ROLLBACK');
          }
        });
        expect(vues, table).toEqual(attendues);
        expect(vues, `${table} : une ligne chacun, donc rien de l'autre`).toHaveLength(1);
      }
    }
  });

  it('B ne modifie ni ne supprime la séance du bénéficiaire de A', async () => {
    expect((await B.client.from('seances').update({ notes: 'Intrusion' }).eq('participant_id', pA).select('id')).data).toEqual([]);
    expect((await B.client.from('seances').delete().eq('participant_id', pA).select('id')).data).toEqual([]);
    expect((await A.client.from('seances').update({ notes: 'Mémo' }).eq('participant_id', pA).select('id')).data).toHaveLength(1);
  });
});
