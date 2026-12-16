-- Une seule règle d'accès sur dix tables rattachées à un bénéficiaire (audit du 2026-12-15, préparation
-- de la migration HDS) : 20 règles deviennent 10. Suite de 20261217100000_regle_unique_beneficiaire.sql,
-- même méthode.
--
-- Chaque table porte deux règles permissives (combinées par un OU) :
--   - une règle « praticien » d'avant le 2026-12-01 (praticien_gere_*, praticien_lit_*, *_praticien_*),
--     rôle PUBLIC sauf audit_logs ;
--   - acces_beneficiaire_<t> ou lecture_beneficiaire_<t> (ex-orga_*, renommées le 2026-12-01), rôle
--     authenticated : le bénéficiaire appartient au praticien connecté (public.acces_participant).
-- La seconde reste, la première est retirée.
--
-- 1. Doublons exacts, quelles que soient les données (7 tables) : documents_patient,
--    exercices_libres_validations, push_subscriptions, rappels_envoyes, tests_etalons_resultats,
--    audit_logs et tarifs_contrats. La règle retirée dit « le bénéficiaire (ou le bénéficiaire du
--    contrat) appartient au praticien connecté » en lisant participants (et contrats) dans une
--    sous-requête, soumise à la RLS de l'appelant ; la règle gardée dit la même chose par
--    acces_participant. Depuis 20261217100000, participants n'est visible que de son praticien et
--    contrats que du praticien de son bénéficiaire : les deux conditions retiennent les mêmes lignes,
--    en lecture comme en écriture. Rôle PUBLIC contre authenticated : pour anon, auth.uid() est vide et
--    la règle retirée ne laisse rien passer.
--
-- 2. Ligne ou bénéficiaire (3 tables) : tests_etalons_activations, exercices_libres_activations (FOR ALL)
--    et retours_seance (lecture). La règle retirée dit « la LIGNE appartient au praticien connecté »
--    (praticien_id = auth.uid()), la règle gardée « le BÉNÉFICIAIRE lui appartient ». Comme en
--    20261217100000 :
--      - lecture, modification, suppression : la règle gardée suffit dès qu'aucune ligne ne porte un
--        praticien_id différent du praticien de son bénéficiaire (garde-fou 3 ci-dessous) ; les lignes
--        sans praticien_id restent visibles du praticien du bénéficiaire ;
--      - écriture (les deux tables FOR ALL) : l'union d'avant valait « acces_participant », sans
--        condition sur praticien_id. La règle gardée gagne « praticien_id vide ou égal au praticien
--        connecté », pour que le garde-fou 3 reste vrai : écrire une ligne au nom d'un autre praticien
--        est désormais refusé. L'application écrit toujours praticien_id = praticien connecté
--        (src/hooks/useActivitesHorsProgramme.ts) ; retours_seance n'est écrite que par le serveur
--        (api/patient/retour-seance.ts, praticien_id = celui du bénéficiaire).
--
-- Laissées de côté : cours_collectifs et participations_cours_collectifs. Leurs deux règles ne disent
-- pas la même chose (cours du praticien d'un côté, cours qui contient un de ses bénéficiaires de
-- l'autre) : un cours sans inscrit ne serait plus visible de son praticien.
--
-- Garde-fous, avant tout changement (rien n'est modifié si l'un d'eux échoue) :
--   1. public.acces_participant est exactement « le bénéficiaire appartient au praticien connecté » ;
--   2. chaque règle retirée est absente ou exactement au texte attendu (commande, rôle, expressions ;
--      espaces et préfixe « public. » normalisés), chaque règle gardée exactement au texte d'avant ou
--      d'après (rejeu) ;
--   3. aucune ligne des 3 tables du point 2 ne porte un praticien_id différent de celui de son
--      bénéficiaire (comptes par table dans le message, sans aucune donnée).
-- Contrôle final : exactement une règle par table, au texte attendu, RLS active. La règle
-- service_role_acces_serveur (cible HDS) n'est pas comptée, et seulement si elle est exactement
-- celle de clevercloud/sql/05_service_role_sans_bypassrls.sql (service_role, FOR ALL, true).
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable : une fois appliqué, le bloc
-- ne fait que les contrôles. Aucune table créée, aucun privilège modifié.

DO $migration$
DECLARE
  v_table text;
  v_nb integer;
  v_ecarts text := '';
  v_restent boolean;
  v_tables constant text[] := ARRAY['audit_logs', 'documents_patient', 'exercices_libres_validations',
    'push_subscriptions', 'rappels_envoyes', 'tests_etalons_resultats', 'tarifs_contrats',
    'exercices_libres_activations', 'tests_etalons_activations', 'retours_seance'];
  -- Tables du point 2 : la règle retirée portait sur praticien_id de la ligne.
  v_tables_ligne constant text[] := ARRAY['exercices_libres_activations', 'tests_etalons_activations', 'retours_seance'];
  c_sous_requete constant text := '(participant_id IN ( SELECT participants.id FROM participants WHERE (participants.praticien_id = auth.uid())))';
  c_acces constant text := 'acces_participant(participant_id)';
  c_acces_ecriture constant text := '(acces_participant(participant_id) AND ((praticien_id IS NULL) OR (praticien_id = auth.uid())))';
  -- Par table : r_* = règle retirée (nom, commande, rôle, USING, WITH CHECK ; '' = absent) ;
  -- g_* = règle gardée (nom, commande, USING, WITH CHECK avant, WITH CHECK après).
  v_a jsonb := jsonb_build_object(
    'audit_logs', jsonb_build_object(
      'r_nom', 'audit_logs_praticien_lecture', 'r_cmd', 'SELECT', 'r_role', '{authenticated}',
      'r_q', '((participant_id IS NOT NULL) AND (EXISTS ( SELECT 1 FROM participants p WHERE ((p.id = audit_logs.participant_id) AND (p.praticien_id = auth.uid())))))',
      'r_w', '',
      'g_nom', 'lecture_beneficiaire_audit_logs', 'g_cmd', 'SELECT',
      'g_q', '((participant_id IS NOT NULL) AND acces_participant(participant_id))', 'g_w_avant', '', 'g_w_apres', ''),
    'documents_patient', jsonb_build_object(
      'r_nom', 'praticien_gere_documents_patient', 'r_cmd', 'ALL', 'r_role', '{public}',
      'r_q', c_sous_requete, 'r_w', c_sous_requete,
      'g_nom', 'acces_beneficiaire_documents_patient', 'g_cmd', 'ALL',
      'g_q', c_acces, 'g_w_avant', c_acces, 'g_w_apres', c_acces),
    'exercices_libres_validations', jsonb_build_object(
      'r_nom', 'exercices_libres_validations_praticien_select', 'r_cmd', 'SELECT', 'r_role', '{public}',
      'r_q', c_sous_requete, 'r_w', '',
      'g_nom', 'lecture_beneficiaire_exercices_libres_validations', 'g_cmd', 'SELECT',
      'g_q', c_acces, 'g_w_avant', '', 'g_w_apres', ''),
    'push_subscriptions', jsonb_build_object(
      'r_nom', 'praticien_lit_push_subscriptions', 'r_cmd', 'SELECT', 'r_role', '{public}',
      'r_q', c_sous_requete, 'r_w', '',
      'g_nom', 'lecture_beneficiaire_push_subscriptions', 'g_cmd', 'SELECT',
      'g_q', c_acces, 'g_w_avant', '', 'g_w_apres', ''),
    'rappels_envoyes', jsonb_build_object(
      'r_nom', 'praticien_lit_rappels_envoyes', 'r_cmd', 'SELECT', 'r_role', '{public}',
      'r_q', c_sous_requete, 'r_w', '',
      'g_nom', 'lecture_beneficiaire_rappels_envoyes', 'g_cmd', 'SELECT',
      'g_q', c_acces, 'g_w_avant', '', 'g_w_apres', ''),
    'tests_etalons_resultats', jsonb_build_object(
      'r_nom', 'tests_etalons_resultats_praticien_select', 'r_cmd', 'SELECT', 'r_role', '{public}',
      'r_q', c_sous_requete, 'r_w', '',
      'g_nom', 'lecture_beneficiaire_tests_etalons_resultats', 'g_cmd', 'SELECT',
      'g_q', c_acces, 'g_w_avant', '', 'g_w_apres', ''),
    'tarifs_contrats', jsonb_build_object(
      'r_nom', 'praticien_gere_tarifs_contrats', 'r_cmd', 'ALL', 'r_role', '{public}',
      'r_q', '(contrat_id IN ( SELECT c.id FROM (contrats c JOIN participants p ON ((p.id = c.participant_id))) WHERE (p.praticien_id = auth.uid())))',
      'r_w', '(contrat_id IN ( SELECT c.id FROM (contrats c JOIN participants p ON ((p.id = c.participant_id))) WHERE (p.praticien_id = auth.uid())))',
      'g_nom', 'acces_beneficiaire_tarifs_contrats', 'g_cmd', 'ALL',
      'g_q', '(contrat_id IN ( SELECT c.id FROM contrats c WHERE acces_participant(c.participant_id)))',
      'g_w_avant', '(contrat_id IN ( SELECT c.id FROM contrats c WHERE acces_participant(c.participant_id)))',
      'g_w_apres', '(contrat_id IN ( SELECT c.id FROM contrats c WHERE acces_participant(c.participant_id)))'),
    'exercices_libres_activations', jsonb_build_object(
      'r_nom', 'exercices_libres_activations_praticien_all', 'r_cmd', 'ALL', 'r_role', '{public}',
      'r_q', '(praticien_id = auth.uid())', 'r_w', '((praticien_id = auth.uid()) AND acces_participant(participant_id))',
      'g_nom', 'acces_beneficiaire_exercices_libres_activations', 'g_cmd', 'ALL',
      'g_q', c_acces, 'g_w_avant', c_acces, 'g_w_apres', c_acces_ecriture),
    'tests_etalons_activations', jsonb_build_object(
      'r_nom', 'tests_etalons_activations_praticien_all', 'r_cmd', 'ALL', 'r_role', '{public}',
      'r_q', '(praticien_id = auth.uid())', 'r_w', '((praticien_id = auth.uid()) AND acces_participant(participant_id))',
      'g_nom', 'acces_beneficiaire_tests_etalons_activations', 'g_cmd', 'ALL',
      'g_q', c_acces, 'g_w_avant', c_acces, 'g_w_apres', c_acces_ecriture),
    'retours_seance', jsonb_build_object(
      'r_nom', 'retours_seance_praticien_select', 'r_cmd', 'SELECT', 'r_role', '{public}',
      'r_q', '(praticien_id = auth.uid())', 'r_w', '',
      'g_nom', 'lecture_beneficiaire_retours_seance', 'g_cmd', 'SELECT',
      'g_q', c_acces, 'g_w_avant', '', 'g_w_apres', ''));
BEGIN
  -- Textes de pg_policies indépendants du search_path de la session (même précaution que
  -- 20261217100000_regle_unique_beneficiaire.sql).
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  -- ---------- 1. acces_participant : « le bénéficiaire appartient au praticien connecté » ----------
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid = f.pronamespace
    WHERE n.nspname = 'public' AND f.proname = 'acces_participant'
      AND pg_get_function_identity_arguments(f.oid) = 'p_participant_id uuid'
      AND f.prosecdef AND f.provolatile = 's' AND f.proconfig = ARRAY['search_path=public']
      AND btrim(regexp_replace(f.prosrc, '\s+', ' ', 'g'))
          = 'SELECT EXISTS ( SELECT 1 FROM participants p WHERE p.id = p_participant_id AND p.praticien_id = auth.uid() );'
  ) THEN
    RAISE EXCEPTION 'public.acces_participant différente de l''attendu : rien n''est modifié';
  END IF;

  -- ---------- 2. textes des règles ----------
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      RAISE EXCEPTION 'Table public.% absente : rien n''est modifié', v_table;
    END IF;

    -- La règle à retirer : absente, ou exactement au texte attendu.
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = v_a -> v_table ->> 'r_nom'
        AND NOT coalesce(
          p.cmd = v_a -> v_table ->> 'r_cmd' AND p.permissive = 'PERMISSIVE'
          AND p.roles::text = v_a -> v_table ->> 'r_role'
          AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'r_q'
          AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'r_w',
          false)
    ) THEN
      RAISE EXCEPTION 'Règle % différente de l''attendu : rien n''est modifié', v_a -> v_table ->> 'r_nom';
    END IF;

    -- La règle gardée : au texte d'avant, ou d'après (rejeu).
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = v_a -> v_table ->> 'g_nom'
        AND p.cmd = v_a -> v_table ->> 'g_cmd' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
        AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'g_q'
        AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g')
            IN (v_a -> v_table ->> 'g_w_avant', v_a -> v_table ->> 'g_w_apres')
    ) THEN
      RAISE EXCEPTION 'Règle % absente ou différente de l''attendu : rien n''est modifié', v_a -> v_table ->> 'g_nom';
    END IF;
  END LOOP;

  -- ---------- 3. données : aucune ligne au nom d'un autre praticien que celui de son bénéficiaire ----------
  -- Tant qu'une règle à retirer de ces 3 tables subsiste (au rejeu, l'équivalence n'est plus en jeu).
  -- Jointure externe : une ligne dont le bénéficiaire n'existe plus compte aussi. Comptes seuls.
  SELECT EXISTS (
    SELECT 1 FROM pg_policies p, unnest(v_tables_ligne) t
    WHERE p.schemaname = 'public' AND p.tablename = t AND p.policyname = v_a -> t ->> 'r_nom'
  ) INTO v_restent;
  IF v_restent THEN
    FOREACH v_table IN ARRAY v_tables_ligne LOOP
      EXECUTE format(
        'SELECT count(*) FROM public.%I t LEFT JOIN public.participants pa ON pa.id = t.participant_id
          WHERE t.praticien_id IS NOT NULL AND t.praticien_id IS DISTINCT FROM pa.praticien_id', v_table)
        INTO v_nb;
      IF v_nb > 0 THEN
        v_ecarts := v_ecarts || format(' %s : %s ;', v_table, v_nb);
      END IF;
    END LOOP;
    IF v_ecarts <> '' THEN
      RAISE EXCEPTION 'Lignes dont le praticien diffère de celui du bénéficiaire :% rien n''est modifié', v_ecarts;
    END IF;
  END IF;

  -- ---------- 4. changements ----------
  DROP POLICY IF EXISTS "audit_logs_praticien_lecture" ON public.audit_logs;
  DROP POLICY IF EXISTS "praticien_gere_documents_patient" ON public.documents_patient;
  DROP POLICY IF EXISTS "exercices_libres_validations_praticien_select" ON public.exercices_libres_validations;
  DROP POLICY IF EXISTS "praticien_lit_push_subscriptions" ON public.push_subscriptions;
  DROP POLICY IF EXISTS "praticien_lit_rappels_envoyes" ON public.rappels_envoyes;
  DROP POLICY IF EXISTS "tests_etalons_resultats_praticien_select" ON public.tests_etalons_resultats;
  DROP POLICY IF EXISTS "praticien_gere_tarifs_contrats" ON public.tarifs_contrats;
  DROP POLICY IF EXISTS "retours_seance_praticien_select" ON public.retours_seance;

  DROP POLICY IF EXISTS "exercices_libres_activations_praticien_all" ON public.exercices_libres_activations;
  ALTER POLICY "acces_beneficiaire_exercices_libres_activations" ON public.exercices_libres_activations
    WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));

  DROP POLICY IF EXISTS "tests_etalons_activations_praticien_all" ON public.tests_etalons_activations;
  ALTER POLICY "acces_beneficiaire_tests_etalons_activations" ON public.tests_etalons_activations
    WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));

  -- ---------- 5. contrôle final ----------
  FOREACH v_table IN ARRAY v_tables LOOP
    SELECT count(*) INTO v_nb FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
      AND NOT (policyname = 'service_role_acces_serveur' AND roles = '{service_role}' AND cmd = 'ALL'
               AND permissive = 'PERMISSIVE' AND qual = 'true' AND with_check = 'true');
    IF v_nb <> 1 OR NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = v_a -> v_table ->> 'g_nom'
        AND p.cmd = v_a -> v_table ->> 'g_cmd' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
        AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'g_q'
        AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'g_w_apres'
    ) THEN
      RAISE EXCEPTION '% : % règle(s), attendu exactement % au texte prévu', v_table, v_nb, v_a -> v_table ->> 'g_nom';
    END IF;

    IF NOT (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = v_table) THEN
      RAISE EXCEPTION '% : RLS désactivée', v_table;
    END IF;
  END LOOP;
END
$migration$;
