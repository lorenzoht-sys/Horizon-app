import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enregistrerValidationExercice } from './activitesAutonomes.js';

type Erreur = { code: string; message: string } | null;

function faux(insertion: Erreur, correction: Erreur = null) {
  const vu: { insert?: unknown; update?: unknown; filtres: [string, unknown][] } = { filtres: [] };
  const maj = {
    eq(colonne: string, valeur: unknown) { vu.filtres.push([colonne, valeur]); return maj; },
    then(suite: (r: { error: Erreur }) => unknown) { return Promise.resolve({ error: correction }).then(suite); },
  };
  const client = { from: () => ({
    insert: async (l: unknown) => { vu.insert = l; return { error: insertion }; },
    update: (l: unknown) => { vu.update = l; return maj; },
  }) } as unknown as SupabaseClient;
  return { client, vu };
}
const LIGNE = { participant_id: 'p1', reference: 'marche', date: '2026-12-24', fait: false, note: 'fatigue' };

describe('enregistrerValidationExercice', () => {
  it('première saisie du jour : une insertion, rien d\'autre', async () => {
    const { client, vu } = faux(null);
    expect((await enregistrerValidationExercice(client, LIGNE)).error).toBeNull();
    expect(vu.insert).toEqual({ ...LIGNE, type: 'exercice' });
    expect(vu.update).toBeUndefined();
  });

  it('jour déjà saisi : corrige CETTE ligne seulement', async () => {
    const { client, vu } = faux({ code: '23505', message: 'doublon' });
    expect((await enregistrerValidationExercice(client, LIGNE)).error).toBeNull();
    expect(vu.update).toEqual({ fait: false, note: 'fatigue' });
    expect(vu.filtres).toEqual([['participant_id', 'p1'], ['type', 'exercice'], ['reference', 'marche'], ['date', '2026-12-24']]);
  });

  it('toute autre erreur remonte, sans tentative de correction', async () => {
    const { client, vu } = faux({ code: '57014', message: 'délai' });
    expect((await enregistrerValidationExercice(client, LIGNE)).error?.code).toBe('57014');
    expect(vu.update).toBeUndefined();
  });

  it('une correction refusée remonte aussi', async () => {
    const { client } = faux({ code: '23505', message: 'doublon' }, { code: '42501', message: 'refus' });
    expect((await enregistrerValidationExercice(client, LIGNE)).error?.code).toBe('42501');
  });
});
