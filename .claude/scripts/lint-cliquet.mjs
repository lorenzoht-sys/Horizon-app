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

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const racine = resolve(dirname(new URL(import.meta.url).pathname), '..', '..');
const fichierRef = resolve(racine, '.claude/qualite/lint-reference.json');
const mode = process.argv[2] ?? '';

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
