-- Une règle par table au lieu d'une par commande, sur six tables propres au praticien connecté
-- (audit du 2026-12-15, préparation de la migration HDS) : 24 règles deviennent 7, à droits identiques.
--
-- AVANT : evenements_agenda, indisponibilites, praticien_push_subscriptions, praticiens et
-- zones_geographiques portent chacune 4 règles (<prefixe>_select, _insert, _update, _delete ; préfixe
-- indispos pour indisponibilites, zones pour zones_geographiques), rôle PUBLIC, toutes sur la même
-- condition : la ligne appartient au praticien connecté (praticien_id = auth.uid() ; id = auth.uid()
-- pour praticiens). tm6_variantes porte praticien_select_tm6_variantes (lecture ouverte à tout praticien
-- connecté : catalogue partagé, aucune donnée de santé, décision du 2026-12-02) et
-- praticien_insert/update/delete_tm6_variantes sur la même condition de propriétaire, rôle authenticated.
--
-- APRÈS : une règle proprietaire_<table>, FOR ALL TO authenticated, USING et WITH CHECK sur cette
-- condition. tm6_variantes garde en plus praticien_select_tm6_variantes, inchangée.
--
-- Pourquoi les droits sont identiques :
--   - une règle FOR ALL applique USING en lecture, modification et suppression, et WITH CHECK à
--     l'insertion et à la modification : ce sont exactement les expressions des 4 règles retirées ;
--   - indispos_update, praticiens_update et zones_update n'ont pas de WITH CHECK : Postgres applique
--     alors USING aux nouvelles lignes, c'est-à-dire la même condition que le WITH CHECK écrit ici ;
--   - rôle PUBLIC remplacé par authenticated : pour tout autre rôle soumis à la RLS (anon), auth.uid()
--     est vide et la condition est fausse ; service_role contourne la RLS (Supabase) ou a sa propre
--     règle service_role_acces_serveur (cible HDS, clevercloud/sql/05_service_role_sans_bypassrls.sql) ;
--   - tm6_variantes : la lecture du propriétaire que la règle FOR ALL ajoute est déjà incluse dans la
--     lecture ouverte de praticien_select_tm6_variantes.
-- paiements n'est pas touchée : ses deux règles (lecture, insertion) et le retrait de UPDATE/DELETE
-- (20261007100000_facturation_ajustements.sql) rendent un paiement immuable ; une règle FOR ALL
-- brouillerait cette intention.
--
-- Garde-fous, avant tout changement (rien n'est modifié si l'un d'eux échoue) : chaque règle retirée est
-- absente ou exactement au texte attendu (commande, rôle, expressions ; espaces et préfixe « public. »
-- normalisés), proprietaire_<table> est absente ou exactement au texte d'après (rejeu), tout ou rien
-- (toutes les règles par commande et pas de règle regroupée, ou l'inverse : une règle déjà retirée hors
-- migration n'est pas rouverte en silence), et praticien_select_tm6_variantes est exactement la lecture
-- ouverte attendue.
-- Contrôle final : exactement les règles attendues par table, au texte prévu, RLS active. La règle
-- service_role_acces_serveur n'est pas comptée, et seulement si elle est exactement celle de la cible HDS
-- (service_role, FOR ALL, true).
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable : une fois appliqué, le bloc
-- ne fait que les contrôles. Aucune table créée, aucun privilège modifié.

DO $migration$
DECLARE
  v_table text;
  v_nb integer;
  v_attendu integer;
  v_tables constant text[] := ARRAY['evenements_agenda', 'indisponibilites', 'praticien_push_subscriptions',
                                    'praticiens', 'zones_geographiques', 'tm6_variantes'];
  -- Par table : noms des règles retirées par commande, rôle d'avant, condition de propriétaire, et
  -- contrôle d'écriture de la règle UPDATE d'avant ('' quand elle n'en a pas).
  v_a jsonb := jsonb_build_object(
    'evenements_agenda', jsonb_build_object(
      'SELECT', 'evenements_agenda_select', 'INSERT', 'evenements_agenda_insert',
      'UPDATE', 'evenements_agenda_update', 'DELETE', 'evenements_agenda_delete',
      'role', '{public}', 'condition', '(praticien_id = auth.uid())', 'update_check', '(praticien_id = auth.uid())'),
    'indisponibilites', jsonb_build_object(
      'SELECT', 'indispos_select', 'INSERT', 'indispos_insert',
      'UPDATE', 'indispos_update', 'DELETE', 'indispos_delete',
      'role', '{public}', 'condition', '(praticien_id = auth.uid())', 'update_check', ''),
    'praticien_push_subscriptions', jsonb_build_object(
      'SELECT', 'praticien_push_subscriptions_select', 'INSERT', 'praticien_push_subscriptions_insert',
      'UPDATE', 'praticien_push_subscriptions_update', 'DELETE', 'praticien_push_subscriptions_delete',
      'role', '{public}', 'condition', '(praticien_id = auth.uid())', 'update_check', '(praticien_id = auth.uid())'),
    'praticiens', jsonb_build_object(
      'SELECT', 'praticiens_select', 'INSERT', 'praticiens_insert',
      'UPDATE', 'praticiens_update', 'DELETE', 'praticiens_delete',
      'role', '{public}', 'condition', '(id = auth.uid())', 'update_check', ''),
    'zones_geographiques', jsonb_build_object(
      'SELECT', 'zones_select', 'INSERT', 'zones_insert',
      'UPDATE', 'zones_update', 'DELETE', 'zones_delete',
      'role', '{public}', 'condition', '(praticien_id = auth.uid())', 'update_check', ''),
    -- tm6_variantes : la lecture reste à part (ouverte), seules les écritures sont regroupées.
    'tm6_variantes', jsonb_build_object(
      'INSERT', 'praticien_insert_tm6_variantes',
      'UPDATE', 'praticien_update_tm6_variantes', 'DELETE', 'praticien_delete_tm6_variantes',
      'role', '{authenticated}', 'condition', '(praticien_id = auth.uid())', 'update_check', '(praticien_id = auth.uid())'));
BEGIN
  -- Textes de pg_policies indépendants du search_path de la session (même précaution que
  -- 20261217100000_regle_unique_beneficiaire.sql).
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  -- ---------- 1. garde-fous ----------
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      RAISE EXCEPTION 'Table public.% absente : rien n''est modifié', v_table;
    END IF;

    -- Chaque règle à retirer : absente, ou exactement au texte attendu.
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table
        AND p.policyname IN (v_a -> v_table ->> 'SELECT', v_a -> v_table ->> 'INSERT',
                             v_a -> v_table ->> 'UPDATE', v_a -> v_table ->> 'DELETE')
        AND NOT coalesce(
          p.permissive = 'PERMISSIVE' AND p.roles::text = v_a -> v_table ->> 'role'
          AND p.policyname = coalesce(v_a -> v_table ->> p.cmd, '')
          AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g')
              = CASE WHEN p.cmd = 'INSERT' THEN '' ELSE v_a -> v_table ->> 'condition' END
          AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g')
              = CASE p.cmd WHEN 'INSERT' THEN v_a -> v_table ->> 'condition'
                           WHEN 'UPDATE' THEN v_a -> v_table ->> 'update_check'
                           ELSE '' END,
          false)
    ) THEN
      RAISE EXCEPTION 'Une règle par commande de % est différente de l''attendu : rien n''est modifié', v_table;
    END IF;

    -- La règle regroupée : absente (premier passage) ou exactement au texte d'après (rejeu).
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = 'proprietaire_' || v_table
        AND NOT coalesce(
          p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
          AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'condition'
          AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'condition',
          false)
    ) THEN
      RAISE EXCEPTION 'Règle proprietaire_% différente de l''attendu : rien n''est modifié', v_table;
    END IF;

    -- Tout ou rien : soit toutes les règles par commande sont là (premier passage), soit aucune et la
    -- règle regroupée est là (rejeu). Une règle par commande déjà retirée hors migration ne doit pas
    -- être rouverte en silence par la règle regroupée.
    SELECT count(*) INTO v_nb FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = v_table
      AND p.policyname IN (v_a -> v_table ->> 'SELECT', v_a -> v_table ->> 'INSERT',
                           v_a -> v_table ->> 'UPDATE', v_a -> v_table ->> 'DELETE');
    v_attendu := 4;
    IF v_table = 'tm6_variantes' THEN
      v_attendu := 3;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = v_table
                 AND p.policyname = 'proprietaire_' || v_table) THEN
      v_attendu := 0;
    END IF;
    IF v_nb <> v_attendu THEN
      RAISE EXCEPTION '% : % règle(s) par commande au lieu de % : rien n''est modifié', v_table, v_nb, v_attendu;
    END IF;
  END LOOP;

  -- tm6_variantes : la lecture ouverte qui reste doit être exactement celle-là.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = 'tm6_variantes' AND p.policyname = 'praticien_select_tm6_variantes'
      AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
      AND p.qual = 'true' AND p.with_check IS NULL
  ) THEN
    RAISE EXCEPTION 'Règle praticien_select_tm6_variantes absente ou différente de l''attendu : rien n''est modifié';
  END IF;

  -- ---------- 2. changements ----------
  DROP POLICY IF EXISTS "evenements_agenda_select" ON public.evenements_agenda;
  DROP POLICY IF EXISTS "evenements_agenda_insert" ON public.evenements_agenda;
  DROP POLICY IF EXISTS "evenements_agenda_update" ON public.evenements_agenda;
  DROP POLICY IF EXISTS "evenements_agenda_delete" ON public.evenements_agenda;
  DROP POLICY IF EXISTS "proprietaire_evenements_agenda" ON public.evenements_agenda;
  CREATE POLICY "proprietaire_evenements_agenda" ON public.evenements_agenda
    FOR ALL TO authenticated
    USING (praticien_id = auth.uid())
    WITH CHECK (praticien_id = auth.uid());

  DROP POLICY IF EXISTS "indispos_select" ON public.indisponibilites;
  DROP POLICY IF EXISTS "indispos_insert" ON public.indisponibilites;
  DROP POLICY IF EXISTS "indispos_update" ON public.indisponibilites;
  DROP POLICY IF EXISTS "indispos_delete" ON public.indisponibilites;
  DROP POLICY IF EXISTS "proprietaire_indisponibilites" ON public.indisponibilites;
  CREATE POLICY "proprietaire_indisponibilites" ON public.indisponibilites
    FOR ALL TO authenticated
    USING (praticien_id = auth.uid())
    WITH CHECK (praticien_id = auth.uid());

  DROP POLICY IF EXISTS "praticien_push_subscriptions_select" ON public.praticien_push_subscriptions;
  DROP POLICY IF EXISTS "praticien_push_subscriptions_insert" ON public.praticien_push_subscriptions;
  DROP POLICY IF EXISTS "praticien_push_subscriptions_update" ON public.praticien_push_subscriptions;
  DROP POLICY IF EXISTS "praticien_push_subscriptions_delete" ON public.praticien_push_subscriptions;
  DROP POLICY IF EXISTS "proprietaire_praticien_push_subscriptions" ON public.praticien_push_subscriptions;
  CREATE POLICY "proprietaire_praticien_push_subscriptions" ON public.praticien_push_subscriptions
    FOR ALL TO authenticated
    USING (praticien_id = auth.uid())
    WITH CHECK (praticien_id = auth.uid());

  DROP POLICY IF EXISTS "praticiens_select" ON public.praticiens;
  DROP POLICY IF EXISTS "praticiens_insert" ON public.praticiens;
  DROP POLICY IF EXISTS "praticiens_update" ON public.praticiens;
  DROP POLICY IF EXISTS "praticiens_delete" ON public.praticiens;
  DROP POLICY IF EXISTS "proprietaire_praticiens" ON public.praticiens;
  CREATE POLICY "proprietaire_praticiens" ON public.praticiens
    FOR ALL TO authenticated
    USING (id = auth.uid())
    WITH CHECK (id = auth.uid());

  DROP POLICY IF EXISTS "zones_select" ON public.zones_geographiques;
  DROP POLICY IF EXISTS "zones_insert" ON public.zones_geographiques;
  DROP POLICY IF EXISTS "zones_update" ON public.zones_geographiques;
  DROP POLICY IF EXISTS "zones_delete" ON public.zones_geographiques;
  DROP POLICY IF EXISTS "proprietaire_zones_geographiques" ON public.zones_geographiques;
  CREATE POLICY "proprietaire_zones_geographiques" ON public.zones_geographiques
    FOR ALL TO authenticated
    USING (praticien_id = auth.uid())
    WITH CHECK (praticien_id = auth.uid());

  DROP POLICY IF EXISTS "praticien_insert_tm6_variantes" ON public.tm6_variantes;
  DROP POLICY IF EXISTS "praticien_update_tm6_variantes" ON public.tm6_variantes;
  DROP POLICY IF EXISTS "praticien_delete_tm6_variantes" ON public.tm6_variantes;
  DROP POLICY IF EXISTS "proprietaire_tm6_variantes" ON public.tm6_variantes;
  CREATE POLICY "proprietaire_tm6_variantes" ON public.tm6_variantes
    FOR ALL TO authenticated
    USING (praticien_id = auth.uid())
    WITH CHECK (praticien_id = auth.uid());

  -- ---------- 3. contrôle final ----------
  FOREACH v_table IN ARRAY v_tables LOOP
    -- tm6_variantes garde aussi sa lecture ouverte. (Pas de CASE dans la condition du IF : en PL/pgSQL,
    -- son THEN couperait la condition.)
    v_attendu := 1;
    IF v_table = 'tm6_variantes' THEN
      v_attendu := 2;
    END IF;
    SELECT count(*) INTO v_nb FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
      AND NOT (policyname = 'service_role_acces_serveur' AND roles = '{service_role}' AND cmd = 'ALL'
               AND permissive = 'PERMISSIVE' AND qual = 'true' AND with_check = 'true');
    IF v_nb <> v_attendu OR NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = 'proprietaire_' || v_table
        AND p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
        AND regexp_replace(regexp_replace(p.qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'condition'
        AND regexp_replace(regexp_replace(p.with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'condition'
    ) THEN
      RAISE EXCEPTION '% : % règle(s), attendu proprietaire_% au texte prévu (et la lecture ouverte pour tm6_variantes)',
        v_table, v_nb, v_table;
    END IF;

    IF NOT (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = v_table) THEN
      RAISE EXCEPTION '% : RLS désactivée', v_table;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = 'tm6_variantes' AND p.policyname = 'praticien_select_tm6_variantes'
      AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
      AND p.qual = 'true' AND p.with_check IS NULL
  ) THEN
    RAISE EXCEPTION 'tm6_variantes : lecture ouverte praticien_select_tm6_variantes absente';
  END IF;
END
$migration$;
