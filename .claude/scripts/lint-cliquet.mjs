#!/usr/bin/env node
// Cliquet ESLint (2026-12-09, audit externe de décembre 2026).
//
// `npm run lint` relève 213 erreurs préexistantes au 2026-12-09 et n'est pas
// dans la CI : impossible de l'exiger « vert » du jour au lendemain. Le cliquet
// fige le compte d'erreurs PAR FICHIER et PAR RÈGLE dans
// .claude/qualite/lint-reference.json, puis refuse toute hausse. Il compare un
// ensemble exact dans les deux sens (docs/REGLES.md, règle de méthode) :
//   - un couple (fichier, règle) au-dessus de la référence, ou absent de la
//     référence → échec ;
//   - un couple redescendu sous la référence → signalé, pour resserrer la
//     référence avec --resserrer (jamais pour la relâcher).
//
// Usage :
//   node .claude/scripts/lint-cliquet.mjs              contrôle
//   node .claude/scripts/lint-cliquet.mjs --resserrer  abaisse la référence aux comptes actuels
//                                                      (refusé si un compte a monté)
//   node .claude/scripts/lint-cliquet.mjs --initialiser crée la référence (première fois seulement)
//
// Arbre contrôlé (2026-12-11, lot Q-06) : la racine git du dossier COURANT, et
// non celle du dépôt qui contient ce script. Lancé depuis le worktree d'un
// agent avec le script du checkout principal, il lintait le checkout principal.
// Hors d'un dépôt git, repli sur le dépôt qui contient le script. La référence
// est celle de l'arbre contrôlé ; s'il n'en a pas (branche partie de main, sans
// .claude/), celle rangée à côté du script sert, et la sortie le dit. Dans ce
// cas --resserrer est refusé : il réécrirait la référence d'un autre arbre.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dossierScript = dirname(fileURLToPath(import.meta.url));

function racineGitCourante() {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

const racineGit = racineGitCourante();
const racine = racineGit ?? resolve(dossierScript, '..', '..');
if (!racineGit) console.log(`Pas de dépôt git dans le dossier courant : repli sur ${racine}`);
const refArbre = resolve(racine, '.claude/qualite/lint-reference.json');
const refScript = resolve(dossierScript, '..', 'qualite/lint-reference.json');
const mode = process.argv[2] ?? '';
const refEmpruntee = mode !== '--initialiser' && !existsSync(refArbre) && existsSync(refScript);
const fichierRef = refEmpruntee ? refScript : refArbre;

console.log(`Arbre contrôlé : ${racine}`);
if (refEmpruntee) {
  console.log(`Pas de référence lint dans cet arbre : utilisation de celle à côté du script (${refScript}).`);
  if (mode === '--resserrer') {
    console.error('--resserrer refusé : la référence appartient à un autre arbre.');
    process.exit(1);
  }
}

function compterActuel() {
  let sortie;
  try {
    sortie = execFileSync('npx', ['eslint', '.', '-f', 'json'], {
      cwd: racine,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  } catch (e) {
    // ESLint sort en 1 quand il trouve des erreurs : la sortie JSON reste valable.
    if (e.status === 1 && e.stdout) sortie = e.stdout;
    else throw e;
  }
  const comptes = {};
  for (const f of JSON.parse(sortie)) {
    for (const m of f.messages) {
      if (m.severity !== 2) continue;
      const cle = `${relative(racine, f.filePath).replaceAll('\\', '/')} :: ${m.ruleId ?? 'analyse'}`;
      comptes[cle] = (comptes[cle] ?? 0) + 1;
    }
  }
  return comptes;
}

function trier(o) {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
}

const actuel = compterActuel();
const total = (o) => Object.values(o).reduce((s, n) => s + n, 0);

if (mode === '--initialiser') {
  if (existsSync(fichierRef)) {
    console.error('La référence existe déjà : utilise --resserrer.');
    process.exit(1);
  }
  mkdirSync(dirname(fichierRef), { recursive: true });
  writeFileSync(fichierRef, JSON.stringify(trier(actuel), null, 2) + '\n');
  console.log(`Référence créée : ${total(actuel)} erreurs.`);
  process.exit(0);
}

const reference = JSON.parse(readFileSync(fichierRef, 'utf8'));
const hausses = [];
const baisses = [];
for (const cle of new Set([...Object.keys(reference), ...Object.keys(actuel)])) {
  const avant = reference[cle] ?? 0;
  const apres = actuel[cle] ?? 0;
  if (apres > avant) hausses.push(`  + ${cle} : ${avant} → ${apres}`);
  if (apres < avant) baisses.push(`  - ${cle} : ${avant} → ${apres}`);
}

console.log(`Lint : ${total(actuel)} erreurs (référence ${total(reference)}).`);
if (baisses.length) console.log(`En baisse (${baisses.length}) :\n${baisses.join('\n')}`);
if (hausses.length) {
  console.error(`ÉCHEC — erreurs de lint nouvelles ou en hausse (${hausses.length}) :\n${hausses.join('\n')}`);
  process.exit(1);
}

if (mode === '--resserrer') {
  writeFileSync(fichierRef, JSON.stringify(trier(actuel), null, 2) + '\n');
  console.log('Référence resserrée aux comptes actuels.');
} else if (baisses.length) {
  console.log('Pense à resserrer la référence : node .claude/scripts/lint-cliquet.mjs --resserrer');
}
