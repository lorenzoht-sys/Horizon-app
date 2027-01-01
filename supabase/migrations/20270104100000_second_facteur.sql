-- Double authentification des praticiens : exigée par la BASE, pas seulement par l'écran (2027-01-04).
--
-- Un praticien qui a activé la double authentification reçoit d'abord un jeton de premier niveau (aal1, mot de
-- passe seul), puis un jeton aal2 une fois son code saisi. Le navigateur parle directement à la base : sans contrôle
-- ici, un mot de passe volé suffirait encore, en appelant l'API sans passer par l'écran du code.
--
-- Un seul point de contrôle : PostgREST appelle exiger_second_facteur() avant CHAQUE requête (db_pre_request),
-- tables et fonctions comprises. Une règle par table en aurait demandé 46 et aurait laissé passer les fonctions
-- SECURITY DEFINER. Le stockage des PDF ne passe pas par PostgREST : il a sa propre règle restrictive.
--
-- Sans double authentification activée, rien ne change pour personne. Anonyme et service_role : non concernés.
--
-- Ordre de livraison : avant le code. Aucune table créée, aucune ligne touchée. Rejouable.
-- Sur la cible Clever Cloud, le réglage passe par PGRST_DB_PRE_REQUEST (clevercloud/serveur/moteurs.mjs) : sans cette
-- migration, la cible refuse toute requête (fermée, pas ouverte).
-- Retour arrière : ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';

CREATE OR REPLACE FUNCTION public.second_facteur_fourni()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_jeton jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
BEGIN
  IF v_jeton ->> 'role' IS DISTINCT FROM 'authenticated' OR v_jeton ->> 'aal' = 'aal2' THEN
    RETURN true;
  END IF;
  -- Base de répétition sans les tables de connexion : personne n'a pu activer la double authentification.
  IF to_regclass('auth.mfa_factors') IS NULL THEN
    RETURN true;
  END IF;
  RETURN NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.exiger_second_facteur()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF NOT public.second_facteur_fourni() THEN
    -- PTxyz : PostgREST en fait le statut HTTP.
    RAISE SQLSTATE 'PT403' USING MESSAGE = 'Code de double authentification requis', HINT = 'second_facteur';
  END IF;
END;
$fn$;

-- Appelées avec le rôle de la requête, quel qu'il soit : chacun doit pouvoir les exécuter.
REVOKE ALL ON FUNCTION public.second_facteur_fourni() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.exiger_second_facteur() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.second_facteur_fourni() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.exiger_second_facteur() TO anon, authenticated, service_role;

-- PDF des factures (Supabase seulement). RESTRICTIVE : s'ajoute aux règles existantes, n'ouvre rien.
DROP POLICY IF EXISTS "factures_pdf_second_facteur" ON storage.objects;
CREATE POLICY "factures_pdf_second_facteur" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id <> 'factures' OR public.second_facteur_fourni());

DO $reglage$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    EXECUTE 'ALTER ROLE authenticator SET pgrst.db_pre_request = ''public.exiger_second_facteur''';
    IF NOT EXISTS (
      SELECT 1 FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
       WHERE r.rolname = 'authenticator' AND 'pgrst.db_pre_request=public.exiger_second_facteur' = ANY (s.setconfig)
    ) THEN
      RAISE EXCEPTION 'Double authentification : le contrôle avant chaque requête n''est pas réglé';
    END IF;
  END IF;
END
$reglage$;

DO $controle$
DECLARE
  r text;
  v_proprietaire oid := (SELECT proowner FROM pg_proc WHERE oid = 'public.second_facteur_fourni()'::regprocedure);
BEGIN
  -- La fonction doit pouvoir lire les appareils. Sans SELECT, chaque requête échouerait ; avec SELECT mais sous RLS,
  -- elle ne verrait aucun appareil et laisserait passer tout le monde, en silence.
  IF to_regclass('auth.mfa_factors') IS NOT NULL THEN
    IF NOT has_table_privilege(v_proprietaire, 'auth.mfa_factors', 'SELECT') THEN
      RAISE EXCEPTION 'Double authentification : auth.mfa_factors illisible par le propriétaire de la fonction';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_class t, pg_roles p
       WHERE t.oid = 'auth.mfa_factors'::regclass AND p.oid = v_proprietaire
         AND (NOT t.relrowsecurity OR p.rolbypassrls OR p.rolsuper OR (t.relowner = p.oid AND NOT t.relforcerowsecurity))
    ) THEN
      RAISE EXCEPTION 'Double authentification : la RLS de auth.mfa_factors cacherait les appareils à la fonction';
    END IF;
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    -- Sans ce droit, TOUTES les requêtes de ce rôle seraient refusées.
    IF NOT has_function_privilege(r, 'public.exiger_second_facteur()', 'EXECUTE')
       OR NOT has_function_privilege(r, 'public.second_facteur_fourni()', 'EXECUTE') THEN
      RAISE EXCEPTION 'Double authentification : contrôle non exécutable par %', r;
    END IF;
  END LOOP;
END
$controle$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
