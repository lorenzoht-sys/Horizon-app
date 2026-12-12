// Faux client Supabase EN MÉMOIRE pour les tests de programmesV2.ts.
// Ce n'est pas un module de production : il n'est importé que par
// programmesV2.test.ts (il n'est pas nommé *.test.ts pour ne pas être pris
// pour une suite de tests).
//
// Il reproduit les clés étrangères de la base (baseline
// 20260528000000_baseline_schema_prod.sql, inchangées par les migrations
// postérieures au 2026-12-12) qui comptent pour l'enregistrement d'un
// programme :
//   programme_seances.programme_id    → programmes         ON DELETE CASCADE
//   programme_exercices.seance_id     → programme_seances  ON DELETE CASCADE
//   programme_planning.programme_id   → programmes         ON DELETE CASCADE
//   programme_planning.seance_id      → programme_seances  ON DELETE CASCADE
//   seances_patient.programme_id      → programmes         ON DELETE CASCADE
//   seances_patient.seance_id         → programme_seances  ON DELETE CASCADE
//   exercices_realises.seance_patient_id → seances_patient ON DELETE CASCADE
//   exercices_realises.exercice_id    → programme_exercices  NO ACTION
//   retours_seance.seance_id          → seances_patient    ON DELETE SET NULL
// NO ACTION est vérifié en fin d'instruction, comme Postgres : une ligne
// d'exercices_realises supprimée par une cascade de la même instruction ne
// bloque pas la suppression de son exercice.
import type { SupabaseClient } from '@supabase/supabase-js';

export type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;
type Operation = 'select' | 'insert' | 'update' | 'delete';
interface ErreurFausse { message: string; code?: string }

const TABLES = [
  'programmes', 'programme_seances', 'programme_exercices', 'programme_planning',
  'seances_patient', 'exercices_realises', 'retours_seance',
] as const;

// [table enfant, colonne, table parente, règle]
const CLES: Array<[string, string, string, 'cascade' | 'no_action' | 'set_null']> = [
  ['programme_seances', 'programme_id', 'programmes', 'cascade'],
  ['programme_exercices', 'seance_id', 'programme_seances', 'cascade'],
  ['programme_planning', 'programme_id', 'programmes', 'cascade'],
  ['programme_planning', 'seance_id', 'programme_seances', 'cascade'],
  ['seances_patient', 'programme_id', 'programmes', 'cascade'],
  ['seances_patient', 'seance_id', 'programme_seances', 'cascade'],
  ['exercices_realises', 'seance_patient_id', 'seances_patient', 'cascade'],
  ['exercices_realises', 'exercice_id', 'programme_exercices', 'no_action'],
  ['retours_seance', 'seance_id', 'seances_patient', 'set_null'],
];

function cloner(t: Tables): Tables {
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.map(l => ({ ...l }))]));
}

export class FauxBase {
  tables: Tables;
  /** Toutes les écritures, dans l'ordre : "delete programme_seances", … */
  journal: string[] = [];
  private pannes: Array<{ table: string; op: Operation }> = [];

  constructor(initial: Partial<Tables> = {}) {
    this.tables = Object.fromEntries(TABLES.map(t => [t, (initial[t] ?? []).map(l => ({ ...l }))]));
  }

  /** La prochaine opération `op` sur `table` renverra une erreur. */
  panne(table: string, op: Operation) { this.pannes.push({ table, op }); }

  get client(): SupabaseClient {
    return { from: (table: string) => new Requete(this, table) } as unknown as SupabaseClient;
  }

  ids(table: string): string[] { return this.tables[table].map(l => l.id as string); }

  /** Exécute une instruction ; renvoie l'erreur éventuelle. */
  executer(table: string, op: Operation, filtres: Array<(l: Ligne) => boolean>, valeur: unknown): { data: Ligne[] | null; error: ErreurFausse | null } {
    const i = this.pannes.findIndex(p => p.table === table && p.op === op);
    if (i >= 0) { this.pannes.splice(i, 1); return { data: null, error: { message: `panne simulée (${op} ${table})` } }; }
    const correspond = (l: Ligne) => filtres.every(f => f(l));
    if (op === 'select') return { data: this.tables[table].filter(correspond).map(l => ({ ...l })), error: null };

    this.journal.push(`${op} ${table}`);
    const avant = cloner(this.tables);
    if (op === 'insert') {
      const lignes = (Array.isArray(valeur) ? valeur : [valeur]) as Ligne[];
      this.tables[table].push(...lignes.map(l => ({ ...l })));
    } else if (op === 'update') {
      for (const l of this.tables[table]) if (correspond(l)) Object.assign(l, valeur as Ligne);
    } else {
      const cibles = this.tables[table].filter(correspond).map(l => l.id);
      this.supprimer(table, new Set(cibles));
    }
    const violation = this.violation();
    if (violation) { this.tables = avant; return { data: null, error: { message: violation, code: '23503' } }; }
    return { data: null, error: null };
  }

  private supprimer(table: string, ids: Set<unknown>) {
    if (ids.size === 0) return;
    this.tables[table] = this.tables[table].filter(l => !ids.has(l.id));
    for (const [enfant, col, parent, regle] of CLES) {
      if (parent !== table) continue;
      if (regle === 'cascade') {
        const touches = new Set(this.tables[enfant].filter(l => ids.has(l[col])).map(l => l.id));
        this.supprimer(enfant, touches);
      } else if (regle === 'set_null') {
        for (const l of this.tables[enfant]) if (ids.has(l[col])) l[col] = null;
      }
    }
  }

  /** Clé étrangère orpheline en fin d'instruction (NO ACTION, ou insertion). */
  private violation(): string | null {
    for (const [enfant, col, parent] of CLES) {
      const parents = new Set(this.tables[parent].map(l => l.id));
      for (const l of this.tables[enfant]) {
        if (l[col] != null && !parents.has(l[col])) {
          return `violates foreign key constraint "${enfant}_${col}_fkey"`;
        }
      }
    }
    return null;
  }
}

class Requete implements PromiseLike<{ data: Ligne[] | null; error: ErreurFausse | null }> {
  private op: Operation = 'select';
  private valeur: unknown;
  private filtres: Array<(l: Ligne) => boolean> = [];
  private base: FauxBase;
  private table: string;

  constructor(base: FauxBase, table: string) { this.base = base; this.table = table; }

  select() { return this; }
  order() { return this; }
  insert(v: unknown) { this.op = 'insert'; this.valeur = v; return this; }
  update(v: unknown) { this.op = 'update'; this.valeur = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(col: string, v: unknown) { this.filtres.push(l => l[col] === v); return this; }
  in(col: string, vs: unknown[]) { this.filtres.push(l => vs.includes(l[col])); return this; }

  then<R1 = { data: Ligne[] | null; error: ErreurFausse | null }, R2 = never>(
    ok?: ((v: { data: Ligne[] | null; error: ErreurFausse | null }) => R1 | PromiseLike<R1>) | null,
    ko?: ((e: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return Promise.resolve(this.base.executer(this.table, this.op, this.filtres, this.valeur)).then(ok, ko);
  }
}
