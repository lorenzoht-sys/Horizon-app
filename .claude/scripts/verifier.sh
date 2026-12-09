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
# Sortie : 0 si tout passe, 1 sinon, avec le résumé de chaque étape.
set -uo pipefail
cd "$(dirname "$0")/../.."

journal_dir="${TMPDIR:-/tmp}/horizon-verifier"
mkdir -p "$journal_dir"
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
etape "cliquet lint"       node .claude/scripts/lint-cliquet.mjs

if [ "$echec" -ne 0 ]; then
  echo "RÉSULTAT : ÉCHEC — ne pas proposer ce changement en l'état."
  exit 1
fi
echo "RÉSULTAT : tout passe."
