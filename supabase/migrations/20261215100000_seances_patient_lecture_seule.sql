-- Séances réalisées par le bénéficiaire : lecture seule pour les praticiens (2026-12-15).
--
-- seances_patient et exercices_realises journalisent ce que le BÉNÉFICIAIRE a fait depuis son
-- espace (séance cochée, exercices réalisés). Relecture du code réel au 2026-12-15 :
--   * la seule écriture applicative est la route api/patient/seance.ts, en service_role ;
--   * le front praticien ne fait que lire (src/hooks/useProgrammeV2.ts,
--     src/lib/acces/programmesV2.ts, src/lib/acces/assistant.ts, src/lib/suiviBeneficiaire.ts) ;
--   * aucune fonction SQL n'y écrit ; les scripts de staging et l'e2e passent par service_role.
-- Les droits d'écriture accordés jusqu'ici à authenticated (4 règles FOR ALL par table, dont
-- trois héritées du schéma de départ, et GRANT ALL) ne sont utilisés par aucun chemin
-- applicatif : on les retire (moindre privilège). Ce journal n'est écrit que par le serveur.
--
-- Ce que fait la migration, table par table :
--   * les trois règles héritées (patient_gere_*, praticien_gere_*, praticien_voit_*) sont
--     retirées. Leur condition (le bénéficiaire appartient au praticien connecté) est exactement
--     celle de public.acces_participant, que porte déjà la règle acces_beneficiaire_* ;
--   * acces_beneficiaire_* est recréée en FOR SELECT, TO authenticated, avec la MÊME condition
--     de lecture qu'avant (relevée en base au moment de l'exécution et comparée à la fin) ;
--   * authenticated ne garde que SELECT ; anon n'a rien ; service_role garde tout.
--
-- Effet attendu côté application : aucun. Les lectures du praticien sont inchangées. Les
-- suppressions en cascade (programme, séance de programme ou bénéficiaire supprimé) ne
-- passent pas par les droits du praticien : PostgreSQL exécute les actions des clés étrangères
-- avec les droits du propriétaire de la table, hors RLS.
--
-- Aucune table nouvelle. Idempotente (DROP POLICY IF EXISTS puis CREATE POLICY ; REVOKE et
-- GRANT rejouables). Bloc de contrôle final : toute la transaction est annulée si l'état
-- attendu n'est pas atteint.
--
-- Un seul bloc DO (réécrit le 2026-12-15, après application) : la première version relevait
-- les conditions de lecture dans une table temporaire, que le SQL Editor de Supabase ne voyait
-- plus d'une instruction à l'autre (erreur 42P01 sur staging, rien n'avait été modifié). C'est
-- cette version en un bloc qui a été appliquée sur staging puis en production ; le résultat en
-- base est identique, et le bloc est atomique quel que soit l'outil qui l'exécute.

DO $migration$
DECLARE
  t            text;
  v_avant_sp   text;
  v_avant_er   text;
  v_avant      text;
  v_politiques text;
  v_pol        record;
BEGIN
  SELECT qual INTO v_avant_sp FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'seances_patient' AND policyname = 'acces_beneficiaire_seances_patient';
  SELECT qual INTO v_avant_er FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'exercices_realises' AND policyname = 'acces_beneficiaire_exercices_realises';
  IF v_avant_sp IS NULL OR v_avant_er IS NULL THEN
    RAISE EXCEPTION 'Lecture seule séances patient : règles acces_beneficiaire_* introuvables, schéma inattendu (rien n''a été modifié)';
  END IF;

  DROP POLICY IF EXISTS "patient_gere_ses_seances" ON public.seances_patient;
  DROP POLICY IF EXISTS "praticien_gere_seances_patient" ON public.seances_patient;
  DROP POLICY IF EXISTS "praticien_voit_seances_patient" ON public.seances_patient;
  DROP POLICY IF EXISTS "acces_beneficiaire_seances_patient" ON public.seances_patient;
  CREATE POLICY "acces_beneficiaire_seances_patient" ON public.seances_patient
    FOR SELECT TO authenticated
    USING (public.acces_participant(participant_id));

  DROP POLICY IF EXISTS "patient_gere_ses_exercices" ON public.exercices_realises;
  DROP POLICY IF EXISTS "praticien_gere_exercices_realises" ON public.exercices_realises;
  DROP POLICY IF EXISTS "praticien_voit_exercices_realises" ON public.exercices_realises;
  DROP POLICY IF EXISTS "acces_beneficiaire_exercices_realises" ON public.exercices_realises;
  CREATE POLICY "acces_beneficiaire_exercices_realises" ON public.exercices_realises
    FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.seances_patient sp
                    WHERE sp.id = exercices_realises.seance_patient_id
                      AND public.acces_participant(sp.participant_id)));

  REVOKE ALL ON TABLE public.seances_patient, public.exercices_realises FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON TABLE public.seances_patient, public.exercices_realises TO authenticated;
  GRANT ALL ON TABLE public.seances_patient, public.exercices_realises TO service_role;

  FOREACH t IN ARRAY ARRAY['seances_patient', 'exercices_realises'] LOOP
    SELECT string_agg(policyname || ':' || cmd, ',' ORDER BY policyname) INTO v_politiques
      FROM pg_policies WHERE schemaname = 'public' AND tablename = t;
    IF v_politiques IS DISTINCT FROM 'acces_beneficiaire_' || t || ':SELECT' THEN
      RAISE EXCEPTION 'Lecture seule séances patient : règles de % inattendues : %', t, v_politiques;
    END IF;

    SELECT permissive, roles::text AS roles, qual, with_check INTO v_pol
      FROM pg_policies WHERE schemaname = 'public' AND tablename = t;
    v_avant := CASE t WHEN 'seances_patient' THEN v_avant_sp ELSE v_avant_er END;
    IF v_pol.permissive IS DISTINCT FROM 'PERMISSIVE' OR v_pol.roles IS DISTINCT FROM '{authenticated}'
       OR v_pol.with_check IS NOT NULL OR v_pol.qual IS DISTINCT FROM v_avant THEN
      RAISE EXCEPTION 'Lecture seule séances patient : portée de la lecture de % modifiée : % % USING % (avant : %)',
        t, v_pol.permissive, v_pol.roles, v_pol.qual, v_avant;
    END IF;

    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass) THEN
      RAISE EXCEPTION 'Lecture seule séances patient : RLS désactivée sur %', t;
    END IF;

    IF NOT has_table_privilege('authenticated', 'public.' || t, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || t, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR has_table_privilege('anon', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR NOT has_table_privilege('service_role', 'public.' || t, 'SELECT')
       OR NOT has_table_privilege('service_role', 'public.' || t, 'INSERT')
       OR NOT has_table_privilege('service_role', 'public.' || t, 'UPDATE')
       OR NOT has_table_privilege('service_role', 'public.' || t, 'DELETE') THEN
      RAISE EXCEPTION 'Lecture seule séances patient : privilèges de table inattendus sur %', t;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_attribute a, aclexplode(a.attacl) x
                WHERE a.attrelid = ('public.' || t)::regclass AND a.attacl IS NOT NULL
                  AND x.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole)) THEN
      RAISE EXCEPTION 'Lecture seule séances patient : droit par colonne restant sur %', t;
    END IF;
  END LOOP;
END
$migration$;
