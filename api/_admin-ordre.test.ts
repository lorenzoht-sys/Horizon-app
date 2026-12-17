// /api/admin authentifie AVANT de lire le corps (audit du 2026-12-09, F205).
//
// Avant, un appel anonyme était aiguillé sur `body.action` et recevait un 400
// qui citait les actions attendues. Ces tests figent l'ordre : sans jeton
// admin, la réponse vient du contrôle d'accès, et le corps n'est jamais lu.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const exigerAdmin = vi.fn();
vi.mock('./_lib/adminAuth.js', () => ({ exigerAdmin: (...a: unknown[]) => exigerAdmin(...a) }));
vi.mock('./_lib/patientAuth.js', () => ({
  getServiceClient: () => ({}),
  getClientIp: () => '203.0.113.1',
  logAuditEvent: vi.fn(),
}));

const { default: handler } = await import('./admin.js');

function reponse() {
  const res = { statut: 0, corps: undefined as unknown, status(s: number) { res.statut = s; return res; }, json(c: unknown) { res.corps = c; return res; } };
  return res;
}

/** Requête dont la lecture du corps est observée. */
function requete(corps: unknown) {
  const lu = { nb: 0 };
  const req = { method: 'POST', headers: {}, get body() { lu.nb++; return corps; } };
  return { req, lu };
}

beforeEach(() => exigerAdmin.mockReset());

describe('/api/admin : authentification avant le corps', () => {
  it('appel anonyme au corps invalide : 401, corps jamais lu', async () => {
    exigerAdmin.mockResolvedValue({ ok: false, status: 401, error: 'Authentification requise' });
    const { req, lu } = requete({ action: 'autre' });
    const res = reponse();
    await handler(req, res);
    expect(res.statut).toBe(401);
    expect(lu.nb).toBe(0);
  });

  it('praticien non admin : 403, corps jamais lu', async () => {
    exigerAdmin.mockResolvedValue({ ok: false, status: 403, error: 'Accès réservé aux administrateurs' });
    const { req, lu } = requete({ action: 'admin.comptes' });
    const res = reponse();
    await handler(req, res);
    expect(res.statut).toBe(403);
    expect(lu.nb).toBe(0);
  });

  it('admin authentifié sans action admin.* : 400', async () => {
    exigerAdmin.mockResolvedValue({ ok: true, userId: 'u1', email: null });
    const { req } = requete({ action: 'autre' });
    const res = reponse();
    await handler(req, res);
    expect(res.statut).toBe(400);
  });
});
