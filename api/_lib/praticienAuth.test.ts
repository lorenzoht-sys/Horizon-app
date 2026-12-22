import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { aAccesAuxDossiers, exigerPraticien } from './praticienAuth.js';

function faux(options: { utilisateur?: { id: string; email?: string } | null; erreur?: unknown; rpc?: (id: string) => { data: unknown; error: unknown } } = {}) {
  const getUser = vi.fn(async (_jeton: string) => ({ data: { user: options.utilisateur ?? null }, error: options.erreur ?? null }));
  const rpc = vi.fn(async (_nom: string, a: { p_participant_id: string }) => (options.rpc ?? (() => ({ data: true, error: null })))(a.p_participant_id));
  return { client: { auth: { getUser }, rpc } as unknown as SupabaseClient, getUser, rpc };
}

describe('exigerPraticien', () => {
  it('sans jeton : 401, la base n’est pas interrogée', async () => {
    const f = faux();
    expect(await exigerPraticien({ headers: {} }, f.client)).toEqual({ ok: false, status: 401, error: 'Authentification requise' });
    expect(f.getUser).not.toHaveBeenCalled();
  });
  it('jeton refusé : 401, même si un utilisateur accompagne l’erreur', async () => {
    const f = faux({ utilisateur: { id: 'p1' }, erreur: new Error('expiré') });
    expect(await exigerPraticien({ headers: { authorization: 'Bearer j' } }, f.client)).toEqual({ ok: false, status: 401, error: 'Session invalide ou expirée' });
  });
  it('identité tirée du jeton vérifié', async () => {
    const f = faux({ utilisateur: { id: 'p1', email: 'a@exemple.fr' } });
    expect(await exigerPraticien({ headers: { authorization: 'Bearer j' } }, f.client)).toEqual({ ok: true, userId: 'p1', email: 'a@exemple.fr' });
    expect(f.getUser).toHaveBeenCalledWith('j');
  });
});

describe('aAccesAuxDossiers', () => {
  it('tous les dossiers, chacun vérifié une seule fois', async () => {
    const f = faux();
    expect(await aAccesAuxDossiers(f.client, 'p1', ['a', 'b', 'a'])).toBe(true);
    expect(f.rpc.mock.calls.map(c => c[1])).toEqual([{ p_participant_id: 'a', p_user_id: 'p1' }, { p_participant_id: 'b', p_user_id: 'p1' }]);
  });
  it('un seul dossier refusé suffit à refuser', async () => {
    expect(await aAccesAuxDossiers(faux({ rpc: id => ({ data: id === 'a', error: null }) }).client, 'p1', ['a', 'b'])).toBe(false);
  });
  it('panne : null, jamais un accès', async () => {
    expect(await aAccesAuxDossiers(faux({ rpc: () => ({ data: true, error: new Error('panne') }) }).client, 'p1', ['a'])).toBeNull();
  });
  it('liste vide ou réponse inattendue : refus', async () => {
    expect(await aAccesAuxDossiers(faux().client, 'p1', [])).toBe(false);
    expect(await aAccesAuxDossiers(faux({ rpc: () => ({ data: 'true', error: null }) }).client, 'p1', ['a'])).toBe(false);
  });
});
