// Garde-fou Q-61 (2026-12-18) : PostgREST plafonne chaque réponse à 1000 lignes
// et taisait le reste. Les hooks ne sont pas exécutables ici (Vitest node) :
// on vérifie dans leur source que chaque lecture de liste passe par
// `lireToutesLesPages` (dont la boucle est testée dans pagination.test.ts),
// avec `.range(de, a)`, un départage `.order('id')` pour des pages stables, et
// le même premier critère de tri qu'avant (aucun tri visible ne change).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HOOKS = fileURLToPath(new URL('../../hooks/', import.meta.url));

interface ListeAttendue {
  hook: string;
  table: string;
  /** Premier `.order(...)` d'avant Q-61, à l'identique ; null s'il n'y en avait pas. */
  premierOrdre: string | null;
}

const LISTES: ListeAttendue[] = [
  { hook: 'useAgenda.ts', table: 'seances', premierOrdre: "'date', { ascending: true }" },
  { hook: 'useContrats.ts', table: 'contrats', premierOrdre: "'date_creation', { ascending: false }" },
  { hook: 'useEvenementsAgenda.ts', table: 'evenements_agenda', premierOrdre: "'date', { ascending: true }" },
  { hook: 'useParticipants.ts', table: 'participants', premierOrdre: "'created_at', { ascending: false }" },
  { hook: 'useCoursCollectifs.ts', table: 'cours_collectifs', premierOrdre: "'date', { ascending: false }" },
  { hook: 'useCoursCollectifs.ts', table: 'participations_cours_collectifs', premierOrdre: null },
];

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
  for (const { hook, table, premierOrdre } of LISTES) {
    it(`${hook} lit « ${table} » par lireToutesLesPages, ordre total et stable`, () => {
      const source = code(hook);
      expect(source).toMatch(/import \{ lireToutesLesPages \} from '\.\.\/lib\/acces\/pagination';/);
      const appel = appelsPagines(source).find(a => a.includes(`.from('${table}')`));
      expect(appel, `aucune lecture paginée de ${table}`).toBeDefined();
      const ordres = [...(appel ?? '').matchAll(/\.order\(([^)]*)\)/g)].map(m => m[1].trim());
      const attendus = [...(premierOrdre ? [premierOrdre] : []), "'id', { ascending: true }"];
      expect(ordres).toEqual(attendus);
      expect(appel).toMatch(/\.range\(de, a\)\)$/);
      // Aucune lecture non paginée de la même table ne subsiste à côté.
      const lecture = new RegExp(`\\.from\\('${table}'\\) ?\\.select\\(`, 'g');
      const lectures = (source.match(lecture) ?? []).length;
      const lecturesPaginees = appelsPagines(source).filter(a => new RegExp(lecture.source).test(a)).length;
      expect(lectures).toBe(lecturesPaginees);
    });
  }
});
