import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn(), enroll: vi.fn(), unenroll: vi.fn() },
  refreshSession: vi.fn(),
}));
vi.mock('../supabase', () => ({ supabase: { auth: { mfa: h.mfa, refreshSession: h.refreshSession } } }));

import { codeAttendu, commencerAjout, lireAppareils, verifierCode } from './secondFacteur';

const jeton = (corps: object) => `x.${btoa(JSON.stringify(corps)).replace(/\+/g, '-').replace(/\//g, '_')}.y`;
const session = (aal: string, statuts?: string[]) => ({ access_token: jeton({ aal }), user: { id: 'p1', factors: statuts?.map(status => ({ status })) } });

beforeEach(() => { for (const f of Object.values(h.mfa)) f.mockReset(); });

describe('codeAttendu', () => {
  it('seulement si un appareil est confirmé et le code pas encore donné', () => {
    expect(codeAttendu(session('aal1', ['verified']))).toBe(true);
    expect(codeAttendu(session('aal2', ['verified']))).toBe(false);
    expect(codeAttendu(session('aal1', ['unverified']))).toBe(false);
    expect(codeAttendu(session('aal1', []))).toBe(false);
    expect(codeAttendu(session('aal1'))).toBe(false);
  });
  it('jeton illisible : le code est demandé', () => {
    expect(codeAttendu({ access_token: 'illisible', user: { id: 'p1', factors: [{ status: 'verified' }] } })).toBe(true);
  });
});

describe('appareils', () => {
  it('une panne n’est pas « aucun appareil »', async () => {
    h.mfa.listFactors.mockResolvedValue({ data: null, error: new Error('panne') });
    await expect(lireAppareils()).rejects.toThrow('panne');
  });
  it('mauvais code : faux ; panne : erreur', async () => {
    h.mfa.challengeAndVerify.mockResolvedValueOnce({ error: { code: 'mfa_verification_failed' } });
    expect(await verifierCode('f1', '000000')).toBe(false);
    h.mfa.challengeAndVerify.mockResolvedValueOnce({ error: Object.assign(new Error('limite'), { code: 'over_request_rate_limit' }) });
    await expect(verifierCode('f1', '000000')).rejects.toThrow('limite');
  });
  it('ajout : les essais abandonnés sont retirés, jamais un appareil confirmé', async () => {
    const confirme = { id: 'ok', status: 'verified', friendly_name: 'Premier téléphone' };
    h.mfa.listFactors.mockResolvedValue({ data: { all: [confirme, { id: 'vieux', status: 'unverified' }], totp: [confirme] }, error: null });
    h.mfa.enroll.mockResolvedValue({ data: { id: 'f2', totp: { uri: 'otpauth://x', secret: 'CLE' } }, error: null });
    expect(await commencerAjout()).toEqual({ id: 'f2', adresse: 'otpauth://x', cle: 'CLE' });
    expect(h.mfa.unenroll.mock.calls).toEqual([[{ factorId: 'vieux' }]]);
    expect(h.mfa.enroll).toHaveBeenCalledWith({ factorType: 'totp', issuer: 'Horizon', friendlyName: 'Second téléphone' });
  });
});
