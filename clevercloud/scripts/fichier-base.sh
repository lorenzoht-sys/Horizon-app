#!/usr/bin/env bash
# Structure complète de la base d'Horizon en UN fichier SQL (2026-12-22, migration HDS).
#
# Pourquoi : pour créer une base vide chez Clever Cloud, il fallait rejouer toutes
# les migrations dans l'ordre, avec Node et ce dépôt. Le fichier produit ici se
# joue tel quel dans une base vide, avec psql ou n'importe quel client SQL :
# aucune commande propre à psql, une seule transaction (tout passe, ou rien).
#
# Il ne sert PAS à la bascule : transferer-base.sh copie la structure ET les
# données de la production. Il sert à créer l'environnement de recette, à lire le
# schéma, ou à vérifier que l'add-on accepte tout.
#
# Aucune donnée : --schema-only, depuis une base construite par repetition.sh.
#
# Usage : PGURI=postgresql://…base-de-repetition… clevercloud/scripts/fichier-base.sh sortie.sql
set -euo pipefail

: "${PGURI:?PGURI est obligatoire (base construite par repetition.sh)}"
SORTIE="${1:?Fichier de sortie obligatoire}"
RACINE="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export PGOPTIONS="-c default_transaction_read_only=on"

pg_dump "$PGURI" --schema=public --schema-only --no-owner > "$TMP/schema.sql"
node "$RACINE/clevercloud/scripts/nettoyer-dump.mjs" "$TMP/schema.sql" "$TMP/schema.net.sql" "$TMP/rapport.md" >&2

lire() { psql "$PGURI" -X -At -v ON_ERROR_STOP=1 -c "$1"; }
tables=$(lire "select count(*) from pg_tables where schemaname = 'public'")
regles=$(lire "select count(*) from pg_policies where schemaname = 'public'")
fonctions=$(lire "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'")
triggers=$(lire "select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal")

# Les commandes propres à psql (\if, \echo, \restrict) et les transactions
# intermédiaires sautent : le fichier entier est UNE transaction.
en_sql_pur() { sed -E '/^[[:space:]]*\\/d; /^(BEGIN|COMMIT);[[:space:]]*$/d' "$1"; }

{
  cat <<SQL
-- ============================================================================
-- Horizon : structure complète de la base, pour un PostgreSQL 17 VIDE
-- Fichier GÉNÉRÉ par clevercloud/scripts/fichier-base.sh. Ne pas modifier.
-- Contenu : $tables tables, $regles règles d'accès (RLS), $fonctions fonctions, $triggers triggers.
-- Aucune donnée, aucun secret.
-- ============================================================================
-- AVANT : trois rôles doivent exister et être accordés à l'utilisateur de la
-- base. Un superutilisateur les crée une fois (chez Clever Cloud : le support) :
--
--   CREATE ROLE anon NOLOGIN;
--   CREATE ROLE authenticated NOLOGIN;
--   CREATE ROLE service_role NOLOGIN BYPASSRLS;
--   GRANT anon, authenticated, service_role TO <utilisateur de la base>;
--
-- BYPASSRLS est souhaité, pas obligatoire : sans lui, une règle équivalente
-- réservée à service_role est posée à la fin.
--
-- INSTALLER :  psql "<adresse de la base>" -v ON_ERROR_STOP=1 -f horizon-base.sql
-- Tout se joue en une transaction : à la moindre erreur, la base reste vide.
--
-- NE JAMAIS jouer ce fichier sur le projet Supabase.
-- ============================================================================

BEGIN;

DO \$\$
DECLARE r text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'vault') THEN
    RAISE EXCEPTION 'Cette base ressemble à un projet Supabase : installation refusée.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public') THEN
    RAISE EXCEPTION 'Le schéma public contient déjà des tables : base vide exigée.';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      RAISE EXCEPTION 'Rôle % absent : voir l''en-tête de ce fichier.', r;
    END IF;
    IF NOT pg_has_role(current_user, r, 'MEMBER') THEN
      RAISE EXCEPTION 'Rôle % non accordé à % : voir l''en-tête de ce fichier.', r, current_user;
    END IF;
  END LOOP;
END \$\$;

SET LOCAL check_function_bodies = off;

-- ########## 1. Schéma auth de compatibilité ##########
SQL
  en_sql_pur "$RACINE/clevercloud/sql/01_compat_auth.sql"
  # Le contrôle ci-dessus simule un praticien connecté : on efface sa trace.
  echo "SELECT set_config('request.jwt.claims', '', true);"
  printf '\n-- ########## 2. Tables, fonctions, règles d%saccès ##########\n' "'"
  en_sql_pur "$TMP/schema.net.sql"
  printf '\nRESET search_path;\n\n-- ########## 3. Compléments ##########\n'
  en_sql_pur "$RACINE/clevercloud/sql/04_apres_restauration.sql"
  cat <<SQL

-- Repli si service_role n'a pas BYPASSRLS (même règle que 05_service_role_sans_bypassrls.sql).
DO \$\$
DECLARE t text;
BEGIN
  IF NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role') THEN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
      EXECUTE format('CREATE POLICY service_role_acces_serveur ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
    END LOOP;
  END IF;
END \$\$;

-- ########## 4. Contrôle final ##########
DO \$\$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_tables WHERE schemaname = 'public' AND rowsecurity;
  IF n <> $tables THEN RAISE EXCEPTION 'tables protégées : % au lieu de $tables', n; END IF;
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND policyname <> 'service_role_acces_serveur';
  IF n <> $regles THEN RAISE EXCEPTION 'règles d''accès : % au lieu de $regles', n; END IF;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'public';
  IF n <> $fonctions THEN RAISE EXCEPTION 'fonctions : % au lieu de $fonctions', n; END IF;
  SELECT count(*) INTO n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND NOT t.tgisinternal;
  IF n <> $triggers THEN RAISE EXCEPTION 'triggers : % au lieu de $triggers', n; END IF;
END \$\$;

COMMIT;
SQL
} > "$SORTIE"

if grep -qE '^[[:space:]]*\\' "$SORTIE"; then echo "Commande psql restée dans $SORTIE." >&2; exit 1; fi
if grep -qE '^COPY ' "$SORTIE"; then echo "Des données sont présentes dans $SORTIE." >&2; exit 1; fi
echo "$SORTIE : $tables tables, $regles règles, $fonctions fonctions, $triggers triggers, $(wc -l < "$SORTIE" | tr -d ' ') lignes."
