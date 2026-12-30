-- Lecture des données d'un bénéficiaire : la règle d'accès vérifie une LISTE, une fois par requête, au lieu
-- d'appeler acces_participant() ligne par ligne ; et l'index manquant de seances (audit du 2026-12-30).
--
-- Pourquoi : essai local avec 200 praticiens et 600 000 séances fictives. Les séances d'une personne se lisaient en
-- 2,1 s, celles d'un praticien en 18 ms ; après cette migration, moins de 1 ms et environ 4 ms. Rien de visible au
-- volume actuel : on corrige tant que les tables sont petites (le verrou de l'index dure quelques millisecondes).
--
-- 1. Index seances (participant_id, date). Le seul index sur participant_id, seances_no_double_contrat_idx, est
--    partiel (statut <> 'annulee') : il ne sert ni à « toutes les séances de cette personne », ni à la suppression en
--    cascade. Les autres clés étrangères vers les tables qui grossissent ont déjà un index utilisable (partiel
--    « IS NOT NULL », que Postgres sait employer pour une égalité).
-- 2. Fonction mes_participants() : les bénéficiaires du praticien connecté. Même condition qu'acces_participant().
-- 3. Treize règles : USING acces_participant(participant_id) devient participant_id IN (SELECT mes_participants()).
--    WITH CHECK, commandes et rôles ne changent pas : une écriture porte sur peu de lignes, le gain y serait nul.
--
-- Pourquoi les droits sont identiques : acces_participant(x) est vrai si et seulement si x est l'identifiant d'un
-- participant dont praticien_id = auth.uid(), soit exactement l'appartenance à la liste. x vide : faux avant, NULL ou
-- faux maintenant, donc refusé dans les deux cas. SECURITY DEFINER comme acces_participant, pour ne pas dépendre des
-- règles de participants. L'égalité est vérifiée table par table dans tests/db/regles-par-liste.spec.ts.
--
-- Garde-fous : chaque règle doit être exactement au texte d'avant ou d'après, sinon aucune règle n'est modifiée (et rien
-- du tout dans une transaction, ce que fait scripts/sql-editeur.mjs). Attente de verrou limitée à 5 s : si l'application
-- écrit au même moment, la migration s'arrête et se relance, au lieu de bloquer les écrans. Rejouable.
-- Aucune table créée, aucune donnée modifiée. Retour arrière : ALTER POLICY … USING (acces_participant(participant_id)).

SELECT set_config('lock_timeout', '5s', false);

CREATE INDEX IF NOT EXISTS idx_seances_participant_id_date ON public.seances USING btree (participant_id, date);

CREATE OR REPLACE FUNCTION public.mes_participants()
RETURNS SETOF uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p.id FROM public.participants p WHERE p.praticien_id = auth.uid();
$function$;

COMMENT ON FUNCTION public.mes_participants() IS
  'Bénéficiaires du praticien connecté. Sert aux règles d''accès en lecture : évaluée une fois par requête.';

REVOKE ALL ON FUNCTION public.mes_participants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mes_participants() TO authenticated, service_role;

DO $migration$
DECLARE
  v_regle record;
  v_avant constant text := 'acces_participant(participant_id)';
  v_apres constant text := '(participant_id IN ( SELECT mes_participants() AS mes_participants))';
  v_attendues constant text[] := ARRAY[
    'activites_autonomes.acces_beneficiaire_activites_autonomes',
    'activites_autonomes_resultats.lecture_beneficiaire_activites_autonomes_resultats',
    'bilans.acces_beneficiaire_bilans',
    'comptes_rendus_seances.acces_beneficiaire_comptes_rendus_seances',
    'contrats.acces_beneficiaire_contrats',
    'documents_patient.acces_beneficiaire_documents_patient',
    'participations_cours_collectifs.acces_beneficiaire_participations_cours_collectifs',
    'programmes.acces_beneficiaire_programmes',
    'push_subscriptions.lecture_beneficiaire_push_subscriptions',
    'rappels_envoyes.lecture_beneficiaire_rappels_envoyes',
    'retours_seance.lecture_beneficiaire_retours_seance',
    'seances.acces_beneficiaire_seances',
    'seances_patient.acces_beneficiaire_seances_patient'];
  v_trouvees text[];
  v_droits text;
  v_colonnes text;
BEGIN
  -- Textes de pg_policies indépendants du search_path de la session (comme 20261217100000).
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  -- ---------- 1. garde-fou : l'ensemble exact des règles concernées ----------
  -- Comparé dans les deux sens, sans tri : l'ordre alphabétique dépend du serveur (échec vu en CI le 30/12/2026).
  v_trouvees := ARRAY(
    SELECT p.tablename || '.' || p.policyname FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g') IN (v_avant, v_apres));
  IF NOT (v_trouvees @> v_attendues AND v_trouvees <@ v_attendues) THEN
    RAISE EXCEPTION 'Règles différentes de l''attendu, rien n''est modifié. Trouvées : %', v_trouvees;
  END IF;

  -- ---------- 2. la lecture passe par la liste ----------
  FOR v_regle IN
    SELECT p.tablename, p.policyname FROM pg_policies p WHERE p.schemaname = 'public' AND p.qual = v_avant
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I USING (participant_id IN (SELECT public.mes_participants()))',
                   v_regle.policyname, v_regle.tablename);
  END LOOP;

  -- ---------- 3. contrôle final ----------
  v_trouvees := ARRAY(
    SELECT p.tablename || '.' || p.policyname FROM pg_policies p
    WHERE p.schemaname = 'public' AND regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g') = v_apres);
  IF NOT (v_trouvees @> v_attendues AND v_trouvees <@ v_attendues) THEN
    RAISE EXCEPTION 'Contrôle final : règles inattendues : %', v_trouvees;
  END IF;

  -- Bénéficiaires d'EXECUTE, propriétaire exclu (docs/REGLES.md : comparer un ensemble exact).
  SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ' ORDER BY a.grantee::regrole::text)
    INTO v_droits
    FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
   WHERE f.oid = 'public.mes_participants()'::regprocedure AND a.grantee <> f.proowner;
  IF v_droits IS DISTINCT FROM 'authenticated, service_role' THEN
    RAISE EXCEPTION 'Contrôle final : EXECUTE sur mes_participants() = [%]', coalesce(v_droits, 'personne');
  END IF;

  SELECT string_agg(a.attname, ',' ORDER BY k.n) INTO v_colonnes
    FROM pg_index i
    CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, n)
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
   WHERE i.indexrelid = to_regclass('public.idx_seances_participant_id_date')
     AND i.indrelid = 'public.seances'::regclass AND i.indisvalid AND i.indpred IS NULL;
  IF v_colonnes IS DISTINCT FROM 'participant_id,date' THEN
    RAISE EXCEPTION 'Contrôle final : index idx_seances_participant_id_date absent ou différent (%)', coalesce(v_colonnes, 'absent');
  END IF;
END
$migration$;

SELECT set_config('lock_timeout', '0', false);
