// tests/db/bilan-seance.spec.ts
//
// Lien entre une fiche de bilan et sa séance de l'agenda (migration 20261201110000) contre une VRAIE pile
// Supabase locale, avec le jeton du praticien comme le fait l'application : la séance passe « réalisée »,
// une séance d'un autre praticien est refusée (la clé étrangère seule l'accepterait), une séance ne porte
// qu'un bilan, supprimer la séance garde le bilan.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Bilan relié à sa séance (bilans.seance_id)', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);

  const seanceBilan = async (p: Praticien, participantId: string, date: string, statut = 'planifiee') => {
    const id = randomUUID();
    await pg(c => c.query(`INSERT INTO public.seances (id, participant_id, praticien_id, date, heure_debut, heure_fin, duree_minutes, type, statut)
                           VALUES ($1, $2, $3, $4, '11:30', '12:15', 45, 'bilan', $5)`, [id, participantId, p.id, date, statut]));
    return id;
  };
  const statutDe = (seanceId: string) =>
    pg(c => c.query(`SELECT statut FROM public.seances WHERE id = $1`, [seanceId]).then(r => r.rows[0]?.statut as string | undefined));
  const saisir = (p: Praticien, participantId: string, date: string, seanceId: string | null) =>
    p.client.from('bilans').insert({ participant_id: participantId, date, type: 'trimestriel', seance_id: seanceId }).select('id, seance_id');

  it('enregistrer le bilan passe sa séance planifiée en « réalisée » et garde le lien', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const s = await seanceBilan(p, c.participantId, M.jour(5));
    const r = await saisir(p, c.participantId, M.jour(5), s);
    expect(r.error).toBeNull();
    expect(r.data?.[0].seance_id).toBe(s);
    expect(await statutDe(s)).toBe('realisee');
  });

  it('une séance reportée ou déjà réalisée garde son statut', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const s = await seanceBilan(p, c.participantId, M.jour(6), 'reportee');
    expect((await saisir(p, c.participantId, M.jour(6), s)).error).toBeNull();
    expect(await statutDe(s)).toBe('reportee');
  });

  it('séance d\'un autre praticien : refusée, rien n\'est écrit, sa séance ne bouge pas', async () => {
    const p = await pro();
    const autre = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const ca = await creerContrat(autre, M, { seances: [] });
    const sAutre = await seanceBilan(autre, ca.participantId, M.jour(7));
    const r = await saisir(p, c.participantId, M.jour(7), sAutre);
    expect(r.error?.message).toMatch(/Séance du bilan introuvable/);
    expect(await statutDe(sAutre)).toBe('planifiee');
  });

  it('séance annulée : refusée', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const s = await seanceBilan(p, c.participantId, M.jour(8), 'annulee');
    expect((await saisir(p, c.participantId, M.jour(8), s)).error?.message).toMatch(/Séance du bilan introuvable/);
  });

  it('une séance ne porte qu\'un bilan ; la supprimer garde le bilan, sans lien', async () => {
    const p = await pro();
    const M = moisDuTest();
    const c = await creerContrat(p, M, { seances: [] });
    const s = await seanceBilan(p, c.participantId, M.jour(9));
    const premier = await saisir(p, c.participantId, M.jour(9), s);
    expect(premier.error).toBeNull();
    expect((await saisir(p, c.participantId, M.jour(10), s)).error?.message).toMatch(/bilans_seance_id_unique/);
    await pg(cl => cl.query(`DELETE FROM public.seances WHERE id = $1`, [s]));
    const reste = await pg(cl => cl.query(`SELECT seance_id FROM public.bilans WHERE id = $1`, [premier.data?.[0].id]));
    expect(reste.rows).toEqual([{ seance_id: null }]);
  });
});
