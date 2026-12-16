-- Une seule règle d'accès par table pour bilans, contrats, comptes_rendus_seances, programmes, seances et
-- participants, et sur les séances, exercices et planning des programmes (audit du 2026-12-15,
-- préparation de la migration HDS) : 36 règles deviennent 9.
--
-- AVANT : chaque table porte 5 règles, combinées par un OU (règles permissives) :
--   - <t>_select, <t>_insert, <t>_update, <t>_delete (crs_* pour comptes_rendus_seances), rôle PUBLIC :
--     la LIGNE appartient au praticien connecté (praticien_id = auth.uid()) ; à l'écriture, le
--     bénéficiaire aussi (acces_participant), et pour seances le contrat cité doit être visible ;
--   - acces_beneficiaire_<t> (ex-orga_acces_*, renommée le 2026-12-01), rôle authenticated : le
--     BÉNÉFICIAIRE appartient au praticien connecté (acces_participant), mêmes contrôles d'écriture
--     sans la condition sur praticien_id.
--
-- APRÈS, tables rattachées à un bénéficiaire : seule acces_beneficiaire_<t> reste, son contrôle
-- d'écriture gagnant « praticien_id vide ou égal au praticien connecté ».
--   - Lecture, modification, suppression : la règle gardée suffit dès qu'aucune ligne ne porte un
--     praticien_id différent du praticien de son bénéficiaire (garde-fou ci-dessous). Une ligne dont
--     praticien_id vaut A a alors un bénéficiaire de A : A la voit déjà par acces_beneficiaire_<t>.
--     Les lignes SANS praticien_id (écrites sous service_role : fixtures, anciennes données ; 50 contrats
--     sur staging le 2026-12-02) restent visibles de leur praticien : c'est pourquoi la règle gardée est
--     celle du bénéficiaire et non l'inverse (même constat que 20261201150000_retrait_organisations.sql).
--   - Écriture : l'union d'avant valait déjà « acces_participant (et contrat visible) », sans condition
--     sur praticien_id : un praticien pouvait écrire une ligne au nom d'un autre, qui la voyait ensuite
--     par <t>_select. La clause ajoutée l'interdit ; le déclencheur set_praticien_id_from_auth remplit
--     praticien_id à l'insertion, et une ancienne ligne sans praticien_id reste modifiable (remettre
--     praticien_id à vide reste possible, comme avant, et ne donne aucun accès).
--
-- APRÈS, participants : une seule règle, acces_beneficiaire_participants, avec les expressions de
-- participants_* (praticien_id = auth.uid() ; à l'écriture, structure visible). acces_participant(id)
-- disait la même chose en lecture (même ligne) mais ne laissait rien insérer (la ligne n'existe pas
-- encore quand le contrôle est évalué) ; à la modification, il permettait de donner le bénéficiaire à
-- un autre praticien, ce que rien dans l'application ne fait : c'est désormais refusé.
--
-- APRÈS, programme_seances, programme_exercices, programme_planning : praticien_crud_* (« le PROGRAMME
-- appartient au praticien connecté ») est retirée, acces_beneficiaire_programme_* reste. Leur sous-requête
-- lit programmes SOUS la RLS du praticien : une fois programmes réduit à acces_beneficiaire_programmes,
-- un programme qu'elle laisse voir a un bénéficiaire du praticien connecté, et
-- acces_beneficiaire_programme_* (même jointure, condition acces_participant) laisse passer la même ligne,
-- en lecture comme en écriture. Elle est donc redondante, quelles que soient les données (la #304 la
-- gardait pour un programme au nom d'un autre praticien que celui du bénéficiaire, cas que le
-- garde-fou 3 exclut désormais).
--
-- Garde-fous, avant tout changement (rien n'est modifié si l'un d'eux échoue ; le code contrôle d'abord
-- les règles des programme_*, étape 0) :
--   1. public.acces_participant est exactement « le bénéficiaire appartient au praticien connecté » ;
--   2. chaque règle gardée ou retirée a exactement le texte attendu (espaces et préfixe « public. »
--      normalisés) ; une dérive hors migration arrête tout ;
--   3. aucune ligne des 5 tables rattachées ne porte un praticien_id différent de celui de son
--      bénéficiaire (comptes par table dans le message, sans aucune donnée).
-- Contrôle final : exactement une règle par table, au texte attendu, RLS active. La règle
-- service_role_acces_serveur, posée par clevercloud/sql/05_service_role_sans_bypassrls.sql sur la cible
-- HDS, n'est pas comptée, et seulement si elle est exactement celle-là (service_role, FOR ALL, true).
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable : une fois appliqué, le bloc
-- ne fait que les contrôles. Aucune table créée, aucun privilège modifié.

DO $migration$
DECLARE
  v_table text;
  v_nb integer;
  v_ecarts text := '';
  v_restent boolean;
  v_tables constant text[] := ARRAY['bilans', 'contrats', 'comptes_rendus_seances', 'programmes', 'seances', 'participants'];
  -- Textes attendus (pg_policies, espaces et « public. » normalisés), par table :
  --   prefixe : préfixe des 4 règles retirées ;
  --   ecriture : contrôle d'écriture de <prefixe>_insert et <prefixe>_update ;
  --   lecture_avant / ecriture_avant : acces_beneficiaire_<t> avant la migration ;
  --   lecture_apres / ecriture_apres : acces_beneficiaire_<t> après.
  v_a jsonb := jsonb_build_object(
    'bilans', jsonb_build_object('prefixe', 'bilans',
      'ecriture', '((praticien_id = auth.uid()) AND acces_participant(participant_id))',
      'lecture_avant', 'acces_participant(participant_id)',
      'ecriture_avant', 'acces_participant(participant_id)',
      'lecture_apres', 'acces_participant(participant_id)',
      'ecriture_apres', '(acces_participant(participant_id) AND ((praticien_id IS NULL) OR (praticien_id = auth.uid())))'),
    'contrats', jsonb_build_object('prefixe', 'contrats',
      'ecriture', '((praticien_id = auth.uid()) AND acces_participant(participant_id))',
      'lecture_avant', 'acces_participant(participant_id)',
      'ecriture_avant', 'acces_participant(participant_id)',
      'lecture_apres', 'acces_participant(participant_id)',
      'ecriture_apres', '(acces_participant(participant_id) AND ((praticien_id IS NULL) OR (praticien_id = auth.uid())))'),
    'comptes_rendus_seances', jsonb_build_object('prefixe', 'crs',
      'ecriture', '((praticien_id = auth.uid()) AND acces_participant(participant_id))',
      'lecture_avant', 'acces_participant(participant_id)',
      'ecriture_avant', 'acces_participant(participant_id)',
      'lecture_apres', 'acces_participant(participant_id)',
      'ecriture_apres', '(acces_participant(participant_id) AND ((praticien_id IS NULL) OR (praticien_id = auth.uid())))'),
    'programmes', jsonb_build_object('prefixe', 'programmes',
      'ecriture', '((praticien_id = auth.uid()) AND acces_participant(participant_id))',
      'lecture_avant', 'acces_participant(participant_id)',
      'ecriture_avant', 'acces_participant(participant_id)',
      'lecture_apres', 'acces_participant(participant_id)',
      'ecriture_apres', '(acces_participant(participant_id) AND ((praticien_id IS NULL) OR (praticien_id = auth.uid())))'),
    'seances', jsonb_build_object('prefixe', 'seances',
      'ecriture', '((praticien_id = auth.uid()) AND acces_participant(participant_id) AND ((contrat_id IS NULL) OR (EXISTS ( SELECT 1 FROM contrats k WHERE (k.id = seances.contrat_id)))))',
      'lecture_avant', 'acces_participant(participant_id)',
      'ecriture_avant', '(acces_participant(participant_id) AND ((contrat_id IS NULL) OR (EXISTS ( SELECT 1 FROM contrats k WHERE (k.id = seances.contrat_id)))))',
      'lecture_apres', 'acces_participant(participant_id)',
      'ecriture_apres', '(acces_participant(participant_id) AND ((contrat_id IS NULL) OR (EXISTS ( SELECT 1 FROM contrats k WHERE (k.id = seances.contrat_id)))) AND ((praticien_id IS NULL) OR (praticien_id = auth.uid())))'),
    'participants', jsonb_build_object('prefixe', 'participants',
      'ecriture', '((praticien_id = auth.uid()) AND ((structure_id IS NULL) OR (EXISTS ( SELECT 1 FROM structures st WHERE (st.id = participants.structure_id)))))',
      'lecture_avant', 'acces_participant(id)',
      'ecriture_avant', '(acces_participant(id) AND ((structure_id IS NULL) OR (EXISTS ( SELECT 1 FROM structures st WHERE (st.id = participants.structure_id)))))',
      'lecture_apres', '(praticien_id = auth.uid())',
      'ecriture_apres', '((praticien_id = auth.uid()) AND ((structure_id IS NULL) OR (EXISTS ( SELECT 1 FROM structures st WHERE (st.id = participants.structure_id)))))'));
  -- Programmes : textes de 20261216110000_programme_regles_doublons.sql.
  v_prog jsonb := jsonb_build_object(
    'programme_seances', jsonb_build_object(
      'garde', '(EXISTS ( SELECT 1 FROM programmes pr WHERE ((pr.id = programme_seances.programme_id) AND acces_participant(pr.participant_id))))',
      'crud_nom', 'praticien_crud_seances',
      'crud', '(EXISTS ( SELECT 1 FROM programmes p WHERE ((p.id = programme_seances.programme_id) AND (p.praticien_id = auth.uid()))))'),
    'programme_exercices', jsonb_build_object(
      'garde', '(EXISTS ( SELECT 1 FROM (programme_seances ps JOIN programmes pr ON ((pr.id = ps.programme_id))) WHERE ((ps.id = programme_exercices.seance_id) AND acces_participant(pr.participant_id))))',
      'crud_nom', 'praticien_crud_exercices',
      'crud', '(EXISTS ( SELECT 1 FROM (programme_seances s JOIN programmes p ON ((p.id = s.programme_id))) WHERE ((s.id = programme_exercices.seance_id) AND (p.praticien_id = auth.uid()))))'),
    'programme_planning', jsonb_build_object(
      'garde', '(EXISTS ( SELECT 1 FROM programmes pr WHERE ((pr.id = programme_planning.programme_id) AND acces_participant(pr.participant_id))))',
      'crud_nom', 'praticien_crud_planning',
      'crud', '(EXISTS ( SELECT 1 FROM programmes p WHERE ((p.id = programme_planning.programme_id) AND (p.praticien_id = auth.uid()))))'));
BEGIN
  -- Textes de pg_policies indépendants du search_path de la session (revue de sécurité du 2026-12-16).
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  -- ---------- 0. programme_* : praticien_crud_* absente ou exacte, acces_beneficiaire_programme_* exacte ----------
  FOREACH v_table IN ARRAY ARRAY['programme_seances', 'programme_exercices', 'programme_planning'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = 'acces_beneficiaire_' || v_table
        AND p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
        AND regexp_replace(regexp_replace(p.qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_prog -> v_table ->> 'garde'
        AND regexp_replace(regexp_replace(p.with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_prog -> v_table ->> 'garde'
    ) THEN
      RAISE EXCEPTION 'Règle acces_beneficiaire_% absente ou différente de l''attendu : rien n''est modifié', v_table;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = v_prog -> v_table ->> 'crud_nom'
        AND NOT (
          p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE'
          AND regexp_replace(regexp_replace(p.qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_prog -> v_table ->> 'crud'
          AND regexp_replace(regexp_replace(p.with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_prog -> v_table ->> 'crud'
        )
    ) THEN
      RAISE EXCEPTION 'Règle % différente de l''attendu : rien n''est modifié', v_prog -> v_table ->> 'crud_nom';
    END IF;
  END LOOP;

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
    -- Les 4 règles à retirer : chacune absente, ou exactement au texte attendu.
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table
        AND p.policyname IN (v_a -> v_table ->> 'prefixe' || '_select', v_a -> v_table ->> 'prefixe' || '_insert',
                             v_a -> v_table ->> 'prefixe' || '_update', v_a -> v_table ->> 'prefixe' || '_delete')
        AND NOT (
          p.permissive = 'PERMISSIVE' AND p.roles = '{public}'
          AND p.policyname = v_a -> v_table ->> 'prefixe' || '_' || lower(p.cmd)
          AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g')
              = CASE WHEN p.cmd = 'INSERT' THEN '' ELSE '(praticien_id = auth.uid())' END
          AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g')
              = CASE WHEN p.cmd IN ('INSERT', 'UPDATE') THEN v_a -> v_table ->> 'ecriture' ELSE '' END
        )
    ) THEN
      RAISE EXCEPTION 'Une règle %_* de % est différente de l''attendu : rien n''est modifié',
        v_a -> v_table ->> 'prefixe', v_table;
    END IF;

    -- La règle gardée : au texte d'avant, ou d'après (rejeu).
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = 'acces_beneficiaire_' || v_table
        AND p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
        AND (regexp_replace(regexp_replace(p.qual, '\s+', ' ', 'g'), 'public\.', '', 'g'),
             regexp_replace(regexp_replace(p.with_check, '\s+', ' ', 'g'), 'public\.', '', 'g'))
            IN ((v_a -> v_table ->> 'lecture_avant', v_a -> v_table ->> 'ecriture_avant'),
                (v_a -> v_table ->> 'lecture_apres', v_a -> v_table ->> 'ecriture_apres'))
    ) THEN
      RAISE EXCEPTION 'Règle acces_beneficiaire_% absente ou différente de l''attendu : rien n''est modifié', v_table;
    END IF;
  END LOOP;

  -- ---------- 3. données : aucune ligne au nom d'un autre praticien que celui de son bénéficiaire ----------
  -- Tant qu'une règle à retirer subsiste (au rejeu, l'équivalence n'est plus en jeu). Comptes seuls.
  SELECT EXISTS (
    SELECT 1 FROM pg_policies p, unnest(v_tables) t
    WHERE p.schemaname = 'public' AND p.tablename = t
      AND p.policyname IN (v_a -> t ->> 'prefixe' || '_select', v_a -> t ->> 'prefixe' || '_insert',
                           v_a -> t ->> 'prefixe' || '_update', v_a -> t ->> 'prefixe' || '_delete')
  ) INTO v_restent;
  IF v_restent THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      CONTINUE WHEN v_table = 'participants';
      EXECUTE format(
        'SELECT count(*) FROM public.%I t JOIN public.participants pa ON pa.id = t.participant_id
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
  DROP POLICY IF EXISTS "bilans_select" ON public.bilans;
  DROP POLICY IF EXISTS "bilans_insert" ON public.bilans;
  DROP POLICY IF EXISTS "bilans_update" ON public.bilans;
  DROP POLICY IF EXISTS "bilans_delete" ON public.bilans;
  ALTER POLICY "acces_beneficiaire_bilans" ON public.bilans
    WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));

  DROP POLICY IF EXISTS "contrats_select" ON public.contrats;
  DROP POLICY IF EXISTS "contrats_insert" ON public.contrats;
  DROP POLICY IF EXISTS "contrats_update" ON public.contrats;
  DROP POLICY IF EXISTS "contrats_delete" ON public.contrats;
  ALTER POLICY "acces_beneficiaire_contrats" ON public.contrats
    WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));

  DROP POLICY IF EXISTS "crs_select" ON public.comptes_rendus_seances;
  DROP POLICY IF EXISTS "crs_insert" ON public.comptes_rendus_seances;
  DROP POLICY IF EXISTS "crs_update" ON public.comptes_rendus_seances;
  DROP POLICY IF EXISTS "crs_delete" ON public.comptes_rendus_seances;
  ALTER POLICY "acces_beneficiaire_comptes_rendus_seances" ON public.comptes_rendus_seances
    WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));

  DROP POLICY IF EXISTS "programmes_select" ON public.programmes;
  DROP POLICY IF EXISTS "programmes_insert" ON public.programmes;
  DROP POLICY IF EXISTS "programmes_update" ON public.programmes;
  DROP POLICY IF EXISTS "programmes_delete" ON public.programmes;
  ALTER POLICY "acces_beneficiaire_programmes" ON public.programmes
    WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));

  DROP POLICY IF EXISTS "seances_select" ON public.seances;
  DROP POLICY IF EXISTS "seances_insert" ON public.seances;
  DROP POLICY IF EXISTS "seances_update" ON public.seances;
  DROP POLICY IF EXISTS "seances_delete" ON public.seances;
  ALTER POLICY "acces_beneficiaire_seances" ON public.seances
    WITH CHECK (
      public.acces_participant(participant_id)
      AND (contrat_id IS NULL OR EXISTS (SELECT 1 FROM public.contrats k WHERE k.id = contrat_id))
      AND (praticien_id IS NULL OR praticien_id = auth.uid())
    );

  DROP POLICY IF EXISTS "participants_select" ON public.participants;
  DROP POLICY IF EXISTS "participants_insert" ON public.participants;
  DROP POLICY IF EXISTS "participants_update" ON public.participants;
  DROP POLICY IF EXISTS "participants_delete" ON public.participants;
  ALTER POLICY "acces_beneficiaire_participants" ON public.participants
    USING (praticien_id = auth.uid())
    WITH CHECK (
      praticien_id = auth.uid()
      AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id))
    );

  DROP POLICY IF EXISTS "praticien_crud_seances" ON public.programme_seances;
  DROP POLICY IF EXISTS "praticien_crud_exercices" ON public.programme_exercices;
  DROP POLICY IF EXISTS "praticien_crud_planning" ON public.programme_planning;

  -- ---------- 5. contrôle final ----------
  FOREACH v_table IN ARRAY ARRAY['programme_seances', 'programme_exercices', 'programme_planning'] LOOP
    SELECT count(*) INTO v_nb FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
      AND NOT (policyname = 'service_role_acces_serveur' AND roles = '{service_role}' AND cmd = 'ALL'
               AND permissive = 'PERMISSIVE' AND qual = 'true' AND with_check = 'true');
    IF v_nb <> 1 OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
                                  AND policyname = 'acces_beneficiaire_' || v_table) THEN
      RAISE EXCEPTION '% : % règle(s), attendu exactement acces_beneficiaire_%', v_table, v_nb, v_table;
    END IF;
  END LOOP;

  FOREACH v_table IN ARRAY v_tables LOOP
    SELECT count(*) INTO v_nb FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
      AND NOT (policyname = 'service_role_acces_serveur' AND roles = '{service_role}' AND cmd = 'ALL'
               AND permissive = 'PERMISSIVE' AND qual = 'true' AND with_check = 'true');
    IF v_nb <> 1 OR NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = v_table AND p.policyname = 'acces_beneficiaire_' || v_table
        AND p.cmd = 'ALL' AND p.permissive = 'PERMISSIVE' AND p.roles = '{authenticated}'
        AND regexp_replace(regexp_replace(p.qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'lecture_apres'
        AND regexp_replace(regexp_replace(p.with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_a -> v_table ->> 'ecriture_apres'
    ) THEN
      RAISE EXCEPTION '% : % règle(s), attendu exactement acces_beneficiaire_% au texte prévu', v_table, v_nb, v_table;
    END IF;

    IF NOT (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = v_table) THEN
      RAISE EXCEPTION '% : RLS désactivée', v_table;
    END IF;
  END LOOP;
END
$migration$;
