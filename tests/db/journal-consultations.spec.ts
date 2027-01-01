// tests/db/journal-consultations.spec.ts
//
// Journal des consultations par le praticien (migration 20270101100000), contre une VRAIE pile Supabase locale.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Journal des consultations du praticien', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const options = { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } };
  let A: Praticien;
  let B: Praticien;
  const dossier = randomUUID();
  const lignes = () => pg(async c => (await c.query(
    `SELECT metadata, success FROM public.audit_logs WHERE participant_id = $1 AND event_type = 'praticien_dossier_consulte' ORDER BY id`, [dossier])).rows);

  beforeAll(async () => {
    const serviceClient = createClient(API_URL, service, options);
    A = await creerPraticien(serviceClient, anon, true);
    B = await creerPraticien(serviceClient, anon, true);
    await pg(c => c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd)
      VALUES ($1, $2, 'BenefJournal', 'Fictif', '{"consentementObtenu": true}'::jsonb)`, [dossier, A.id]));
  });

  it('un autre praticien : rien n’est noté, et rien ne dit que le dossier existe', async () => {
    const { data, error } = await B.client.rpc('noter_consultation_dossier', { p_participant_id: dossier });
    expect([data, error]).toEqual([null, null]);
    expect(await lignes()).toEqual([]);
  });

  it('une visite : une ligne au nom du praticien, même avec plusieurs appels ensemble', async () => {
    const reponses = await Promise.all([1, 2, 3].map(() => A.client.rpc('noter_consultation_dossier', { p_participant_id: dossier })));
    expect(reponses.map(r => r.error)).toEqual([null, null, null]);
    expect(await lignes()).toEqual([{ metadata: { praticienId: A.id }, success: true }]);
  });

  it('un visiteur ne peut pas appeler la fonction ; un praticien ne peut pas écrire lui-même dans le journal', async () => {
    const visiteur = createClient(API_URL, anon, options);
    expect((await visiteur.rpc('noter_consultation_dossier', { p_participant_id: dossier })).error?.code).toBe('42501');
    const direct = await A.client.from('audit_logs').insert({ event_type: 'praticien_dossier_consulte', participant_id: dossier, ip: 'x', success: true });
    expect(direct.error?.code).toBe('42501');
    expect(await lignes()).toHaveLength(1);
  });
});
