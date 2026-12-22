// Garde du périmètre (2026-12-22) : aucune liste du dossier ne se lit sans dire à qui elle appartient.
// Le pourquoi est en tête de mesDonnees.ts. Une lecture est acceptée si elle vise des lignes précises
// (`.eq('…_id', …)`, `.in('…_id', …)`), praticien compris, ou si elle porte `lignesDe(…)`.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lignesDe } from './mesDonnees';

const SRC = fileURLToPath(new URL('../..', import.meta.url));

// Tables personnelles au praticien : leur règle d'accès est `praticien_id = auth.uid()` et le resterait dans une
// équipe (docs/archive/CONCEPTION_MODE_ORGANISATION.md, § 2.2). Y ajouter une table est une décision, pas un
// moyen de faire passer ce test.
const TABLES_PERSONNELLES = new Set([
  'assistant_logs', 'ca_externe', 'categories_seance', 'dossier_exercice_membres', 'dossiers_exercices',
  'evenements_agenda', 'exercices_personnalises', 'indisponibilites', 'programmes_modeles', 'rappel_preferences',
  'zones_geographiques',
]);
// Catalogue commun à tous les praticiens (règle de lecture `true`).
const TABLES_COMMUNES = new Set(['tm6_variantes']);

const VISE_DES_LIGNES = /\.(eq|in)\(\s*['"`](id|(\w+\.)?\w+_id)['"`]/;

/** Lectures `.from('table').select(…)…` d'un fichier, chaînes multi-lignes comprises. */
function lectures(code: string): { table: string; requete: string }[] {
  const sansCommentaires = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  const trouvees: { table: string; requete: string }[] = [];
  for (const m of sansCommentaires.matchAll(/\.from\(\s*['"`](\w+)['"`]\s*\)/g)) {
    let i = m.index + m[0].length;
    const debut = i;
    for (let profondeur = 0; i < sansCommentaires.length; i++) {
      const c = sansCommentaires[i];
      if ('([{'.includes(c)) profondeur++;
      else if (')]}'.includes(c)) { if (--profondeur < 0) break; }
      else if ((c === ';' || c === ',') && profondeur === 0) break;
    }
    const requete = sansCommentaires.slice(debut, i).replace(/\s+/g, ' ').trim();
    if (requete.startsWith('.select')) trouvees.push({ table: m[1], requete });
  }
  return trouvees;
}

const sansPerimetre = ({ table, requete }: { table: string; requete: string }) =>
  !TABLES_PERSONNELLES.has(table) && !TABLES_COMMUNES.has(table)
  && !VISE_DES_LIGNES.test(requete) && !requete.includes('.or(lignesDe(');

function fichiers(dossier: string): string[] {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) return fichiers(p);
    return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

describe('périmètre des lectures', () => {
  it('aucune liste du dossier n’est lue sans praticien', () => {
    const fautives = fichiers(SRC).flatMap(f => lectures(fs.readFileSync(f, 'utf8'))
      .filter(sansPerimetre)
      .map(l => `${path.relative(SRC, f)} : ${l.table} ${l.requete.slice(0, 80)}`));
    expect(fautives.join('\n'), 'lire cette liste par src/lib/acces/mesDonnees.ts').toBe('');
  });

  it('la garde reconnaît une liste sans périmètre, et laisse passer le reste', () => {
    const verdict = (code: string) => lectures(code).filter(sansPerimetre).map(l => l.table);
    expect(verdict("supabase.from('seances')\n  .select('*')\n  .order('date')")).toEqual(['seances']);
    expect(verdict("supabase.from('seances').select('*').eq('statut', 'planifiee')")).toEqual(['seances']);
    expect(verdict("supabase.from('seances').select('*').eq('participant_id', id)")).toEqual([]);
    expect(verdict("supabase.from('contrats').select('*').or(lignesDe(moi)).range(0, 9)")).toEqual([]);
    expect(verdict("supabase.from('zones_geographiques').select('*')")).toEqual([]);
    expect(verdict("supabase.from('seances').insert(ligne).select('id')")).toEqual([]);
  });

  it('garde les lignes sans praticien, visibles par leur bénéficiaire', () => {
    expect(lignesDe('abc')).toBe('praticien_id.eq.abc,praticien_id.is.null');
  });
});
