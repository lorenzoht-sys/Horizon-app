-- Retrait des privilèges de table hors DML (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) aux rôles client
-- anon et authenticated, sur toutes les tables du schéma public (2026-12-11).
--
-- Historique.
-- - Le schéma de départ (20260528000000_baseline_schema_prod.sql) accorde ALL à authenticated sur
--   46 tables de public, et la règle ALTER DEFAULT PRIVILEGES du rôle postgres en production accorde
--   ALL à authenticated sur toute table créée ensuite (docs/archive/PLAN-BETA.md, « ÉCART STRUCTUREL », 2026-08-29).
--   Les migrations de parité des 21 et 22 août ont recopié cet état sur staging.
-- - Le harnais RLS en tenait le décompte : liste DETTE_PRIVILEGES_AUTHENTICATED de
--   tests/security/rls.spec.ts, test [F-13] (40 tables sur staging au 2026-12-11, tm6_variantes portant
--   MAINTAIN au lieu de TRUNCATE).
-- - Seule claude_rate_limit avait été traitée, table par table (20261119300000).
--
-- Pourquoi. TRUNCATE n'est filtré ni par la RLS ni par les triggers ligne à ligne : sur audit_logs, le
-- trigger trg_audit_logs_immuable (BEFORE UPDATE OR DELETE, FOR EACH ROW) ne le couvre pas. REFERENCES, TRIGGER et MAINTAIN ne servent à aucun chemin de l'application :
-- recherche du 2026-12-11 dans src/, api/, supabase/functions/ et clevercloud/, aucune instruction
-- TRUNCATE, LOCK, VACUUM, CREATE TRIGGER ni contrainte de clé étrangère émise par un client. Les seuls
-- CREATE TRIGGER (clevercloud/sql/04_apres_restauration.sql) sont joués par le propriétaire du schéma.
--
-- Choix : boucle sur toutes les relations de public, pas la liste de la dette. La liste est relevée sur
-- staging ; la production en a davantage (le schéma de départ y accorde ALL sur notes_seances,
-- organisation_*, templates_structure, absentes de la liste). Un REVOKE d'un privilège non détenu est
-- sans effet : la boucle est idempotente et couvre les deux bases.
-- MAINTAIN (PostgreSQL 17) est inclus : le schéma de départ le nomme déjà, toutes les bases du projet
-- sont en 17 (supabase/config.toml), et [F-13] exige désormais « DML seulement ».
-- PUBLIC est inclus : anon et authenticated héritent de ses privilèges.
--
-- Hors périmètre, inchangés : SELECT, INSERT, UPDATE, DELETE (vérifié par comparaison avant/après
-- ci-dessous), service_role, postgres, les séquences et les fonctions.
--
-- Règle par défaut. La règle ALTER DEFAULT PRIVILEGES du rôle postgres (production) perd les mêmes
-- privilèges pour anon et authenticated : une table créée plus tard ne les recevra plus. Elle garde
-- SELECT, INSERT, UPDATE, DELETE pour authenticated : le retrait complet est le chantier distinct de
-- docs/archive/PLAN-BETA.md (« CHANTIER PLANIFIÉ »), qui change le mode d'échec des migrations futures. La règle
-- REVOKE puis GRANT du 2026-08-29 reste donc obligatoire pour toute nouvelle table. Sur staging, sans
-- règle par défaut, l'instruction est sans effet.
--
-- Effet côté application : aucun. PostgREST n'émet que du DML ; les routes api/ et les Edge Functions
-- utilisent service_role, non touché.
--
-- Ordre d'application : staging d'abord ; [F-13] (tests/security/rls.spec.ts) échoue sur staging tant
-- que cette migration n'y est pas appliquée. Puis production, après accord.
-- Idempotente.

-- ---------- 1. retrait, avec preuve que le DML et service_role sont intacts ----------
DO $retrait$
DECLARE
  r          record;
  avant      text;
  apres      text;
BEGIN
  -- Empreinte de tout ce qui doit rester : DML de PUBLIC, anon, authenticated, et ACL complète des
  -- autres rôles (service_role, postgres…), sur chaque relation de public.
  SELECT string_agg(format('%s:%s:%s', c.relname, a.grantee::regrole, a.privilege_type), ','
                    ORDER BY c.relname, a.grantee::regrole::text, a.privilege_type)
    INTO avant
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
   WHERE n.nspname = 'public'
     AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND (a.grantee NOT IN (0, 'anon'::regrole, 'authenticated'::regrole)
          OR a.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE'));

  FOR r IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     ORDER BY c.relname
  LOOP
    EXECUTE format(
      'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.%I FROM PUBLIC, anon, authenticated',
      r.relname);
  END LOOP;

  SELECT string_agg(format('%s:%s:%s', c.relname, a.grantee::regrole, a.privilege_type), ','
                    ORDER BY c.relname, a.grantee::regrole::text, a.privilege_type)
    INTO apres
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
   WHERE n.nspname = 'public'
     AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND (a.grantee NOT IN (0, 'anon'::regrole, 'authenticated'::regrole)
          OR a.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE'));

  IF avant IS DISTINCT FROM apres THEN
    RAISE EXCEPTION 'Retrait des privilèges : le DML ou les privilèges d''un autre rôle ont changé (avant [%], après [%])',
      COALESCE(avant, 'aucun'), COALESCE(apres, 'aucun');
  END IF;
END
$retrait$;

-- ---------- 2. règle par défaut du rôle postgres (production ; sans effet sur staging) ----------
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM PUBLIC, anon, authenticated;

-- ---------- 3. contrôle final ----------
-- Ensemble exact : sur toute relation de public, PUBLIC, anon et authenticated ne détiennent que du
-- DML. Lecture de l'ACL (aclexplode), pas d'une liste de has_table_privilege (docs/REGLES.md).
DO $controle$
DECLARE
  exces      text;
  exces_def  text;
BEGIN
  SELECT string_agg(format('%s (%s %s)', c.relname,
                           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
                           a.privilege_type), ', '
                    ORDER BY c.relname, a.grantee, a.privilege_type)
    INTO exces
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
   WHERE n.nspname = 'public'
     AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
     AND a.privilege_type NOT IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE');

  IF exces IS NOT NULL THEN
    RAISE EXCEPTION 'Privilèges hors DML encore accordés aux rôles client sur public : %', exces;
  END IF;

  SELECT string_agg(format('%s %s',
                           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
                           a.privilege_type), ', ' ORDER BY a.grantee, a.privilege_type)
    INTO exces_def
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE d.defaclrole = 'postgres'::regrole
     AND d.defaclnamespace = 'public'::regnamespace
     AND d.defaclobjtype = 'r'
     AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)
     AND a.privilege_type NOT IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE');

  IF exces_def IS NOT NULL THEN
    RAISE EXCEPTION 'Règle par défaut de postgres sur public : privilèges hors DML encore accordés : %', exces_def;
  END IF;
END
$controle$;
