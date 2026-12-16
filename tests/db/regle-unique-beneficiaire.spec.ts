// tests/db/regle-unique-beneficiaire.spec.ts
//
// Une seule règle d'accès par table (migration 20261217100000_regle_unique_beneficiaire.sql), contre une
// VRAIE pile Supabase locale :
//   * bilans, contrats, comptes_rendus_seances, programmes, seances, participants et les séances,
//     exercices et planning des programmes n'ont plus que acces_beneficiaire_<table> ;
//   * le praticien du bénéficiaire lit, ajoute, modifie et supprime ; un autre praticien ne voit ni ne
//     touche rien ;
//   * une ancienne ligne sans praticien_id (écrite sous service_role) reste lisible et modifiable par le
//     praticien du bénéficiaire, et par lui seul ;
//   * ce qui est désormais refusé : écrire une ligne au nom d'un autre praticien, et donner un
//     bénéficiaire à un autre praticien.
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
  'bilans', 'comptes_rendus_seances', 'contrats', 'participants', 'programme_exercices', 'programme_planning',
  'programme_seances', 'programmes', 'seances',
] as const;

type TableBeneficiaire = 'bilans' | 'contrats' | 'comptes_rendus_seances' | 'programmes' | 'seances';

/** Une ligne minimale de chaque table rattachée à un bénéficiaire. */
const LIGNE: Record<TableBeneficiaire, (participantId: string) => Record<string, unknown>> = {
  bilans: participantId => ({ participant_id: participantId, date: '2099-02-01', type: 'initial' }),
  contrats: participantId => ({ participant_id: participantId, date_debut: '2099-02-01', date_fin: '2099-03-01' }),
  comptes_rendus_seances: participantId => ({ participant_id: participantId, date_seance: '2099-02-01', observations: 'Règle unique' }),
  programmes: participantId => ({ participant_id: participantId, date_debut: '2099-02-01', titre: 'Règle unique' }),
  seances: participantId => ({ participant_id: participantId, date: '2099-02-02', heure_debut: '10:00', heure_fin: '11:00', type: 'seance', statut: 'planifiee' }),
};
const TABLES_BENEFICIAIRE = Object.keys(LIGNE) as TableBeneficiaire[];

decrire('Une seule règle d\'accès par table : accès inchangés, écriture au nom d\'autrui refusée', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;

  /** Un bénéficiaire de `p`, écrit directement en base. */
  async function beneficiaire(p: Praticien): Promise<string> {
    const id = randomUUID();
    await pg(c => c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                           VALUES ($1, $2, 'BenefRegleUnique', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [id, p.id]));
    return id;
  }

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
  });

  it('chaque table n\'a plus que acces_beneficiaire_<table>', async () => {
    const { rows } = await pg(c => c.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1, 2`,
      [[...TABLES]]));
    expect(rows.map(r => `${r.tablename}:${r.policyname}`)).toEqual(TABLES.map(t => `${t}:acces_beneficiaire_${t}`));
  });

  it('le praticien du bénéficiaire lit, ajoute, modifie et supprime ; un autre praticien rien', async () => {
    const pA = await beneficiaire(A);
    for (const table of TABLES_BENEFICIAIRE) {
      const ajout = await A.client.from(table).insert(LIGNE[table](pA)).select('id, praticien_id').single();
      expect(ajout.error, `${table} : ajout par A`).toBeNull();
      expect(ajout.data?.praticien_id, `${table} : praticien_id rempli par le déclencheur`).toBe(A.id);
      const id = ajout.data?.id as string;

      expect((await A.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par A`).toHaveLength(1);
      expect((await B.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par B`).toEqual([]);
      expect((await B.client.from(table).update({ updated_at: new Date().toISOString() }).eq('id', id).select('id')).data,
        `${table} : modification par B`).toEqual([]);
      expect((await B.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par B`).toEqual([]);
      expect((await B.client.from(table).insert(LIGNE[table](pA))).error, `${table} : ajout par B chez A`).not.toBeNull();

      expect((await A.client.from(table).update({ updated_at: new Date().toISOString() }).eq('id', id).select('id')).data,
        `${table} : modification par A`).toHaveLength(1);
      expect((await A.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par A`).toHaveLength(1);
    }

    // Le bénéficiaire lui-même.
    const nouveau = await A.client.from('participants')
      .insert({ nom: 'BenefRegleUnique', prenom: 'Bob', rgpd: { consentementObtenu: true } }).select('id, praticien_id').single();
    expect(nouveau.error).toBeNull();
    expect(nouveau.data?.praticien_id).toBe(A.id);
    expect((await B.client.from('participants').select('id').eq('id', nouveau.data?.id as string)).data).toEqual([]);
    expect((await B.client.from('participants').update({ prenom: 'Intrus' }).eq('id', nouveau.data?.id as string).select('id')).data).toEqual([]);
    expect((await B.client.from('participants').delete().eq('id', nouveau.data?.id as string).select('id')).data).toEqual([]);
    expect((await A.client.from('participants').update({ prenom: 'Bobby' }).eq('id', nouveau.data?.id as string).select('id')).data).toHaveLength(1);
  });

  it('une ancienne ligne sans praticien_id reste au praticien du bénéficiaire, et à lui seul', async () => {
    const pA = await beneficiaire(A);
    const contrat = randomUUID();
    await pg(c => c.query(`INSERT INTO public.contrats (id, participant_id, praticien_id, date_debut, date_fin)
                           VALUES ($1, $2, NULL, '2099-02-01', '2099-03-01')`, [contrat, pA]));
    expect((await A.client.from('contrats').select('id').eq('id', contrat)).data).toHaveLength(1);
    expect((await B.client.from('contrats').select('id').eq('id', contrat)).data).toEqual([]);
    // Modifiable sans toucher à praticien_id, qui peut aussi être repris par le praticien du bénéficiaire.
    expect((await A.client.from('contrats').update({ date_fin: '2099-04-01' }).eq('id', contrat).select('id')).data).toHaveLength(1);
    expect((await A.client.from('contrats').update({ praticien_id: A.id }).eq('id', contrat).select('id')).data).toHaveLength(1);
  });

  it('une ligne au nom d\'un autre praticien (écrite sous service_role) ne lui donne aucun accès', async () => {
    const pA = await beneficiaire(A);
    for (const table of TABLES_BENEFICIAIRE) {
      const ecrit = await serviceClient.from(table).insert({ ...LIGNE[table](pA), praticien_id: B.id }).select('id').single();
      expect(ecrit.error, `${table} : écriture sous service_role`).toBeNull();
      const id = ecrit.data?.id as string;
      expect((await B.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par B`).toEqual([]);
      expect((await B.client.from(table).update({ updated_at: new Date().toISOString() }).eq('id', id).select('id')).data,
        `${table} : modification par B`).toEqual([]);
      expect((await B.client.from(table).delete().eq('id', id).select('id')).data, `${table} : suppression par B`).toEqual([]);
      expect((await A.client.from(table).select('id').eq('id', id)).data, `${table} : lecture par A`).toHaveLength(1);
    }
  });

  it('écrire au nom d\'un autre praticien, ou lui donner un bénéficiaire, est refusé', async () => {
    const pA = await beneficiaire(A);
    for (const table of TABLES_BENEFICIAIRE) {
      expect((await A.client.from(table).insert({ ...LIGNE[table](pA), praticien_id: B.id })).error,
        `${table} : ajout au nom de B`).not.toBeNull();
      const ajout = await A.client.from(table).insert(LIGNE[table](pA)).select('id').single();
      expect(ajout.error).toBeNull();
      expect((await A.client.from(table).update({ praticien_id: B.id }).eq('id', ajout.data?.id as string)).error,
        `${table} : ligne passée au nom de B`).not.toBeNull();
    }
    expect((await A.client.from('participants').update({ praticien_id: B.id }).eq('id', pA)).error,
      'bénéficiaire donné à B').not.toBeNull();
    const reste = await pg(c => c.query(`SELECT praticien_id FROM public.participants WHERE id = $1`, [pA]));
    expect(reste.rows).toEqual([{ praticien_id: A.id }]);
  });
});
