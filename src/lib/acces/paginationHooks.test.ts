// Garde-fou Q-61 (2026-12-18) : PostgREST plafonne chaque réponse à 1000 lignes
// et taisait le reste. Les hooks ne sont pas exécutables ici (Vitest node) :
// on vérifie dans leur source que chaque lecture de liste passe par
// `lireToutesLesPages` (dont la boucle est testée dans pagination.test.ts),
// avec `.range(...)`, des critères de tri attendus (même premier critère
// qu'avant, puis départage stable finissant par `id`).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HOOKS = fileURLToPath(new URL('../../hooks/', import.meta.url));

interface ListeAttendue {
  hook: string;
  table: string;
  /** Suite exacte des `.order(...)` : le premier critère est celui d'avant Q-61. */
  ordres: string[];
}

const ID = "'id', { ascending: true }";
// `created_at` départage dans le sens du premier critère ; là où il est nullable
// (seances, evenements_agenda, contrats), `nullsFirst: false` est explicite.
const LISTES: ListeAttendue[] = [
  { hook: 'useAgenda.ts', table: 'seances',
    ordres: ["'date', { ascending: true }", "'created_at', { ascending: true, nullsFirst: false }", ID] },
  { hook: 'useContrats.ts', table: 'contrats',
    ordres: ["'date_creation', { ascending: false }", "'created_at', { ascending: false, nullsFirst: false }", ID] },
  { hook: 'useEvenementsAgenda.ts', table: 'evenements_agenda',
    ordres: ["'date', { ascending: true }", "'created_at', { ascending: true, nullsFirst: false }", ID] },
  { hook: 'useParticipants.ts', table: 'participants', ordres: ["'created_at', { ascending: false }", ID] },
  { hook: 'useCoursCollectifs.ts', table: 'cours_collectifs',
    ordres: ["'date', { ascending: false }", "'created_at', { ascending: false }", ID] },
  // Lue sans tri avant Q-61 (ordre d'inscription), affichée telle quelle.
  { hook: 'useCoursCollectifs.ts', table: 'participations_cours_collectifs',
    ordres: ["'created_at', { ascending: true }", ID] },
];

// Normalise un argument de `.order(...)` : guillemets et espaces indifférents.
const normaliser = (o: string) => o.replace(/["`]/g, "'").replace(/\s+/g, '');

// Code sans commentaires, espaces normalisés.
function code(hook: string): string {
  return fs.readFileSync(HOOKS + hook, 'utf8')
    .split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join(' ')
    .replace(/\s+/g, ' ');
}

// Corps de chaque appel `lireToutesLesPages((de, a) => ...)`, parenthèses équilibrées.
function appelsPagines(source: string): string[] {
  const appels: string[] = [];
  const marque = 'lireToutesLesPages(';
  for (let i = source.indexOf(marque); i !== -1; i = source.indexOf(marque, i + 1)) {
    let profondeur = 0;
    let j = i + marque.length - 1;
    for (; j < source.length; j++) {
      if (source[j] === '(') profondeur++;
      else if (source[j] === ')' && --profondeur === 0) break;
    }
    appels.push(source.slice(i, j + 1));
  }
  return appels;
}

describe('Q-61 : lectures de liste paginées dans les hooks', () => {
  for (const { hook, table, ordres: ordresAttendus } of LISTES) {
    it(`${hook} lit « ${table} » par lireToutesLesPages, ordre total et stable`, () => {
      const source = code(hook);
      expect(source).toMatch(/import \{ lireToutesLesPages \} from '\.\.\/lib\/acces\/pagination';/);
      const appel = appelsPagines(source).find(a => a.includes(`.from('${table}')`));
      expect(appel, `aucune lecture paginée de ${table}`).toBeDefined();
      const ordres = [...(appel ?? '').matchAll(/\.order\(([^)]*)\)/g)].map(m => normaliser(m[1]));
      expect(ordres).toEqual(ordresAttendus.map(normaliser));
      // La page demandée est celle que fournit le helper : `(x, y) => … .range(x, y)`.
      const params = /^lireToutesLesPages\(\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*=>/.exec(appel ?? '');
      expect(params, 'appel sans paramètres de page').not.toBeNull();
      const [, de, a] = params ?? [];
      expect(appel).toMatch(new RegExp(`\\.range\\(\\s*${de}\\s*,\\s*${a}\\s*\\)\\s*,?\\s*\\)$`));
      // Aucune lecture non paginée de la même table ne subsiste à côté.
      const lecture = new RegExp(`\\.from\\('${table}'\\) ?\\.select\\(`, 'g');
      const lectures = (source.match(lecture) ?? []).length;
      const lecturesPaginees = appelsPagines(source).filter(a => new RegExp(lecture.source).test(a)).length;
      expect(lectures).toBe(lecturesPaginees);
    });
  }
});
