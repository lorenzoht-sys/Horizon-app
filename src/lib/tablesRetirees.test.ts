import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

// Tables supprimées par une migration de nettoyage : plus aucun code ne doit les lire ni les écrire.
// Après le DROP, un `.from('…')` oublié ne casse ni le build ni le typage (le client Supabase n'est
// pas typé par table) : l'erreur n'apparaîtrait qu'à l'exécution, en production. Ce test la rend
// visible en CI.
//
// - notes_seances, templates_structure : lot 3 du nettoyage (20261202100000, 2026-12-02).
// - factures_suivi : ancienne ébauche de facturation, masquée le 2026-10-05 puis retirée le
//   2026-12-11 (audit du jour, 20261211110000) ; la facturation réelle passe par `factures`.
const TABLES_RETIREES = ['notes_seances', 'templates_structure', 'factures_suivi'];

const racine = fileURLToPath(new URL('../..', import.meta.url));
const DOSSIERS = ['src', 'api', 'supabase/functions', 'clevercloud/serveur'];

function fichiersCode(dossier: string): string[] {
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier).flatMap(nom => {
    if (nom === 'node_modules' || nom.startsWith('.')) return [];
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiersCode(chemin);
    return /\.(ts|tsx|js|mjs)$/.test(nom) && !/\.test\.tsx?$/.test(nom) ? [chemin] : [];
  });
}

describe('Tables retirées : plus aucun accès dans le code', () => {
  const fichiers = DOSSIERS.flatMap(d => fichiersCode(join(racine, d)));

  it('le parcours trouve bien le code (garde contre un test vide)', () => {
    expect(fichiers.some(f => f.endsWith(join('src', 'pages', 'StatsPage.tsx')))).toBe(true);
  });

  for (const table of TABLES_RETIREES) {
    it(`aucun .from('${table}')`, () => {
      const motif = new RegExp(`\\.from\\(\\s*['"\`]${table}['"\`]\\s*\\)`);
      const fautifs = fichiers
        .filter(f => motif.test(readFileSync(f, 'utf-8')))
        .map(f => relative(racine, f));
      expect(fautifs).toEqual([]);
    });
  }
});
