import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchStructureData } from './structureApi';

const reponse = (statut: number, corps: unknown = {}) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(corps), { status: statut })));
afterEach(() => vi.unstubAllGlobals());

describe('fetchStructureData', () => {
  it('lien refusé : seul un 401 le dit', async () => {
    reponse(401);
    expect(await fetchStructureData('j')).toEqual({ ok: false, motif: 'refuse' });
  });
  it.each([429, 500, 502, 503])('panne ou limite passagère (%i) : le lien n’est pas mis en cause', async statut => {
    reponse(statut);
    expect(await fetchStructureData('j')).toEqual({ ok: false, motif: 'indisponible' });
  });
  it('hors connexion : indisponible', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('réseau'); }));
    expect(await fetchStructureData('j')).toEqual({ ok: false, motif: 'indisponible' });
  });
  it('réponse valide : les données', async () => {
    reponse(200, { structure: { nom: 'Démo' } });
    expect(await fetchStructureData('j')).toMatchObject({ ok: true, data: { structure: { nom: 'Démo' } } });
  });
});
