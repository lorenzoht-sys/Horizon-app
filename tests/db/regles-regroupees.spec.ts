// tests/db/regles-regroupees.spec.ts
//
// Une règle par table au lieu d'une par commande (migration 20261218100000_regles_regroupees.sql), contre
// une VRAIE pile Supabase locale :
//   * evenements_agenda, indisponibilites, praticiens et zones_geographiques n'ont plus que
//     proprietaire_<table> ; push_subscriptions a en plus la lecture des appareils de SES bénéficiaires
//     (20261224100000, voir tables-jumelles.spec.ts) ; tm6_variantes a proprietaire_tm6_variantes et sa lecture
//     ouverte praticien_select_tm6_variantes ;
//   * le propriétaire lit, ajoute, modifie et supprime ses lignes ; un autre praticien ne voit ni ne
//     touche rien, n'écrit rien au nom du propriétaire, et le propriétaire ne donne pas sa ligne à un
//     autre ;
//   * tm6_variantes : tout praticien lit le catalogue, seul le propriétaire d'une variante la modifie ou
//     la supprime ;
//   * praticiens : chacun ne lit et ne modifie que sa propre fiche ;
//   * sans connexion (clé anon), rien n'est lisible.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

type TablePraticien = 'evenements_agenda' | 'indisponibilites' | 'push_subscriptions' | 'zones_geographiques' | 'tm6_variantes';

/** Une ligne minimale de chaque table, au nom du praticien donné. */
const LIGNE: Record<TablePraticien, (praticienId: string) => Record<string, unknown>> = {
  evenements_agenda: praticienId => ({
    praticien_id: praticienId, type: 'autre', titre: 'Règles regroupées', date: '2099-02-01', heure_debut: '10:00', heure_fin: '11:00',
  }),
  indisponibilites: praticienId => ({ praticien_id: praticienId, jour: 'lundi', heure_debut: '10:00', heure_fin: '11:00', label: 'Règles regroupées' }),
  push_subscriptions: praticienId => ({
    praticien_id: praticienId, endpoint: `https://push.invalid/${randomUUID()}`, p256dh: 'cle-test', auth_key: 'auth-test',
  }),
  zones_geographiques: praticienId => ({ praticien_id: praticienId, nom: 'Règles regroupées' }),
  tm6_variantes: praticienId => ({ praticien_id: praticienId, nom: 'Règles regroupées (test)' }),
};
/** Une colonne modifiable sans contrainte, par table. */
const MODIF: Record<TablePraticien, Record<string, unknown>> = {
  evenements_agenda: { titre: 'Modifié' },
  indisponibilites: { label: 'Modifié' },
  push_subscriptions: { user_agent: 'Modifié' },
  zones_geographiques: { nom: 'Modifié' },
  tm6_variantes: { nom: 'Modifié (test)' },
};
const TABLES = Object.keys(LIGNE) as TablePraticien[];

/** Code Postgres d'une écriture refusée par la RLS : toute autre erreur (contrainte, clé étrangère,
 *  privilège) ne prouverait rien sur les règles. */
const REFUS_RLS = '42501';

decrire('Une règle par table : accès du propriétaire inchangés, rien pour les autres', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const anonClient = createClient(API_URL, anon, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
  });

  it('chaque table n\'a plus que proprietaire_<table> (et la lecture ouverte de tm6_variantes)', async () => {
    const tables = [...TABLES, 'praticiens'];
    const { rows } = await pg(c => c.query<{ tablename: string; policyname: string; cmd: string; roles: string; qual: string; with_check: string }>(
      `SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
         FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1, 2`,
      [tables]));
    const attendu = tables.sort().flatMap(t => {
      const proprietaire = {
        tablename: t, policyname: `proprietaire_${t}`, cmd: 'ALL', roles: '{authenticated}',
        qual: t === 'praticiens' ? '(id = auth.uid())' : '(praticien_id = auth.uid())',
        with_check: t === 'praticiens' ? '(id = auth.uid())' : '(praticien_id = auth.uid())',
      };
      if (t === 'push_subscriptions') {
        return [{ tablename: t, policyname: 'lecture_beneficiaire_push_subscriptions', cmd: 'SELECT', roles: '{authenticated}', qual: '(participant_id IN ( SELECT mes_participants() AS mes_participants))', with_check: null }, proprietaire];
      }
      return t === 'tm6_variantes'
        ? [{ tablename: t, policyname: 'praticien_select_tm6_variantes', cmd: 'SELECT', roles: '{authenticated}', qual: 'true', with_check: null }, proprietaire]
        : [proprietaire];
    });
    expect(rows).toEqual(attendu);
  });

  it('le propriétaire lit, ajoute, modifie et supprime ; un autre praticien ne touche à rien', async () => {
    for (const table of TABLES) {
      const ajout = await A.client.from(table).insert(LIGNE[table](A.id)).select('id').single();
      expect(ajout.error, `${table} : ajout par A`).toBeNull();
      const id = ajout.data?.id as string;

      expect((await A.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par A`).toHaveLength(1);
      // tm6_variantes : catalogue partagé, la lecture reste ouverte à tout praticien connecté.
      expect((await B.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par B`)
        .toHaveLength(table === 'tm6_variantes' ? 1 : 0);
      expect((await B.client.from(table).update(MODIF[table]).eq('id', id).select('id')).data, `${table} : modification par B`).toEqual([]);
      expect((await B.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par B`).toEqual([]);
      expect((await B.client.from(table).insert(LIGNE[table](A.id))).error?.code, `${table} : ajout par B au nom de A`).toBe(REFUS_RLS);
      expect((await A.client.from(table).update({ praticien_id: B.id }).eq('id', id)).error?.code,
        `${table} : A donne sa ligne à B`).toBe(REFUS_RLS);

      expect((await A.client.from(table).update(MODIF[table]).eq('id', id).select('id')).data, `${table} : modification par A`).toHaveLength(1);
      expect((await A.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par A`).toHaveLength(1);
      expect((await pg(c => c.query(`SELECT 1 FROM public.${table} WHERE id = $1`, [id]))).rows, `${table} : ligne supprimée`).toEqual([]);
    }
  });

  it('praticiens : chacun ne lit et ne modifie que sa propre fiche', async () => {
    expect((await A.client.from('praticiens').select('id').in('id', [A.id, B.id])).data).toEqual([{ id: A.id }]);
    expect((await A.client.from('praticiens').update({ adresse_ville: 'Villemodifiee' }).eq('id', A.id).select('id')).data).toHaveLength(1);
    expect((await A.client.from('praticiens').update({ adresse_ville: 'Villemodifiee' }).eq('id', B.id).select('id')).data).toEqual([]);
    expect((await A.client.from('praticiens').delete().eq('id', B.id).select('id')).data).toEqual([]);
    // Un compte existant sans fiche : seule la RLS peut refuser (pas la clé étrangère vers auth.users).
    const email = `${randomUUID()}@fact.test`;
    const { data: compte, error: errCompte } = await serviceClient.auth.admin.createUser({ email, password: randomUUID(), email_confirm: true });
    expect(errCompte).toBeNull();
    expect((await A.client.from('praticiens').insert({ id: compte.user?.id, nom: 'Autre', prenom: 'Fiche', email })).error?.code,
      'fiche au nom d\'un autre compte').toBe(REFUS_RLS);
    const { rows } = await pg(c => c.query<{ adresse_ville: string }>(`SELECT adresse_ville FROM public.praticiens WHERE id = $1`, [B.id]));
    expect(rows[0]?.adresse_ville, 'fiche de B intacte').toBe('Villetest');
  });

  it('sans connexion, rien n\'est lisible', async () => {
    // Une ligne par table, sinon une table vide rendrait le test vert sans rien prouver.
    // anon n'a aucun privilège sur ces tables (REVOKE de la baseline) : la lecture est refusée avant même
    // la RLS, qui ne laisserait de toute façon rien passer (auth.uid() vide, règles TO authenticated).
    const ids: Partial<Record<TablePraticien, string>> = {};
    for (const table of TABLES) {
      const { data, error } = await A.client.from(table).insert(LIGNE[table](A.id)).select('id').single();
      expect(error, `${table} : ajout par A`).toBeNull();
      ids[table] = data?.id as string;
    }
    try {
      for (const table of [...TABLES, 'praticiens']) {
        const { data } = await anonClient.from(table).select('id').limit(1);
        expect(data ?? [], `${table} : lecture sans connexion`).toEqual([]);
      }
    } finally {
      for (const table of TABLES) await A.client.from(table).delete().eq('id', ids[table] as string);
    }
  });
});
