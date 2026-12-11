#!/usr/bin/env bash
# Vérification complète d'un changement, à lancer par tout agent avant de
# déclarer un travail terminé (2026-12-09, audit externe de décembre 2026).
#
# Reprend exactement ce que lance la CI (.github/workflows/ci.yml : build,
# typecheck:api, typecheck:e2e, test:unit:ci) et y ajoute deux contrôles que la
# CI n'a pas encore :
#   - le front compilé en mode strict (il passe au 2026-12-09 : il ne doit pas
#     régresser, en attendant que tsconfig.app.json l'active) ;
#   - le cliquet ESLint (aucune erreur nouvelle ou en hausse).
# Les tests e2e et le harnais RLS ne sont PAS lancés : ils visent staging
# (voir e2e/README.md), ce que les agents ne font pas.
#
# Arbre vérifié : la racine git du dossier COURANT, pas celle du dépôt qui
# contient ce script (2026-12-11, lot Q-06). Avant, le script se plaçait à côté
# de lui-même : lancé depuis le worktree d'un agent avec le script du checkout
# principal, il vérifiait le checkout principal et passait au vert sans avoir
# regardé le travail de l'agent. Hors d'un dépôt git, repli sur le dépôt qui
# contient le script. Le cliquet lint utilisé est celui rangé à côté de ce
# script (un arbre parti de main peut ne pas avoir de .claude/scripts).
#
# Sortie : 0 si tout passe, 1 sinon, avec le résumé de chaque étape.
set -uo pipefail
dossier_script="$(cd "$(dirname "$0")" && pwd)"
if ! racine="$(git rev-parse --show-toplevel 2>/dev/null)"; then
  racine="$(cd "$dossier_script/../.." && pwd)"
  echo "Pas de dépôt git dans le dossier courant : repli sur $racine"
fi
cd "$racine" || exit 1
echo "Arbre vérifié : $racine"

# Un dossier de journaux par exécution (2026-12-11, lot Q-06) : avec un dossier
# commun, deux agents lancés en parallèle dans deux worktrees écrasaient leurs
# journaux l'un l'autre (constaté le jour même sur le cliquet lint).
mkdir -p "${TMPDIR:-/tmp}/horizon-verifier"
journal_dir="$(mktemp -d "${TMPDIR:-/tmp}/horizon-verifier/XXXXXX")"
echec=0

etape() {
  local nom="$1"; shift
  local journal="$journal_dir/${nom//[^a-zA-Z0-9]/_}.log"
  if "$@" >"$journal" 2>&1; then
    echo "OK     $nom"
  else
    echo "ÉCHEC  $nom (journal : $journal)"
    tail -n 25 "$journal" | sed 's/^/       /'
    echec=1
  fi
}

etape "build"              npm run build
etape "typecheck:api"      npm run typecheck:api
etape "typecheck:e2e"      npm run typecheck:e2e
etape "test:unit:ci"       npm run test:unit:ci
etape "front en strict"    npx tsc -p tsconfig.app.json --noEmit --strict
etape "cliquet lint"       node "$dossier_script/lint-cliquet.mjs"

if [ "$echec" -ne 0 ]; then
  echo "RÉSULTAT : ÉCHEC — ne pas proposer ce changement en l'état."
  exit 1
fi
echo "RÉSULTAT : tout passe."
