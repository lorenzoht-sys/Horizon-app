// tests/db/seances-patient-lecture-seule.spec.ts
//
// Séances réalisées par le bénéficiaire en lecture seule pour les praticiens (migration
// 20261215100000_seances_patient_lecture_seule.sql) contre une VRAIE pile Supabase locale :
//   * le praticien lit toujours seances_patient et exercices_realises de ses bénéficiaires, un
//     autre praticien non ;
//   * aucun praticien, même propriétaire, n'y insère, ne modifie ni ne supprime ;
//   * service_role (api/patient/seance.ts) écrit toujours ;
//   * supprimer un programme reste possible et emporte son historique par les cascades des clés
//     étrangères, qui ne dépendent pas des droits du praticien.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

interface Historique {
  participantId: string;
  programmeId: string;
  seancePatientId: string;
  exerciceRealiseId: string;
  programmeExerciceId: string;
  programmeSeanceId: string;
}

decrire('Séances réalisées par le bénéficiaire : lecture seule pour le praticien', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  let A: Praticien;
  let B: Praticien;

  /** Bénéficiaire de `p`, programme, une séance réalisée et un exercice réalisé (écrits en superutilisateur). */
  async function historique(p: Praticien): Promise<Historique> {
    const h = {
      participantId: randomUUID(), programmeId: randomUUID(), programmeSeanceId: randomUUID(),
      programmeExerciceId: randomUUID(), seancePatientId: randomUUID(), exerciceRealiseId: randomUUID(),
    };
    await pg(async c => {
      await c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
                     VALUES ($1, $2, 'BenefLecture', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [h.participantId, p.id]);
      await c.query(`INSERT INTO public.programmes (id, praticien_id, participant_id, date_debut, titre)
                     VALUES ($1, $2, $3, '2099-01-01', 'Lecture seule')`, [h.programmeId, p.id, h.participantId]);
      await c.query(`INSERT INTO public.programme_seances (id, programme_id, nom) VALUES ($1, $2, 'Séance A')`, [h.programmeSeanceId, h.programmeId]);
      await c.query(`INSERT INTO public.programme_exercices (id, seance_id, nom) VALUES ($1, $2, 'Exercice')`, [h.programmeExerciceId, h.programmeSeanceId]);
      await c.query(`INSERT INTO public.seances_patient (id, participant_id, programme_id, seance_id, date_seance, statut)
                     VALUES ($1, $2, $3, $4, '2099-01-11', 'terminee')`, [h.seancePatientId, h.participantId, h.programmeId, h.programmeSeanceId]);
      await c.query(`INSERT INTO public.exercices_realises (id, seance_patient_id, exercice_id, realise)
                     VALUES ($1, $2, $3, true)`, [h.exerciceRealiseId, h.seancePatientId, h.programmeExerciceId]);
    });
    return h;
  }
  const existe = async (table: 'seances_patient' | 'exercices_realises', id: string) =>
    (await pg(c => c.query(`SELECT 1 FROM public.${table} WHERE id = $1`, [id]))).rowCount === 1;

  beforeAll(async () => {
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
  });

  it('le praticien lit l\'historique de son bénéficiaire, un autre praticien non', async () => {
    const h = await historique(A);
    const spA = await A.client.from('seances_patient').select('id').eq('participant_id', h.participantId);
    expect(spA.error).toBeNull();
    expect(spA.data?.map(r => r.id)).toEqual([h.seancePatientId]);
    const erA = await A.client.from('exercices_realises').select('id').eq('seance_patient_id', h.seancePatientId);
    expect(erA.error).toBeNull();
    expect(erA.data?.map(r => r.id)).toEqual([h.exerciceRealiseId]);

    expect((await B.client.from('seances_patient').select('id').eq('participant_id', h.participantId)).data).toEqual([]);
    expect((await B.client.from('exercices_realises').select('id').eq('seance_patient_id', h.seancePatientId)).data).toEqual([]);
  });

  it('le praticien propriétaire n\'insère ni séance réalisée ni exercice réalisé', async () => {
    const h = await historique(A);
    const idSp = randomUUID();
    const sp = await A.client.from('seances_patient').insert({ id: idSp, participant_id: h.participantId, date_seance: '2099-01-12', statut: 'terminee' });
    expect(sp.error).not.toBeNull();
    expect(await existe('seances_patient', idSp)).toBe(false);

    const idEr = randomUUID();
    const er = await A.client.from('exercices_realises').insert({ id: idEr, seance_patient_id: h.seancePatientId, exercice_id: h.programmeExerciceId, realise: true });
    expect(er.error).not.toBeNull();
    expect(await existe('exercices_realises', idEr)).toBe(false);
  });

  it('le praticien propriétaire ne modifie ni ne supprime l\'historique déclaré', async () => {
    const h = await historique(A);
    // Valeurs permises par les contraintes de la table (statut : en_cours, terminee, partielle) :
    // seul le refus de privilège peut faire échouer ces écritures.
    expect((await A.client.from('seances_patient').update({ statut: 'partielle', commentaire_patient: 'modifié' }).eq('id', h.seancePatientId)).error).not.toBeNull();
    expect((await A.client.from('exercices_realises').update({ realise: false }).eq('id', h.exerciceRealiseId)).error).not.toBeNull();
    const lu = await pg(c => c.query(
      `SELECT sp.statut, sp.commentaire_patient, er.realise
         FROM public.seances_patient sp JOIN public.exercices_realises er ON er.seance_patient_id = sp.id
        WHERE sp.id = $1`, [h.seancePatientId]));
    expect(lu.rows).toEqual([{ statut: 'terminee', commentaire_patient: null, realise: true }]);

    expect((await A.client.from('exercices_realises').delete().eq('id', h.exerciceRealiseId)).error).not.toBeNull();
    expect((await A.client.from('seances_patient').delete().eq('id', h.seancePatientId)).error).not.toBeNull();
    expect(await existe('exercices_realises', h.exerciceRealiseId)).toBe(true);
    expect(await existe('seances_patient', h.seancePatientId)).toBe(true);
  });

  it('service_role (route api/patient/seance.ts) écrit toujours', async () => {
    const h = await historique(A);
    const idSp = randomUUID();
    const sp = await serviceClient.from('seances_patient').insert({ id: idSp, participant_id: h.participantId, programme_id: h.programmeId, date_seance: '2099-01-13', statut: 'terminee' });
    expect(sp.error).toBeNull();
    const er = await serviceClient.from('exercices_realises').insert({ seance_patient_id: idSp, exercice_id: h.programmeExerciceId, realise: true });
    expect(er.error).toBeNull();
    expect(await existe('seances_patient', idSp)).toBe(true);
  });

  it('supprimer son programme reste possible et emporte l\'historique par cascade', async () => {
    const h = await historique(A);
    const r = await A.client.from('programmes').delete().eq('id', h.programmeId);
    expect(r.error).toBeNull();
    const programme = await pg(c => c.query(`SELECT 1 FROM public.programmes WHERE id = $1`, [h.programmeId]));
    expect(programme.rowCount).toBe(0);
    expect(await existe('seances_patient', h.seancePatientId)).toBe(false);
    expect(await existe('exercices_realises', h.exerciceRealiseId)).toBe(false);
  });

  it('supprimer une séance de programme emporte ses séances réalisées par cascade', async () => {
    const h = await historique(A);
    // exercices_realises.exercice_id est en NO ACTION vers programme_exercices : une séance de
    // programme dont un exercice a été réalisé ne se supprime pas (l'application ne le tente
    // jamais, voir src/lib/acces/programmesV2.ts). Refus de clé étrangère, inchangé par la migration.
    const refus = await A.client.from('programme_seances').delete().eq('id', h.programmeSeanceId);
    expect(refus.error?.code).toBe('23503');
    expect(await existe('seances_patient', h.seancePatientId)).toBe(true);

    // Sans exercice réalisé, la cascade seance_id → seances_patient s'applique.
    await pg(c => c.query(`DELETE FROM public.exercices_realises WHERE id = $1`, [h.exerciceRealiseId]));
    const r = await A.client.from('programme_seances').delete().eq('id', h.programmeSeanceId);
    expect(r.error).toBeNull();
    expect(await existe('seances_patient', h.seancePatientId)).toBe(false);
  });

  it('supprimer son bénéficiaire emporte son historique par cascade', async () => {
    const h = await historique(A);
    const r = await A.client.from('participants').delete().eq('id', h.participantId);
    expect(r.error).toBeNull();
    const p = await pg(c => c.query(`SELECT 1 FROM public.participants WHERE id = $1`, [h.participantId]));
    expect(p.rowCount).toBe(0);
    expect(await existe('seances_patient', h.seancePatientId)).toBe(false);
    expect(await existe('exercices_realises', h.exerciceRealiseId)).toBe(false);
  });

  it('privilèges : authenticated lit seulement, anon n\'a rien, une seule règle (lecture) par table', async () => {
    for (const t of ['seances_patient', 'exercices_realises']) {
      const { rows } = await pg(c => c.query(
        `SELECT has_table_privilege('authenticated', $1, 'SELECT') AS lit,
                has_table_privilege('authenticated', $1, 'INSERT') OR has_table_privilege('authenticated', $1, 'UPDATE')
                  OR has_table_privilege('authenticated', $1, 'DELETE') OR has_table_privilege('authenticated', $1, 'TRUNCATE') AS ecrit,
                has_table_privilege('anon', $1, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') AS anon`,
        [`public.${t}`]));
      expect(rows[0], t).toEqual({ lit: true, ecrit: false, anon: false });
      const pol = await pg(c => c.query(
        `SELECT policyname, cmd, roles::text AS roles FROM pg_policies WHERE schemaname = 'public' AND tablename = $1`, [t]));
      expect(pol.rows, t).toEqual([{ policyname: `acces_beneficiaire_${t}`, cmd: 'SELECT', roles: '{authenticated}' }]);
    }
  });
});
