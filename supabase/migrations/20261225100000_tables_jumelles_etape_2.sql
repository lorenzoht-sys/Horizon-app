-- Tables jumelles réunies, étape 2 sur 2 (2026-12-25) : 52 tables vers 46.
--
-- ⚠️ IRRÉVERSIBLE : retire six tables et la colonne contrats.exclure_tournee (plus aucun usage depuis #351).
-- Ordre : sauvegarde vérifiée, étape 1 (20261224100000) appliquée, code qui lit les nouvelles tables EN LIGNE,
-- puis ce fichier. Il s'arrête sans rien changer s'il manque une seule ligne. Rejouable.

DO $avant$
DECLARE v_manque integer; v_desabonnes integer;
BEGIN
  IF to_regclass('public.activites_autonomes') IS NULL OR to_regclass('public.activites_autonomes_resultats') IS NULL THEN
    RAISE EXCEPTION 'Tables jumelles, étape 2 : appliquer d''abord l''étape 1 (20261224100000)';
  END IF;
  IF to_regclass('public.tests_etalons_activations') IS NULL THEN RETURN; END IF;

  LOCK TABLE public.tests_etalons_activations, public.exercices_libres_activations, public.tests_etalons_resultats,
             public.exercices_libres_validations, public.praticien_push_subscriptions, public.structure_access_logs IN ACCESS EXCLUSIVE MODE;

  -- Présence seulement, pas égalité : depuis le déploiement, la nouvelle table est la seule à jour.
  SELECT
    (SELECT count(*) FROM public.tests_etalons_activations t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes a WHERE a.type = 'test' AND a.participant_id = t.participant_id AND a.reference = t.test_id))
  + (SELECT count(*) FROM public.exercices_libres_activations t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes a WHERE a.type = 'exercice' AND a.participant_id = t.participant_id AND a.reference = t.exercice_id))
  + (SELECT count(*) FROM public.tests_etalons_resultats t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes_resultats r WHERE r.id = t.id))
  + (SELECT count(*) FROM public.exercices_libres_validations t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes_resultats r WHERE r.type = 'exercice' AND r.participant_id = t.participant_id AND r.reference = t.exercice_id AND r.date = t.date))
  + (SELECT count(*) FROM public.structure_access_logs t WHERE NOT EXISTS (SELECT 1 FROM public.audit_logs a WHERE a.event_type = 'structure_acces' AND a.metadata ->> 'ancien_id' = t.id::text))
  INTO v_manque;
  IF v_manque > 0 THEN
    RAISE EXCEPTION 'Tables jumelles, étape 2 : % ligne(s) absente(s) des nouvelles tables, rien n''est retiré', v_manque;
  END IF;
  -- Un appareil absent de la nouvelle table s'est désabonné depuis (ou son abonnement a expiré) : normal, signalé.
  SELECT count(*) INTO v_desabonnes FROM public.praticien_push_subscriptions t
   WHERE NOT EXISTS (SELECT 1 FROM public.push_subscriptions p WHERE p.praticien_id = t.praticien_id AND p.endpoint = t.endpoint);
  RAISE NOTICE 'Appareils de praticiens désabonnés depuis l''étape 1 : %', v_desabonnes;

  -- Sans CASCADE : une dépendance imprévue arrête tout.
  DROP TABLE public.tests_etalons_activations;
  DROP TABLE public.exercices_libres_activations;
  DROP TABLE public.tests_etalons_resultats;
  DROP TABLE public.exercices_libres_validations;
  DROP TABLE public.praticien_push_subscriptions;
  DROP TABLE public.structure_access_logs;
END
$avant$;

DROP FUNCTION IF EXISTS public.recopier_table_jumelle();
ALTER TABLE public.contrats DROP COLUMN IF EXISTS exclure_tournee;

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_restes text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_restes
    FROM unnest(ARRAY['tests_etalons_activations', 'exercices_libres_activations', 'tests_etalons_resultats', 'exercices_libres_validations',
                      'praticien_push_subscriptions', 'structure_access_logs']) t WHERE to_regclass('public.' || t) IS NOT NULL;
  IF v_restes IS NOT NULL THEN RAISE EXCEPTION 'Tables jumelles, étape 2 : encore là : %', v_restes; END IF;
  SELECT string_agg(p.proname, ', ') INTO v_restes FROM pg_catalog.pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prosrc ~ '(tests_etalons_(activations|resultats)|exercices_libres_(activations|validations)|praticien_push_subscriptions|structure_access_logs|exclure_tournee)';
  IF v_restes IS NOT NULL THEN RAISE EXCEPTION 'Tables jumelles, étape 2 : fonctions qui citent encore les anciens objets : %', v_restes; END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = 'public.contrats'::regclass AND attname = 'exclure_tournee' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Tables jumelles, étape 2 : contrats.exclure_tournee est encore là';
  END IF;
END
$controle$;
