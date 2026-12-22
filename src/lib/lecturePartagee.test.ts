import { describe, it, expect, vi } from 'vitest';
import { lecturePartagee } from './lecturePartagee';

describe('lecturePartagee', () => {
  it('ne lance qu’une lecture pour des demandes simultanées', async () => {
    const lire = vi.fn(async () => ['a']);
    const [x, y] = await Promise.all([lecturePartagee('k', lire), lecturePartagee('k', lire)]);
    expect(lire).toHaveBeenCalledTimes(1);
    expect(x).toBe(y);
  });

  it('relit en base à la demande suivante : ce n’est pas un cache', async () => {
    let n = 0;
    const lire = async () => ++n;
    expect(await lecturePartagee('k', lire)).toBe(1);
    expect(await lecturePartagee('k', lire)).toBe(2);
  });

  it('ne partage jamais entre deux praticiens', async () => {
    const [a, b] = await Promise.all([
      lecturePartagee('participants:A', async () => 'A'),
      lecturePartagee('participants:B', async () => 'B'),
    ]);
    expect([a, b]).toEqual(['A', 'B']);
  });

  it('oublie une lecture en échec', async () => {
    await expect(lecturePartagee('k', async () => { throw new Error('réseau'); })).rejects.toThrow('réseau');
    expect(await lecturePartagee('k', async () => 'ok')).toBe('ok');
  });
});
