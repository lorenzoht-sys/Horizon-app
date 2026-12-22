#!/usr/bin/env bash
# Vérifie une sauvegarde en la RESTAURANT dans une base jetable (2026-12-22),
# puis compare le nombre de lignes de chaque table avec celui relevé au moment
# de la sauvegarde. N'affiche que des noms de tables et des nombres.
#
# La base visée doit être sur CE poste (localhost) et vide : le script refuse
# tout autre hôte. Il ne peut donc ni viser Supabase, ni écraser une base.
# Elle contient ensuite de vraies données de santé : la supprimer aussitôt.
#
# Usage :
#   createdb horizon_verif
#   ARCHIVE=/chemin/sauvegarde-….tar.gpg CIBLE_URI=postgresql://localhost/horizon_verif \
#     scripts/sauvegarde/verifier.sh
#   dropdb horizon_verif
set -euo pipefail

: "${ARCHIVE:?ARCHIVE est obligatoire (fichier .tar.gpg)}"
: "${CIBLE_URI:?CIBLE_URI est obligatoire (base locale, vide et jetable)}"
[ -f "$ARCHIVE" ] || { echo "Archive introuvable." >&2; exit 2; }

umask 077
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
sql() { psql "$CIBLE_URI" -X -q -v ON_ERROR_STOP=1 "$@"; }

# L'hôte est lu par psql lui-même (:HOST), pas découpé dans l'adresse : une
# adresse à paramètres (?host=…) ne peut pas contourner le contrôle.
hote=$(sql -At <<'SQL'
\echo :HOST
SQL
)
case "$hote" in
  localhost|127.0.0.1|::1|/*) ;;
  *) echo "Refus : la base de vérification doit être locale (hôte lu : $hote)." >&2; exit 2 ;;
esac
deja=$(sql -At -c "select count(*) from pg_tables where schemaname in ('public', 'auth')")
if [ "$deja" != "0" ]; then
  echo "Refus : la base contient déjà $deja table(s). Base vide exigée." >&2
  exit 1
fi

echo "1/4 Déchiffrement"
# shellcheck disable=SC2086
gpg --decrypt --quiet --no-symkey-cache ${GPG_OPTIONS:-} --output "$TMP/archive.tar" "$ARCHIVE"
tar -C "$TMP" -xf "$TMP/archive.tar" public.dump comptes.dump comptages.txt

echo "2/4 Comptes des praticiens"
sql <<'SQL'
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
  END LOOP;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
-- Fonctions fournies par Supabase et citées par les règles d'accès : seule leur
-- existence compte ici, aucune requête d'utilisateur ne passe par cette base.
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'select null::uuid';
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS 'select null::text';
CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS 'select null::text';
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ select '{}'::jsonb $$;
-- Le dump recrée le schéma public.
DROP SCHEMA public;
SQL
restaurer() { pg_restore --dbname="$CIBLE_URI" --no-owner --no-privileges --exit-on-error "$@"; }
# Les triggers de auth.users appellent des fonctions de public, pas encore là :
# la clé primaire suffit aux clés étrangères du schéma public.
restaurer --section=pre-data --section=data "$TMP/comptes.dump"
sql -c "ALTER TABLE auth.users ADD PRIMARY KEY (id)"

echo "3/4 Schéma public"
restaurer "$TMP/public.dump"

echo "4/4 Comparaison des nombres de lignes"
sql -At > "$TMP/restaure.txt" <<'SQL'
select format('select %L, count(*) from public.%I', tablename, tablename)
from pg_tables where schemaname = 'public' order by tablename
\gexec
SQL
if ! diff "$TMP/comptages.txt" "$TMP/restaure.txt"; then
  echo "ÉCART entre la sauvegarde (<) et la restauration (>)." >&2
  exit 1
fi
echo "Restauration conforme : $(wc -l < "$TMP/restaure.txt" | tr -d ' ') tables, $(awk -F'|' '{ s += $2 } END { print s + 0 }' "$TMP/restaure.txt") lignes, $(sql -At -c 'select count(*) from auth.users') compte(s)."
echo "Supprimer maintenant la base de vérification (dropdb)."
