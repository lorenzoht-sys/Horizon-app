-- Retrait de trois règles d'accès en double sur les programmes des bénéficiaires (audit du 2026-12-15,
-- préparation de la migration HDS : moins de règles à relire et à transférer, même résultat).
--
-- programme_seances, programme_exercices et programme_planning portent chacune trois règles,
-- toutes « FOR ALL » (lecture, ajout, modification, suppression) :
--   - acces_beneficiaire_<table> (ex-orga_acces_*, renommée le 2026-12-01) : le programme appartient à un
--     bénéficiaire dont le praticien connecté est propriétaire, par public.acces_participant ;
--   - praticien_gere_programme_<table> : la même condition, écrite à la main (jointure sur
--     participants, praticien_id = auth.uid()) ;
--   - praticien_crud_<table> : le PROGRAMME appartient au praticien connecté (programmes.praticien_id).
--
-- Les deux premières disent exactement la même chose. Seul le rôle visé diffère (authenticated contre
-- PUBLIC) : pour anon, auth.uid() est vide et praticien_gere_* ne laisse rien passer. Retirer
-- praticien_gere_* ne change donc aucun accès. Vérifié dans une base jetable avec ces règles et un jeu
-- de données piégé (programme dont le propriétaire diffère de celui du bénéficiaire, programme sans
-- propriétaire) : lignes visibles et écritures permises identiques avant et après, pour chaque praticien.
--
-- praticien_crud_* est GARDÉE : elle ne dit pas la même chose. La retirer suppose d'abord de garantir que
-- programmes.praticien_id vaut toujours le praticien du bénéficiaire (reprise des données), comme l'a
-- montré le garde-fou de 20261201150000_retrait_organisations.sql sur staging.
--
-- Garde-fou (revue de sécurité du 2026-12-15) : avant tout retrait, le bloc compare au texte attendu,
-- espaces et préfixe « public. » normalisés, la règle gardée, la règle retirée, praticien_crud_* et le
-- corps de public.acces_participant. Une dérive (modification hors migration, version future de la
-- fonction) arrête tout sans rien retirer : l'équivalence n'est alors plus démontrée.
--
-- Un seul bloc, sans table temporaire (le SQL Editor de Supabase ne les garde pas d'une instruction à
-- l'autre). Rejouable : une fois les règles retirées, le bloc ne fait que les contrôles. Aucune table
-- créée, aucun privilège modifié.

DO $migration$
DECLARE
  v_table text;
  v_nb integer;
  v_attendu jsonb := jsonb_build_object(
    'programme_seances', jsonb_build_object(
      'garde', '(EXISTS ( SELECT 1 FROM programmes pr WHERE ((pr.id = programme_seances.programme_id) AND acces_participant(pr.participant_id))))',
      'retire', '(programme_id IN ( SELECT pr.id FROM (programmes pr JOIN participants pa ON ((pa.id = pr.participant_id))) WHERE (pa.praticien_id = auth.uid())))',
      'crud_nom', 'praticien_crud_seances',
      'crud', '(EXISTS ( SELECT 1 FROM programmes p WHERE ((p.id = programme_seances.programme_id) AND (p.praticien_id = auth.uid()))))'),
    'programme_exercices', jsonb_build_object(
      'garde', '(EXISTS ( SELECT 1 FROM (programme_seances ps JOIN programmes pr ON ((pr.id = ps.programme_id))) WHERE ((ps.id = programme_exercices.seance_id) AND acces_participant(pr.participant_id))))',
      'retire', '(seance_id IN ( SELECT ps.id FROM ((programme_seances ps JOIN programmes pr ON ((pr.id = ps.programme_id))) JOIN participants pa ON ((pa.id = pr.participant_id))) WHERE (pa.praticien_id = auth.uid())))',
      'crud_nom', 'praticien_crud_exercices',
      'crud', '(EXISTS ( SELECT 1 FROM (programme_seances s JOIN programmes p ON ((p.id = s.programme_id))) WHERE ((s.id = programme_exercices.seance_id) AND (p.praticien_id = auth.uid()))))'),
    'programme_planning', jsonb_build_object(
      'garde', '(EXISTS ( SELECT 1 FROM programmes pr WHERE ((pr.id = programme_planning.programme_id) AND acces_participant(pr.participant_id))))',
      'retire', '(programme_id IN ( SELECT pr.id FROM (programmes pr JOIN participants pa ON ((pa.id = pr.participant_id))) WHERE (pa.praticien_id = auth.uid())))',
      'crud_nom', 'praticien_crud_planning',
      'crud', '(EXISTS ( SELECT 1 FROM programmes p WHERE ((p.id = programme_planning.programme_id) AND (p.praticien_id = auth.uid()))))'));
BEGIN
  -- ---------- garde-fous : rien n'est retiré si l'un d'eux échoue ----------
  -- 1. acces_participant : « le bénéficiaire appartient au praticien connecté », rien de plus étroit.
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid = f.pronamespace
    WHERE n.nspname = 'public' AND f.proname = 'acces_participant'
      AND pg_get_function_identity_arguments(f.oid) = 'p_participant_id uuid'
      AND f.prosecdef AND array_to_string(f.proconfig, ',') LIKE '%search_path%'
      AND btrim(regexp_replace(f.prosrc, '\s+', ' ', 'g'))
          = 'SELECT EXISTS ( SELECT 1 FROM participants p WHERE p.id = p_participant_id AND p.praticien_id = auth.uid() );'
  ) THEN
    RAISE EXCEPTION 'public.acces_participant différente de l''attendu : rien n''est retiré';
  END IF;

  FOREACH v_table IN ARRAY ARRAY['programme_seances', 'programme_exercices', 'programme_planning'] LOOP
    -- 2. La règle gardée, à l'identique.
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = v_table AND policyname = 'acces_beneficiaire_' || v_table
        AND cmd = 'ALL' AND permissive = 'PERMISSIVE' AND roles = '{authenticated}'
        AND regexp_replace(regexp_replace(qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_attendu -> v_table ->> 'garde'
        AND regexp_replace(regexp_replace(with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_attendu -> v_table ->> 'garde'
    ) THEN
      RAISE EXCEPTION 'Règle acces_beneficiaire_% absente ou différente de l''attendu : rien n''est retiré', v_table;
    END IF;

    -- 3. La règle retirée, si elle est encore là, est bien celle dont l'équivalence est démontrée.
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
                 AND policyname = 'praticien_gere_' || v_table)
       AND NOT EXISTS (
         SELECT 1 FROM pg_policies
         WHERE schemaname = 'public' AND tablename = v_table AND policyname = 'praticien_gere_' || v_table
           AND cmd = 'ALL' AND permissive = 'PERMISSIVE'
           AND regexp_replace(regexp_replace(qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_attendu -> v_table ->> 'retire'
           AND regexp_replace(regexp_replace(with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_attendu -> v_table ->> 'retire'
       ) THEN
      RAISE EXCEPTION 'Règle praticien_gere_% différente de l''attendu : rien n''est retiré', v_table;
    END IF;

    -- 4. praticien_crud_*, gardée, à l'identique.
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = v_table AND policyname = v_attendu -> v_table ->> 'crud_nom'
        AND cmd = 'ALL' AND permissive = 'PERMISSIVE'
        AND regexp_replace(regexp_replace(qual, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_attendu -> v_table ->> 'crud'
        AND regexp_replace(regexp_replace(with_check, '\s+', ' ', 'g'), 'public\.', '', 'g') = v_attendu -> v_table ->> 'crud'
    ) THEN
      RAISE EXCEPTION 'Règle % absente ou différente de l''attendu : rien n''est retiré', v_attendu -> v_table ->> 'crud_nom';
    END IF;
  END LOOP;

  DROP POLICY IF EXISTS "praticien_gere_programme_seances" ON public.programme_seances;
  DROP POLICY IF EXISTS "praticien_gere_programme_exercices" ON public.programme_exercices;
  DROP POLICY IF EXISTS "praticien_gere_programme_planning" ON public.programme_planning;

  -- ---------- contrôle final ----------
  FOREACH v_table IN ARRAY ARRAY['programme_seances', 'programme_exercices', 'programme_planning'] LOOP
    SELECT count(*) INTO v_nb FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table;
    IF v_nb <> 2 OR NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
        AND policyname = 'acces_beneficiaire_' || v_table)
    OR NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
        AND policyname = v_attendu -> v_table ->> 'crud_nom') THEN
      RAISE EXCEPTION '% : % règles, attendu exactement acces_beneficiaire_% et %',
        v_table, v_nb, v_table, v_attendu -> v_table ->> 'crud_nom';
    END IF;

    IF NOT (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = v_table) THEN
      RAISE EXCEPTION '% : RLS désactivée', v_table;
    END IF;
  END LOOP;
END
$migration$;
