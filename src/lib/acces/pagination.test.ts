import { describe, it, expect } from 'vitest';
import { lireToutesLesPages } from './pagination';

// Faux client : sert `total` lignes numérotées, page par page, et note chaque
// borne demandée. `erreurALaPage` simule une erreur PostgREST sur la n-ième page.
function fauxClient(total: number, erreurALaPage?: number) {
  const appels: Array<[number, number]> = [];
  const construire = async (de: number, a: number) => {
    appels.push([de, a]);
    if (erreurALaPage !== undefined && appels.length === erreurALaPage) {
      return { data: null, error: { message: 'échec page', code: '57014' } };
    }
    const data: number[] = [];
    for (let i = de; i <= a && i < total; i++) data.push(i);
    return { data, error: null };
  };
  return { appels, construire };
}

describe('lireToutesLesPages', () => {
  it('0 ligne : une seule page demandée, tableau vide', async () => {
    const { appels, construire } = fauxClient(0);
    expect(await lireToutesLesPages(construire)).toEqual({ data: [], error: null });
    expect(appels).toEqual([[0, 999]]);
  });

  it('999 lignes : une seule page', async () => {
    const { appels, construire } = fauxClient(999);
    const r = await lireToutesLesPages(construire);
    expect(r.data).toHaveLength(999);
    expect(appels).toEqual([[0, 999]]);
  });

  it('1000 lignes : demande une 2ᵉ page (vide)', async () => {
    const { appels, construire } = fauxClient(1000);
    const r = await lireToutesLesPages(construire);
    expect(r.data).toHaveLength(1000);
    expect(appels).toEqual([[0, 999], [1000, 1999]]);
  });

  it('2500 lignes : 3 pages, bornes exactes, ordre conservé', async () => {
    const { appels, construire } = fauxClient(2500);
    const r = await lireToutesLesPages(construire);
    expect(appels).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(r.error).toBeNull();
    expect(r.data).toEqual(Array.from({ length: 2500 }, (_, i) => i));
  });

  it('taille de page personnalisée', async () => {
    const { appels, construire } = fauxClient(5);
    const r = await lireToutesLesPages(construire, 2);
    expect(r.data).toEqual([0, 1, 2, 3, 4]);
    expect(appels).toEqual([[0, 1], [2, 3], [4, 5]]);
  });

  it('erreur à la 2ᵉ page : échec global, aucune donnée partielle, erreur d’origine conservée', async () => {
    const { appels, construire } = fauxClient(2500, 2);
    const r = await lireToutesLesPages(construire);
    expect(r).toEqual({ data: null, error: { message: 'échec page', code: '57014' } });
    expect(appels).toEqual([[0, 999], [1000, 1999]]);
  });

  it('data null sans erreur : tableau vide, arrêt immédiat', async () => {
    const appels: Array<[number, number]> = [];
    const r = await lireToutesLesPages<number>(async (de, a) => {
      appels.push([de, a]);
      return { data: null, error: null };
    });
    expect(r).toEqual({ data: [], error: null });
    expect(appels).toEqual([[0, 999]]);
  });

  it('data null à la 2ᵉ page : garde la 1ʳᵉ page et s’arrête', async () => {
    let n = 0;
    const r = await lireToutesLesPages<number>(async () => {
      n++;
      return n === 1 ? { data: Array.from({ length: 1000 }, (_, i) => i), error: null } : { data: null, error: null };
    });
    expect(r.data).toHaveLength(1000);
    expect(n).toBe(2);
  });

  it('taille de page nulle, négative ou non entière : erreur immédiate, aucune requête', async () => {
    let n = 0;
    const construire = async () => { n++; return { data: [], error: null }; };
    for (const taille of [0, -1, 1.5, Number.NaN]) {
      await expect(lireToutesLesPages(construire, taille)).rejects.toThrow(RangeError);
    }
    expect(n).toBe(0);
  });
});
