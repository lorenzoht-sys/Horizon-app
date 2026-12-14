#!/usr/bin/env node
// Garde-fou des agents Claude Code (hook PreToolUse), ajouté le 2026-12-09 à la
// suite de l'audit externe de décembre 2026.
//
// Pourquoi un hook et pas seulement des consignes : une consigne dans un prompt
// peut être oubliée, mal lue ou contredite par un texte trouvé dans le dépôt ;
// le hook est exécuté par Claude Code avant chaque appel d'outil, quel que soit
// l'agent. Il traduit les règles de CLAUDE.md qui protègent la production
// (« aucune migration appliquée, aucun merge, aucune écriture en masse sans
// accord explicite ») en refus mécaniques.
//
// Ce qu'il refuse (sortie 2 = l'appel est bloqué, le message est montré à Claude) :
//   - tout accès à l'API de gestion Supabase et toute commande Supabase qui écrit
//     (db push/reset, link, functions deploy, secrets, migration repair) ou psql ;
//   - les pushs vers main, les pushs forcés, les merges de PR via l'API GitHub ;
//   - les déploiements Vercel et les publications npm ;
//   - la modification d'une migration DÉJÀ présente dans supabase/migrations/
//     (une migration commitée est immuable : on en ajoute une nouvelle) et de
//     supabase/migrations_archive/ ;
//   - l'écriture de fichiers .env (secrets).
//
// Il ne remplace pas le jugement humain : un refus se lève en le demandant à
// l'utilisateur, jamais en reformulant la commande pour passer à côté.

import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const entree = JSON.parse(readFileSync(0, 'utf8') || '{}');
const outil = entree.tool_name ?? '';
const params = entree.tool_input ?? {};
const racine = process.env.CLAUDE_PROJECT_DIR ?? entree.cwd ?? process.cwd();

function refuser(raison) {
  process.stderr.write(
    `Refusé par le garde-fou du projet (.claude/hooks/garde-fou.mjs) : ${raison}\n` +
      "Ne contourne pas ce refus. Si l'action est vraiment nécessaire, arrête-toi et demande-la à l'utilisateur.\n",
  );
  process.exit(2);
}

if (outil === 'Bash') {
  const cmd = String(params.command ?? '');
  const regles = [
    [/api\.supabase\.com/i, "accès à l'API de gestion Supabase (production et staging)"],
    [/\bsupabase\s+(db\s+(push|reset|dump)|link|functions\s+deploy|secrets|migration\s+(repair|up|squash)|projects)/i, 'commande Supabase qui touche un projet hébergé'],
    [/\bpsql\b|\bpg_dump\b/i, 'connexion directe à une base PostgreSQL'],
    [/\.supabase\.co\b/i, "appel direct à un projet Supabase hébergé"],
    [/\bgit\s+push\b[^\n]*(\s|:|\/)(main|master)\b/i, 'push vers main (production)'],
    [/\bgit\s+push\b[^\n]*(\s-f\b|--force)/i, 'push forcé'],
    [/\bgit\s+(merge|rebase)\b[^\n]*\b(origin\/)?main\b[^\n]*&&[^\n]*git\s+push/i, 'fusion dans main puis push'],
    [/gh\s+api\b[^\n]*(\/merge\b|auto_merge|\/merges\b)/i, 'fusion de PR via GitHub'],
    [/\bvercel\b[^\n]*\b(deploy|--prod|promote|env\s+(add|rm))/i, 'déploiement ou variables Vercel'],
    [/\bnpm\s+publish\b/i, 'publication npm'],
    [/\brm\s+-[a-z]*r[a-z]*f?[a-z]*\s+(\/|~|\.\s*$|\.\/?\s*$)/i, 'suppression récursive de la racine'],
  ];
  for (const [motif, raison] of regles) {
    if (motif.test(cmd)) refuser(raison);
  }
}

if (outil === 'Write' || outil === 'Edit' || outil === 'MultiEdit' || outil === 'NotebookEdit') {
  const chemin = String(params.file_path ?? params.notebook_path ?? '');
  if (chemin) {
    const rel = relative(racine, resolve(racine, chemin)).replaceAll('\\', '/');
    if (/(^|\/)\.env($|\.)/.test(rel) && !rel.endsWith('.env.example')) {
      refuser(`écriture d'un fichier de secrets (${rel})`);
    }
    if (rel.startsWith('supabase/migrations_archive/')) {
      refuser('modification des migrations archivées');
    }
    if (/^supabase\/migrations\/[^/]+\.sql$/.test(rel) && existsSync(resolve(racine, rel))) {
      refuser(
        `modification d'une migration existante (${rel}) : une migration commitée est immuable, crée-en une nouvelle (voir docs/SCHEMA.md)`,
      );
    }
  }
}

process.exit(0);
