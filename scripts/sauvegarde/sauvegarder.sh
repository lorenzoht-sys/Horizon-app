#!/usr/bin/env bash
# Sauvegarde chiffrée de la base d'Horizon, hors de Supabase (2026-12-22).
#
# Pourquoi : le relevé du 2026-10-05 (docs/SCHEMA.md, §7) montrait une liste de
# sauvegardes vide et pas de PITR en production. Ce script ne remplace pas les
# sauvegardes de l'hébergeur : il donne une copie qui survit à la perte du
# projet Supabase lui-même.
#
# Ce que contient l'archive (UN fichier chiffré, sauvegarde-AAAAMMJJ-HHMMSS.tar.gpg) :
#   public.dump    schéma public complet (structure et données) ;
#   comptes.dump   auth.users et auth.identities, empreintes de mots de passe
#                  comprises : sans elles, chaque praticien devrait recréer son accès ;
#   comptages.txt  nombre de lignes par table, pour contrôler une restauration.
# NON inclus : les PDF de factures (Supabase Storage), voir README.md.
#
# Sûretés :
#   - la base n'est que LUE (transactions en lecture seule) ;
#   - les fichiers en clair n'existent que dans un dossier temporaire à accès
#     restreint, effacé à la fin même en cas d'erreur ;
#   - l'archive est refusée DANS le dépôt git, qui est public ;
#   - la phrase secrète est demandée par gpg, jamais passée en argument.
#
# Usage (sur le poste de Lorenzo, jamais dans une conversation ni en CI) :
#   SOURCE_URI=postgresql://… DOSSIER=/chemin/hors/depot scripts/sauvegarde/sauvegarder.sh
# Pour ne pas laisser l'adresse dans l'historique du terminal, voir README.md.
set -euo pipefail

: "${SOURCE_URI:?SOURCE_URI est obligatoire (base à sauvegarder, lue seulement)}"
: "${DOSSIER:?DOSSIER est obligatoire (dossier de destination, hors du dépôt)}"
for outil in pg_dump psql gpg tar; do
  command -v "$outil" >/dev/null || { echo "Outil manquant : $outil (voir scripts/sauvegarde/README.md)." >&2; exit 2; }
done

RACINE="$(cd "$(dirname "$0")/../.." && pwd -P)"
[ -d "$DOSSIER" ] || { echo "Le dossier $DOSSIER n'existe pas." >&2; exit 2; }
DOSSIER="$(cd "$DOSSIER" && pwd -P)"
case "$DOSSIER/" in
  "$RACINE"/*) echo "Refus : destination dans le dépôt, qui est public." >&2; exit 2 ;;
esac

umask 077
TMP="$(mktemp -d)"
FINAL="$DOSSIER/sauvegarde-$(date +%Y%m%d-%H%M%S).tar.gpg"
trap 'rm -rf "$TMP"; rm -f "$FINAL.partiel"' EXIT
export PGOPTIONS="-c default_transaction_read_only=on"

v_source=$(psql "$SOURCE_URI" -X -At -v ON_ERROR_STOP=1 -c "show server_version_num")
v_outil=$(pg_dump --version | sed -E 's/^[^0-9]*([0-9]+).*/\1/')
if [ "$v_outil" -lt "$((v_source / 10000))" ]; then
  echo "Refus : pg_dump $v_outil est plus ancien que le serveur ($((v_source / 10000)))." >&2
  exit 1
fi

echo "1/4 Schéma public"
pg_dump "$SOURCE_URI" --format=custom --no-owner --schema=public --file="$TMP/public.dump"

echo "2/4 Comptes des praticiens"
tables=(--table=auth.users)
if [ "$(psql "$SOURCE_URI" -X -At -c "select to_regclass('auth.identities') is not null")" = "t" ]; then
  tables+=(--table=auth.identities)
fi
pg_dump "$SOURCE_URI" --format=custom --no-owner "${tables[@]}" --file="$TMP/comptes.dump"

echo "3/4 Comptages"
# Relevés sur la base juste après la copie : une écriture entre les deux peut
# donner un écart d'une ligne. Lancer la sauvegarde hors des heures de travail.
psql "$SOURCE_URI" -X -q -At -v ON_ERROR_STOP=1 > "$TMP/comptages.txt" <<'SQL'
select format('select %L, count(*) from public.%I', tablename, tablename)
from pg_tables where schemaname = 'public' order by tablename
\gexec
SQL
# Une base vide ou une mauvaise adresse ne doit pas passer pour une sauvegarde.
nb_tables=$(wc -l < "$TMP/comptages.txt" | tr -d ' ')
nb_lignes=$(awk -F'|' '{ s += $2 } END { print s + 0 }' "$TMP/comptages.txt")
if [ "$nb_tables" -eq 0 ] || [ "$nb_lignes" -eq 0 ]; then
  echo "Refus : $nb_tables table(s), $nb_lignes ligne(s). Adresse à vérifier." >&2
  exit 1
fi

echo "4/4 Chiffrement (gpg demande la phrase secrète deux fois)"
# GPG_OPTIONS ne sert qu'aux tests automatiques.
# shellcheck disable=SC2086
tar -C "$TMP" -cf - public.dump comptes.dump comptages.txt \
  | gpg --symmetric --cipher-algo AES256 --no-symkey-cache ${GPG_OPTIONS:-} --output "$FINAL.partiel"
mv "$FINAL.partiel" "$FINAL"
echo "Sauvegarde écrite : $FINAL ($nb_tables tables, $nb_lignes lignes)."
echo "Une sauvegarde jamais restaurée n'est pas une sauvegarde : lancer verifier.sh."
