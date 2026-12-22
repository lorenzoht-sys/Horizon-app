// Prépare du SQL à coller dans l'éditeur de Supabase (2026-12-22).
//
// Pourquoi : l'éditeur prend « SELECT … INTO v_variable » pour la création d'une table et propose « Run and
// enable RLS », qui AJOUTE un ALTER TABLE au texte, parfois au milieu d'une fonction. Le 22/12/2026, une fonction
// (enregistrer_programme) manquait sur le staging depuis le 15/12 sans que personne ne le sache.
//
//   node scripts/sql-editeur.mjs encoder supabase/migrations/A.sql [B.sql…] > a-coller.sql
//     Le contenu est encodé : l'éditeur ne peut plus le modifier. Une transaction, tout ou rien.
//   PGURI=… node scripts/sql-editeur.mjs comparer > comparer-base.sql
//     PGURI = base de référence jetable, construite par clevercloud/scripts/repetition.sh. Produit une requête en
//     LECTURE SEULE qui liste ce qui manque, est en trop ou diffère dans la base où on la colle. À lancer sur le
//     staging puis en production après chaque migration. Seul écart attendu : declencher_pdf_facture (adaptée
//     par nettoyer-dump.mjs, sans pg_net ni Vault). Les commentaires des fonctions sont ignorés.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const base64 = texte => Buffer.from(texte, 'utf8').toString('base64').replace(/(.{160})/g, '$1\n');

const INVENTAIRE = `select 'fonction' as genre, p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' as nom, md5(regexp_replace(regexp_replace(p.prosrc,'--[^'||chr(10)||']*','','g'),'[^A-Za-z0-9_]','','g')) as empreinte from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
union all select 'colonne', c.relname||'.'||a.attname, format_type(a.atttypid,a.atttypmod)||case when a.attnotnull then ' nn' else '' end from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped
union all select 'trigger', c.relname||'.'||t.tgname, t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace='public'::regnamespace and not t.tgisinternal
union all select 'regle', tablename||'.'||policyname, cmd||' '||md5(regexp_replace(coalesce(qual,'')||'/'||coalesce(with_check,''),'[^A-Za-z0-9_]','','g')) from pg_policies where schemaname='public'
union all select 'index', indexname, '' from pg_indexes where schemaname='public'
union all select 'contrainte', c.relname||'.'||k.conname, k.contype::text from pg_constraint k join pg_class c on c.oid=k.conrelid where k.connamespace='public'::regnamespace and k.contype<>'n'
union all select 'rls', relname, relrowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r'`;

function encoder(fichiers) {
  if (fichiers.length === 0) throw new Error('Indiquer au moins un fichier SQL.');
  const noms = fichiers.map(f => basename(f)).join(', ');
  const corps = `${fichiers.map(f => readFileSync(f, 'utf8')).join('\n')}\nNOTIFY pgrst, 'reload schema';\n`;
  return `-- Horizon : ${noms}\n-- Contenu encodé pour que l'éditeur Supabase ne le modifie pas (scripts/sql-editeur.mjs).\n`
    + `DO $sql$ BEGIN\n  EXECUTE convert_from(decode('${base64(corps)}', 'base64'), 'UTF8');\nEND $sql$;\n`
    + `SELECT 'OK' AS resultat, '${noms}' AS fichiers;\n`;
}

function comparer(uri) {
  if (!uri) throw new Error('PGURI est obligatoire (base de référence, jamais une base réelle).');
  const lignes = execFileSync('psql', [uri, '-X', '-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', INVENTAIRE], { encoding: 'utf8', maxBuffer: 1e8 }).trim().split('\n');
  if (lignes.length < 500) throw new Error(`Base de référence incomplète : ${lignes.length} éléments.`);
  return `-- Horizon : compare cette base à ce que le dépôt attend. LECTURE SEULE, aucune donnée de personne.
WITH attendu AS (
  SELECT split_part(l, E'\\t', 1) AS genre, split_part(l, E'\\t', 2) AS nom, split_part(l, E'\\t', 3) AS empreinte
    FROM regexp_split_to_table(convert_from(decode('${base64(lignes.join('\n'))}', 'base64'), 'UTF8'), E'\\n') AS l
), reel AS (
${INVENTAIRE}
), ecarts AS (
  SELECT coalesce(a.genre, r.genre) AS genre, coalesce(a.nom, r.nom) AS nom,
         CASE WHEN r.nom IS NULL THEN '1 MANQUE' WHEN a.nom IS NULL THEN '2 en trop' ELSE '3 différent' END AS ecart
    FROM attendu a FULL JOIN reel r ON r.genre = a.genre AND r.nom = a.nom
   WHERE a.nom IS NULL OR r.nom IS NULL OR a.empreinte <> r.empreinte
)
SELECT ecart, genre, count(*) AS nombre, string_agg(nom, ', ' ORDER BY nom) AS noms FROM ecarts GROUP BY 1, 2
UNION ALL SELECT '0 FIN', 'éléments attendus', (SELECT count(*) FROM attendu), CASE WHEN EXISTS (SELECT 1 FROM ecarts) THEN 'écarts ci-dessous' ELSE 'aucun écart' END
ORDER BY 1, 2;
`;
}

const [action, ...reste] = process.argv.slice(2);
if (action === 'encoder') process.stdout.write(encoder(reste));
else if (action === 'comparer') process.stdout.write(comparer(process.env.PGURI));
else { console.error('Usage : sql-editeur.mjs encoder <fichiers…> | comparer'); process.exit(1); }
