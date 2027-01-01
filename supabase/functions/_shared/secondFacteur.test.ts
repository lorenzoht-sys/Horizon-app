import { describe, expect, it } from 'vitest';
import { codeManquant } from './secondFacteur';

const jeton = (aal?: string) => `x.${Buffer.from(JSON.stringify({ aal, e: 'é?>' })).toString('base64url')}.y`;

describe('codeManquant (Edge Functions)', () => {
  it('appareil confirmé : seul un jeton aal2 passe', () => {
    const f = [{ status: 'verified' }];
    expect(codeManquant(f, jeton('aal1'))).toBe(true);
    expect(codeManquant(f, jeton())).toBe(true);
    expect(codeManquant(f, 'illisible')).toBe(true);
    expect(codeManquant(f, jeton('aal2'))).toBe(false);
  });
  it('aucun appareil confirmé : rien ne change', () => {
    expect(codeManquant(undefined, jeton('aal1'))).toBe(false);
    expect(codeManquant([{ status: 'unverified' }], jeton('aal1'))).toBe(false);
  });
});
