// tests/db/tarif-meme-jour.spec.ts
//
// Changer le tarif d'un contrat à une date d'effet où la version en vigueur commence déjà (typiquement :
// deux changements le même jour), contre une VRAIE pile Supabase locale et avec la session d'un vrai
// praticien. Rejoue le code de production : planChangementTarif puis appliquerChangementTarif
// (src/lib/acces/tarifsContrats.ts), celui qu'appelle fermerEtCreerNouvelleVersion.
//
// Historique (2026-12-16) : ce remplacement passait par un DELETE, que `authenticated` n'a pas le droit
// de faire sur tarifs_contrats ; le praticien voyait « permission denied » et le tarif ne changeait pas.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { appliquerChangementTarif } from '../../src/lib/acces/tarifsContrats.js';
import { dbToTarifContrat } from '../../src/lib/mappers.js';
import { messageErreurTarif, planChangementTarif } from '../../src/lib/tarifsContrats.js';
import type { TarifContrat } from '../../src/types';
import { API_URL, clesLocales, creerContrat, creerPraticien, moisDuTest, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Changement de tarif à la date de début de la version en vigueur', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);

  const versions = (contratId: string) => pg(async c => (await c.query(
    `SELECT * FROM public.tarifs_contrats WHERE contrat_id = $1 ORDER BY date_debut_validite`, [contratId])).rows.map(dbToTarifContrat) as TarifContrat[]);

  const totalBrouillon = (contratId: string, periode: string) => pg(async c => (await c.query(
    `SELECT total::float8 AS total FROM public.factures WHERE contrat_id = $1 AND periode = $2`, [contratId, periode])).rows[0]?.total as number | undefined);

  /** Ce que fait fermerEtCreerNouvelleVersion, sans le toast. */
  async function changerTarif(p: Praticien, contratId: string, dateEffet: string, tarif: number, frais: number) {
    const actuelle = (await versions(contratId)).find(v => !v.dateFinValidite) ?? null;
    const plan = planChangementTarif(actuelle, dateEffet);
    if ('erreur' in plan) throw new Error(plan.erreur);
    expect(plan.remplacer).toBe(actuelle?.id);
    return appliquerChangementTarif(p.client, contratId, plan, tarif, frais);
  }

  it('deux changements le même jour : la version du jour prend les nouveaux montants, sans doublon, brouillon recalculé', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const [initiale] = await versions(c.contratId);
    expect(await totalBrouillon(c.contratId, mois.periode)).toBe(45);

    expect(await changerTarif(p, c.contratId, mois.debut, 50, 4)).toEqual({ ok: true });
    expect(await changerTarif(p, c.contratId, mois.debut, 55, 0)).toEqual({ ok: true });

    const apres = await versions(c.contratId);
    expect(apres).toHaveLength(1);
    expect(apres[0]).toMatchObject({ id: initiale.id, tarifSeance: 55, fraisDeplacement: 0, dateDebutValidite: mois.debut, dateFinValidite: undefined });
    expect(await totalBrouillon(c.contratId, mois.periode)).toBe(55);
  });

  it('constat : le praticien n\'a pas le droit de supprimer une version (raison du passage à l\'UPDATE)', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois);
    const [v] = await versions(c.contratId);
    const { error } = await p.client.from('tarifs_contrats').delete().eq('id', v.id);
    expect(error?.code).toBe('42501');
    expect(await versions(c.contratId)).toHaveLength(1);
  });

  it('version utilisée par une facture validée : la base refuse, message clair, rien ne change', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const c = await creerContrat(p, mois, { seances: [{ jour: 3 }] });
    const facture = await pg(async cl => (await cl.query(`SELECT id FROM public.factures WHERE contrat_id = $1`, [c.contratId])).rows[0].id as string);
    expect((await p.client.rpc('valider_facture', { p_facture_id: facture })).error).toBeNull();

    const r = await changerTarif(p, c.contratId, mois.debut, 60, 0);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.etape).toBe('remplacement');
    expect(messageErreurTarif(r.message)).toMatch(/facture validée/);
    expect((await versions(c.contratId))[0]).toMatchObject({ tarifSeance: 45, fraisDeplacement: 0 });
  });

  it('un autre praticien ne modifie pas la version (RLS) : échec signalé, pas de faux succès', async () => {
    const mois = moisDuTest();
    const p = await pro();
    const intrus = await pro();
    const c = await creerContrat(p, mois);
    const r = await changerTarif(intrus, c.contratId, mois.debut, 1, 0);
    expect(r).toEqual({ ok: false, etape: 'remplacement', message: 'Version de tarif introuvable' });
    expect((await versions(c.contratId))[0]).toMatchObject({ tarifSeance: 45 });
  });
});
