import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { actualiserStatutsContrats } from './statutsContrats.js';

const client = (reponse: { data: unknown; error: { message: string } | null }) =>
  ({ rpc: vi.fn().mockResolvedValue(reponse) }) as unknown as SupabaseClient;

describe('actualiserStatutsContrats', () => {
  it('appelle la fonction de la base et rend le nombre de statuts changés', async () => {
    const c = client({ data: 3, error: null });
    await expect(actualiserStatutsContrats(c)).resolves.toEqual({ statutsChanges: 3 });
    expect(c.rpc).toHaveBeenCalledWith('actualiser_statuts_contrats');
  });
  it('lève si la base refuse : la tâche passe en erreur dans la réponse du cron', async () => {
    await expect(actualiserStatutsContrats(client({ data: null, error: { message: 'permission denied' } }))).rejects.toThrow('permission denied');
  });
});
