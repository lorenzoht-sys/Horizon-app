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
-- Un seul bloc, sans table temporaire (le SQL Editor de Supabase ne les garde pas d'une instruction à
-- l'autre). Rejouable : une fois les règles retirées, le bloc ne fait que les contrôles. Aucune table
-- créée, aucun privilège modifié.

DO $migration$
DECLARE
  v_table text;
  v_nb integer;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['programme_seances', 'programme_exercices', 'programme_planning'] LOOP
    -- La règle qui reste doit exister AVANT le retrait, sinon on fermerait l'accès.
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = v_table
        AND policyname = 'acces_beneficiaire_' || v_table
        AND cmd = 'ALL' AND permissive = 'PERMISSIVE' AND roles = '{authenticated}'
        AND qual LIKE '%acces_participant%' AND with_check LIKE '%acces_participant%'
    ) THEN
      RAISE EXCEPTION 'Règle acces_beneficiaire_% absente ou différente de l''attendu : rien n''est retiré', v_table;
    END IF;
  END LOOP;

  DROP POLICY IF EXISTS "praticien_gere_programme_seances" ON public.programme_seances;
  DROP POLICY IF EXISTS "praticien_gere_programme_exercices" ON public.programme_exercices;
  DROP POLICY IF EXISTS "praticien_gere_programme_planning" ON public.programme_planning;

  -- ---------- contrôle final ----------
  FOREACH v_table IN ARRAY ARRAY['programme_seances', 'programme_exercices', 'programme_planning'] LOOP
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
                 AND policyname = 'praticien_gere_' || v_table) THEN
      RAISE EXCEPTION 'praticien_gere_% toujours présente', v_table;
    END IF;

    SELECT count(*) INTO v_nb FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table;
    IF v_nb <> 2 THEN
      RAISE EXCEPTION '% : % règles au lieu de 2 (acces_beneficiaire_* et praticien_crud_*)', v_table, v_nb;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
                     AND policyname = 'acces_beneficiaire_' || v_table)
       OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
                        AND policyname LIKE 'praticien\_crud\_%') THEN
      RAISE EXCEPTION '% : règle restante inattendue', v_table;
    END IF;

    IF NOT (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = v_table) THEN
      RAISE EXCEPTION '% : RLS désactivée', v_table;
    END IF;
  END LOOP;
END
$migration$;
