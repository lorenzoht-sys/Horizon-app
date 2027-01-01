#!/usr/bin/env bash
# Première étape sur la base neuve de Clever Cloud (2027-01-01) : les trois rôles qu'attend Horizon,
# et le schéma vide des comptes.
#
# Essaie de les créer avec l'utilisateur de l'add-on. Si la base le refuse, le script le dit et donne le message à
# envoyer au support : rien n'est abîmé, on relance après leur réponse. Ne touche à aucune table. Rejouable.
#
# Usage :  CIBLE_URI=postgresql://…clever-cloud…  clevercloud/scripts/preparer-base.sh
set -euo pipefail
: "${CIBLE_URI:?CIBLE_URI est obligatoire (base Clever Cloud)}"
sql() { psql "$CIBLE_URI" -X -q -v ON_ERROR_STOP=1 "$@"; }

version=$(sql -At -c "show server_version_num")
if [ "$version" -lt 170000 ] && [ "${VERSION_ANCIENNE:-}" != "1" ]; then
  echo "Cette base est en PostgreSQL $((version / 10000)). Il faut la version 17 : elle se choisit à la création de l'add-on." >&2
  exit 1
fi

manque=0
for role in anon authenticated service_role; do
  sql -c "do \$role\$ begin if not exists (select 1 from pg_roles where rolname = '$role') then create role $role nologin; end if; end \$role\$" 2>/dev/null || true
  # Créer un rôle ne suffit pas toujours pour pouvoir l'endosser (PostgreSQL 16 et suivants).
  sql -c "grant $role to current_user" 2>/dev/null || true
  if [ "$(sql -At -c "select coalesce((select pg_has_role(current_user, oid, 'SET') from pg_roles where rolname = '$role'), false)")" = "t" ]; then
    echo "  $role : prêt"
  else
    echo "  $role : manquant"; manque=1
  fi
done
if [ "$manque" = "0" ]; then
  # Le moteur de connexion y crée ses tables au premier démarrage ; il ne crée pas le schéma lui-même.
  sql -c "set client_min_messages = warning" -c "create schema if not exists auth"
  echo "La base est prête pour la suite."
  exit 0
fi

cat >&2 <<'TEXTE'

La base refuse la création de ces rôles. Message à envoyer au support Clever Cloud :

  Bonjour, sur notre add-on PostgreSQL (zone HDS), pouvez-vous créer les rôles sans connexion « anon »,
  « authenticated » et « service_role », puis les accorder à l'utilisateur de l'add-on
  (GRANT anon, authenticated, service_role TO <utilisateur>) ? Nous n'avons besoin d'aucun autre droit.

Relancer ce script après leur réponse.
TEXTE
exit 1
