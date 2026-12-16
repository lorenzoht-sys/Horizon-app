// tests/db/regles-doublons-beneficiaire.spec.ts
//
// Une seule règle d'accès sur dix tables rattachées à un bénéficiaire (migration
// 20261219100000_regles_doublons_beneficiaire.sql), contre une VRAIE pile Supabase locale :
//   * chaque table n'a plus que acces_beneficiaire_<table> ou lecture_beneficiaire_<table> ;
//   * le praticien du bénéficiaire lit (et, sur les tables qu'il gère, ajoute, modifie et supprime) ;
//     un autre praticien ne voit ni ne touche rien ;
//   * ce qui est désormais refusé : écrire une activation de test ou d'exercice au nom d'un autre
//     praticien.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

/** Règle gardée, par table. */
const REGLE = {
  audit_logs: 'lecture_beneficiaire_audit_logs',
  documents_patient: 'acces_beneficiaire_documents_patient',
  exercices_libres_activations: 'acces_beneficiaire_exercices_libres_activations',
  exercices_libres_validations: 'lecture_beneficiaire_exercices_libres_validations',
  push_subscriptions: 'lecture_beneficiaire_push_subscriptions',
  rappels_envoyes: 'lecture_beneficiaire_rappels_envoyes',
  retours_seance: 'lecture_beneficiaire_retours_seance',
  tarifs_contrats: 'acces_beneficiaire_tarifs_contrats',
  tests_etalons_activations: 'acces_beneficiaire_tests_etalons_activations',
  tests_etalons_resultats: 'lecture_beneficiaire_tests_etalons_resultats',
} as const;

/** Code Postgres d'une écriture refusée par la RLS : toute autre erreur ne prouverait rien. */
const REFUS_RLS = '42501';

decrire('Une seule règle d\'accès sur dix tables du bénéficiaire', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;
  let pA: string;
  let contratA: string;

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
    pA = randomUUID();
    contratA = randomUUID();
    await pg(async c => {
      await c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                     VALUES ($1, $2, 'BenefDoublons', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [pA, A.id]);
      await c.query(`INSERT INTO public.contrats (id, participant_id, praticien_id, date_debut, date_fin)
                     VALUES ($1, $2, $3, '2099-02-01', '2099-03-01')`, [contratA, pA, A.id]);
    });
  });

  it('chaque table n\'a plus qu\'une règle, celle du bénéficiaire', async () => {
    const tables = Object.keys(REGLE);
    const { rows } = await pg(c => c.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1, 2`,
      [tables]));
    expect(rows.map(r => `${r.tablename}:${r.policyname}`)).toEqual(Object.entries(REGLE).map(([t, p]) => `${t}:${p}`));
  });

  it('tables gérées par le praticien : A lit, ajoute, modifie et supprime ; B ne touche à rien', async () => {
    const lignes: Record<string, Record<string, unknown>> = {
      documents_patient: { participant_id: pA, titre: 'Doublons', contenu: 'Texte' },
      tarifs_contrats: { contrat_id: contratA, tarif_seance: 45, date_debut_validite: '2099-02-01' },
      exercices_libres_activations: { participant_id: pA, praticien_id: A.id, exercice_id: `ex-${randomUUID()}`, nom: 'Doublons' },
      tests_etalons_activations: { participant_id: pA, praticien_id: A.id, test_id: `test-${randomUUID()}` },
    };
    const modif: Record<string, Record<string, unknown>> = {
      documents_patient: { titre: 'Modifié' },
      tarifs_contrats: { tarif_seance: 50 },
      exercices_libres_activations: { actif: false },
      tests_etalons_activations: { actif: false },
    };
    for (const [table, ligne] of Object.entries(lignes)) {
      const ajout = await A.client.from(table).insert(ligne).select('id').single();
      expect(ajout.error, `${table} : ajout par A`).toBeNull();
      const id = ajout.data?.id as string;

      expect((await A.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par A`).toHaveLength(1);
      expect((await B.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par B`).toEqual([]);
      expect((await B.client.from(table).update(modif[table]).eq('id', id).select('id')).data, `${table} : modification par B`).toEqual([]);
      if (table === 'tarifs_contrats') {
        // authenticated n'a pas le privilège DELETE sur tarifs_contrats (baseline : SELECT, INSERT, UPDATE) :
        // la suppression est refusée à tous, avant même les règles d'accès. Nettoyage par pg.
        expect((await B.client.from(table).delete().eq('id', id)).error?.code, `${table} : suppression par B`).toBe(REFUS_RLS);
        expect((await A.client.from(table).update(modif[table]).eq('id', id).select('id')).data, `${table} : modification par A`).toHaveLength(1);
        expect((await A.client.from(table).delete().eq('id', id)).error?.code, `${table} : suppression par A`).toBe(REFUS_RLS);
        await pg(c => c.query('DELETE FROM public.tarifs_contrats WHERE id = $1', [id]));
        continue;
      }
      expect((await B.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par B`).toEqual([]);

      expect((await A.client.from(table).update(modif[table]).eq('id', id).select('id')).data, `${table} : modification par A`).toHaveLength(1);
      expect((await A.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par A`).toHaveLength(1);
    }
  });

  it('tables en lecture seule : A lit les lignes de son bénéficiaire, B non', async () => {
    const ids: Record<string, string> = {};
    await pg(async c => {
      const ajout = async (table: string, sql: string, params: unknown[]) => {
        const { rows } = await c.query<{ id: string }>(sql, params);
        ids[table] = String(rows[0]?.id);
      };
      await ajout('audit_logs', `INSERT INTO public.audit_logs (event_type, participant_id, ip, success) VALUES ('test_doublons', $1, '0.0.0.0', true) RETURNING id`, [pA]);
      await ajout('exercices_libres_validations', `INSERT INTO public.exercices_libres_validations (participant_id, exercice_id, date) VALUES ($1, 'ex-doublons', '2099-02-01') RETURNING id`, [pA]);
      await ajout('push_subscriptions', `INSERT INTO public.push_subscriptions (participant_id, endpoint, p256dh, auth_key) VALUES ($1, $2, 'cle-test', 'auth-test') RETURNING id`, [pA, `https://push.invalid/${randomUUID()}`]);
      await ajout('rappels_envoyes', `INSERT INTO public.rappels_envoyes (participant_id, type) VALUES ($1, 'rappel_seance') RETURNING id`, [pA]);
      await ajout('tests_etalons_resultats', `INSERT INTO public.tests_etalons_resultats (participant_id, test_id, valeur, date_test) VALUES ($1, 'test-doublons', 10, '2099-02-01') RETURNING id`, [pA]);
      await ajout('retours_seance', `INSERT INTO public.retours_seance (participant_id, praticien_id, date, borg_rpe, bien_etre) VALUES ($1, $2, '2099-02-01', 5, 3) RETURNING id`, [pA, A.id]);
    });
    for (const [table, id] of Object.entries(ids)) {
      expect((await A.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par A`).toHaveLength(1);
      expect((await B.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par B`).toEqual([]);
    }
  });

  it('refusé désormais : une activation au nom d\'un autre praticien', async () => {
    const auNomDeB: { table: string; ligne: Record<string, unknown> }[] = [
      { table: 'exercices_libres_activations', ligne: { participant_id: pA, praticien_id: B.id, exercice_id: `ex-${randomUUID()}`, nom: 'Doublons' } },
      { table: 'tests_etalons_activations', ligne: { participant_id: pA, praticien_id: B.id, test_id: `test-${randomUUID()}` } },
    ];
    for (const { table, ligne } of auNomDeB) {
      expect((await A.client.from(table).insert(ligne)).error?.code, `${table} : A écrit au nom de B`).toBe(REFUS_RLS);
      // Même refus par modification : une ligne de A ne peut pas passer au nom de B
      // (revue sécurité du lot : l'INSERT seul ne couvrait pas ce chemin).
      const { data: aA, error: eA } = await A.client.from(table)
        .insert({ ...ligne, praticien_id: A.id }).select('id').single();
      expect(eA, `${table} : A écrit à son nom`).toBeNull();
      const id = (aA as { id: string } | null)?.id;
      expect(id, `${table} : identifiant de la ligne de A`).toBeTruthy();
      expect((await A.client.from(table).update({ praticien_id: B.id }).eq('id', id!)).error?.code,
        `${table} : A passe sa ligne au nom de B`).toBe(REFUS_RLS);
    }
  });
});
