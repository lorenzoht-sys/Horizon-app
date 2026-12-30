import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resumeErreur } from './journal.js';

describe('resumeErreur', () => {
  it('ligne refusée par Postgres : le code reste, le contenu de la ligne disparaît', () => {
    const r = resumeErreur({
      code: '23514', message: 'new row for relation "retours_seance" violates check constraint "retours_seance_borg_rpe_check"',
      details: 'Failing row contains (…, Douleur au genou de Camille).', hint: 'Camille',
    });
    expect(r).toBe('[23514] new row for relation "retours_seance" violates check constraint "retours_seance_borg_rpe_check"');
  });

  it('masque les valeurs citées dans le message', () => {
    expect(resumeErreur({ code: '22P02', message: 'invalid input syntax for type uuid: "camille"' })).toBe('[22P02] invalid input syntax for type uuid: "…"');
    expect(resumeErreur({ code: '23505', message: 'Key (email)=(camille@exemple.fr) already exists' })).toBe('[23505] Key (email)=(…)' + ' already exists');
    expect(resumeErreur(new Error('valeur "Douleur au genou" refusée'))).toBe('[Error] valeur "…" refusée');
    expect(resumeErreur({ message: 'coupé : "Camille Exem' })).not.toContain('Camille');
  });

  it('accepte tout ce qui peut être levé', () => {
    expect(resumeErreur(null)).toBe('aucune erreur renvoyée');
    expect(resumeErreur(undefined)).toBe('aucune erreur renvoyée');
    expect(resumeErreur('réseau')).toBe('réseau');
    expect(resumeErreur(42)).toBe('number');
    expect(resumeErreur({ statusCode: 410, body: 'Camille', endpoint: 'https://push.exemple/secret' })).toBe('[410] sans message');
    expect(resumeErreur(new Error('x'.repeat(1000))).length).toBeLessThan(320);
  });

  it('avec la pile : des fichiers, pas le message une seconde fois', () => {
    const r = resumeErreur(new TypeError('valeur "Camille Exemple"'), { pile: true });
    expect(r).toMatch(/^\[TypeError\] valeur "…"\n\s+at /);
    expect(r).not.toContain('Camille');
  });
});

describe('journaux du serveur : aucune erreur brute', () => {
  const RACINE = fileURLToPath(new URL('../..', import.meta.url));
  const fichiers = (dossier: string): string[] => fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true }).flatMap(e => {
    const rel = `${dossier}/${e.name}`;
    if (e.isDirectory()) return fichiers(rel);
    return /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [rel] : [];
  });
  const appels = (rel: string) => fs.readFileSync(path.join(RACINE, rel), 'utf8').split('\n')
    .map((texte, i) => ({ texte, ou: `${rel}:${i + 1}` })).filter(l => /console\.(log|error|warn|info)\(/.test(l.texte));

  // L'objet entier (« …, err) »), ou les champs où Postgres recopie la ligne.
  const OBJET = /,\s*(?:e|err|error|\w+(?:Err|Error|Erreur))\s*\)|\.(?:details|hint)\b/;

  it('ni objet d\'erreur entier, ni `details`, ni `hint` (api/ et Edge Functions)', () => {
    expect([...fichiers('api'), ...fichiers('supabase/functions')].flatMap(appels).filter(l => OBJET.test(l.texte)).map(l => l.ou)).toEqual([]);
  });

  it('dans api/, un message d\'erreur passe toujours par resumeErreur()', () => {
    expect(fichiers('api').flatMap(appels).filter(l => /\.message\b|String\(err?\)/.test(l.texte)).map(l => l.ou)).toEqual([]);
  });

  it('le détecteur reconnaît les formes corrigées le 30/12/2026', () => {
    for (const l of ["console.error('x', seanceId, seancePatientErr);", "console.error('x', err);", "console.error('x', insErr.code, insErr.details);"]) expect(OBJET.test(l), l).toBe(true);
    expect(OBJET.test("console.error('x', resumeErreur(err));")).toBe(false);
  });
});
