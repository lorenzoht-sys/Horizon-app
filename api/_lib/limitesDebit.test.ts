// Comportement des trois limites de débit (lot Q-8C2, 2026-12-11).
//
// Écrits AVANT la fusion des trois tables en une seule (commit précédent du
// lot) : ils figent ce qui ne doit pas bouger (seuil, fenêtre, colonnes
// écrites, filtres de lecture, échec ouvert). La fusion n'a changé que le nom
// de la table et ajouté la portée, au filtre et à la ligne écrite.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkClaudeRateLimit, recordClaudeRequest } from './rateLimit.js';
import { checkActiviteRateLimit, recordActiviteAttempt, SEUIL_PAR_DEFAUT } from './activiteRateLimit.js';
import { checkRateLimit, recordLoginAttempt } from './patientAuth.js';
import { purgerLimitesDebit, RETENTION_LIMITES_DEBIT_HEURES } from './limitesDebit.js';

const MAINTENANT = new Date('2026-12-11T10:00:00.000Z');
const ilYA = (minutes: number) => new Date(MAINTENANT.getTime() - minutes * 60_000).toISOString();

interface Appel {
  table: string;
  select?: { colonnes: string; options: unknown };
  filtres: Array<[string, string, unknown]>;
  insert?: unknown;
  delete?: unknown;
}

interface FauxBuilder extends PromiseLike<unknown> {
  select(colonnes: string, options: unknown): FauxBuilder;
  eq(col: string, val: unknown): FauxBuilder;
  gte(col: string, val: unknown): FauxBuilder;
  lt(col: string, val: unknown): FauxBuilder;
  in(col: string, val: unknown): FauxBuilder;
  delete(options: unknown): FauxBuilder;
  insert(ligne: unknown): Promise<{ error: unknown }>;
}

// Faux client : enregistre la table, les filtres et la ligne insérée ; la
// lecture renvoie `count` (ou une erreur), comme PostgREST en `head: true`.
function fauxClient(reponse: { count?: number | null; error?: { code: string; message: string } | null } = {}) {
  const appels: Appel[] = [];
  const client = {
    from(table: string) {
      const appel: Appel = { table, filtres: [] };
      appels.push(appel);
      const resultat = { count: reponse.count ?? null, error: reponse.error ?? null, data: null };
      const builder: FauxBuilder = {
        select(colonnes: string, options: unknown) { appel.select = { colonnes, options }; return builder; },
        eq(col: string, val: unknown) { appel.filtres.push(['eq', col, val]); return builder; },
        gte(col: string, val: unknown) { appel.filtres.push(['gte', col, val]); return builder; },
        lt(col: string, val: unknown) { appel.filtres.push(['lt', col, val]); return builder; },
        in(col: string, val: unknown) { appel.filtres.push(['in', col, val]); return builder; },
        delete(options: unknown) { appel.delete = options; return builder; },
        insert(ligne: unknown) { appel.insert = ligne; return Promise.resolve({ error: reponse.error ?? null }); },
        then(ok, ko) { return Promise.resolve(resultat).then(ok, ko); },
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, appels };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(MAINTENANT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('connexion patient : 5 tentatives / 15 min / IP', () => {
  it('compte les tentatives de cette IP sur les 15 dernières minutes', async () => {
    const { client, appels } = fauxClient({ count: 0 });
    await checkRateLimit(client, '1.2.3.4');
    expect(appels).toEqual([{
      table: 'limites_debit',
      select: { colonnes: 'id', options: { count: 'exact', head: true } },
      filtres: [['eq', 'portee', 'connexion_patient'], ['eq', 'ip', '1.2.3.4'], ['gte', 'created_at', ilYA(15)]],
    }]);
  });

  it('laisse passer jusqu’à 4 tentatives, bloque à 5', async () => {
    expect(await checkRateLimit(fauxClient({ count: 4 }).client, 'ip')).toBe(true);
    expect(await checkRateLimit(fauxClient({ count: 5 }).client, 'ip')).toBe(false);
    expect(await checkRateLimit(fauxClient({ count: 6 }).client, 'ip')).toBe(false);
  });

  it('échec ouvert : une lecture en erreur laisse passer', async () => {
    const { client } = fauxClient({ count: null, error: { code: 'PGRST', message: 'panne' } });
    expect(await checkRateLimit(client, 'ip')).toBe(true);
  });

  it('enregistre une tentative avec l’IP seule', async () => {
    const { client, appels } = fauxClient();
    await recordLoginAttempt(client, '1.2.3.4');
    expect(appels).toEqual([{ table: 'limites_debit', filtres: [], insert: { portee: 'connexion_patient', ip: '1.2.3.4' } }]);
  });
});

describe('assistant : 100 requêtes / 60 min / praticien', () => {
  it('compte les requêtes de ce praticien sur les 60 dernières minutes', async () => {
    const { client, appels } = fauxClient({ count: 0 });
    await checkClaudeRateLimit(client, 'praticien-1');
    expect(appels).toEqual([{
      table: 'limites_debit',
      select: { colonnes: 'id', options: { count: 'exact', head: true } },
      filtres: [['eq', 'portee', 'assistant'], ['eq', 'praticien_id', 'praticien-1'], ['gte', 'created_at', ilYA(60)]],
    }]);
  });

  it('laisse passer jusqu’à 99 requêtes, bloque à 100', async () => {
    expect(await checkClaudeRateLimit(fauxClient({ count: 99 }).client, 'p')).toBe(true);
    expect(await checkClaudeRateLimit(fauxClient({ count: 100 }).client, 'p')).toBe(false);
  });

  it('échec ouvert : une lecture en erreur laisse passer', async () => {
    const { client } = fauxClient({ count: null, error: { code: 'PGRST', message: 'panne' } });
    expect(await checkClaudeRateLimit(client, 'p')).toBe(true);
  });

  it('enregistre une requête avec le praticien seul', async () => {
    const { client, appels } = fauxClient();
    await recordClaudeRequest(client, 'praticien-1');
    expect(appels).toEqual([{ table: 'limites_debit', filtres: [], insert: { portee: 'assistant', praticien_id: 'praticien-1' } }]);
  });
});

describe('activité patient : 10 actions / 10 min / participant / type', () => {
  it('seuil par défaut inchangé', () => {
    expect(SEUIL_PAR_DEFAUT).toEqual({ max: 10, fenetreMinutes: 10 });
  });

  it('compte les actions de ce participant et de ce type sur la fenêtre', async () => {
    const { client, appels } = fauxClient({ count: 0 });
    await checkActiviteRateLimit(client, 'participant-1', 'absence');
    expect(appels).toEqual([{
      table: 'limites_debit',
      select: { colonnes: 'id', options: { count: 'exact', head: true } },
      filtres: [['eq', 'portee', 'activite_patient'], ['eq', 'participant_id', 'participant-1'], ['eq', 'type', 'absence'], ['gte', 'created_at', ilYA(10)]],
    }]);
  });

  it('un seuil fourni remplace le défaut (fenêtre comprise)', async () => {
    const { client, appels } = fauxClient({ count: 2 });
    expect(await checkActiviteRateLimit(client, 'p', 't', { max: 3, fenetreMinutes: 30 })).toBe(true);
    expect(appels[0].filtres.at(-1)).toEqual(['gte', 'created_at', ilYA(30)]);
    expect(await checkActiviteRateLimit(fauxClient({ count: 3 }).client, 'p', 't', { max: 3, fenetreMinutes: 30 })).toBe(false);
  });

  it('laisse passer jusqu’à 9 actions, bloque à 10', async () => {
    expect(await checkActiviteRateLimit(fauxClient({ count: 9 }).client, 'p', 't')).toBe(true);
    expect(await checkActiviteRateLimit(fauxClient({ count: 10 }).client, 'p', 't')).toBe(false);
  });

  it('échec ouvert mais journalisé', async () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fauxClient({ count: null, error: { code: 'PGRST205', message: 'cache' } });
    expect(await checkActiviteRateLimit(client, 'p', 't')).toBe(true);
    expect(erreur).toHaveBeenCalledWith('[activiteRateLimit] lecture impossible, échec ouvert :', 'PGRST205', 'cache');
  });

  it('enregistre une action avec le participant et le type', async () => {
    const { client, appels } = fauxClient();
    await recordActiviteAttempt(client, 'participant-1', 'absence');
    expect(appels).toEqual([{ table: 'limites_debit', filtres: [], insert: { portee: 'activite_patient', participant_id: 'participant-1', type: 'absence' } }]);
  });

  it('une écriture en erreur est journalisée, sans lever', async () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fauxClient({ error: { code: '42501', message: 'refus' } });
    await expect(recordActiviteAttempt(client, 'p', 't')).resolves.toBeUndefined();
    expect(erreur).toHaveBeenCalledWith('[activiteRateLimit] écriture impossible :', '42501', 'refus');
  });
});

describe('purge des limites de débit (cron horaire)', () => {
  it('un seul DELETE filtré par portée ET par date, plus d’un jour', async () => {
    const { client, appels } = fauxClient({ count: 7 });
    const resultat = await purgerLimitesDebit(client, MAINTENANT);
    expect(appels).toEqual([{
      table: 'limites_debit',
      delete: { count: 'exact' },
      filtres: [
        ['in', 'portee', ['connexion_patient', 'assistant', 'activite_patient']],
        ['lt', 'created_at', ilYA(24 * 60)],
      ],
    }]);
    expect(resultat).toEqual({ supprimees: 7, avant: ilYA(24 * 60) });
  });

  it('ne purge jamais une ligne encore comptée : la rétention dépasse la plus longue fenêtre (60 min)', () => {
    expect(RETENTION_LIMITES_DEBIT_HEURES * 60).toBeGreaterThan(Math.max(15, 60, SEUIL_PAR_DEFAUT.fenetreMinutes));
  });

  it('une erreur de purge lève (tâche du cron en échec, pas un succès muet)', async () => {
    const { client } = fauxClient({ error: { code: '42501', message: 'refus' } });
    await expect(purgerLimitesDebit(client, MAINTENANT)).rejects.toThrow('42501 refus');
  });
});

describe('câblage', () => {
  const racineApi = resolve(dirname(fileURLToPath(import.meta.url)), '..');

  it('le cron horaire purge à CHAQUE exécution (pas dans une fenêtre quotidienne)', () => {
    const source = readFileSync(join(racineApi, 'cron', 'rappels.ts'), 'utf-8');
    const taches = source.slice(source.indexOf('const taches: Tache[] = ['), source.indexOf('if (doitRenouvelerMaintenant(maintenant))'));
    expect(taches).toMatch(/\{ nom: 'purge_limites_debit', executer: \(\) => purgerLimitesDebit\(supabase, maintenant\) \}/);
  });

  // L'étape B supprime ces tables : un code qui les viserait encore échouerait en production, et
  // les limiteurs, en échec ouvert, laisseraient alors tout passer sans bruit.
  it('aucun code de api/ ne vise plus les trois anciennes tables', () => {
    const fichiers = (readdirSync(racineApi, { recursive: true }) as string[])
      .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.includes('node_modules'));
    expect(fichiers.length).toBeGreaterThan(20);
    const fautifs = fichiers.filter(f =>
      /from\(\s*['"](patient_login_attempts|claude_rate_limit|patient_activite_rate_limit)['"]/.test(readFileSync(join(racineApi, f), 'utf-8')));
    expect(fautifs).toEqual([]);
  });
});
