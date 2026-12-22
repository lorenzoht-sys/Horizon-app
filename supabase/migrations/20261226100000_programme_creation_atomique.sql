-- Création d'un programme en une seule transaction (2026-12-26).
--
-- Pourquoi : la modification passe par enregistrer_programme depuis le 14/12, mais la CRÉATION envoyait encore
-- une requête par séance, par exercice et par jour. Une erreur en route était seulement journalisée : l'écran
-- annonçait « Programme créé et partagé » et le bénéficiaire recevait un programme incomplet.
--
-- creer_programme insère la ligne du programme puis appelle enregistrer_programme : mêmes contrôles, mêmes
-- champs, un seul endroit qui sait écrire un programme. Toute erreur annule l'ensemble.
--
-- SECURITY INVOKER : la RLS du praticien s'applique. L'ancienne version de l'application n'appelle pas cette
-- fonction : la migration doit PRÉCÉDER le déploiement du code. Aucune table modifiée. Idempotente.

CREATE OR REPLACE FUNCTION public.creer_programme(p_participant_id uuid, p_contenu jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_programme_id uuid;
  v_aujourdhui   date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF NOT coalesce(public.acces_participant(p_participant_id), false) THEN
    RAISE EXCEPTION 'Bénéficiaire introuvable' USING ERRCODE = 'no_data_found';
  END IF;
  IF nullif(btrim(p_contenu ->> 'nom'), '') IS NULL OR p_contenu ->> 'type' IS NULL THEN
    RAISE EXCEPTION 'Nom et type du programme obligatoires' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  INSERT INTO public.programmes (participant_id, nom, titre, type, actif, date_creation, date_debut, exercices, suivi_semaines)
  VALUES (p_participant_id, p_contenu ->> 'nom', p_contenu ->> 'nom', p_contenu ->> 'type', true, v_aujourdhui, v_aujourdhui, '[]'::jsonb, '[]'::jsonb)
  RETURNING id INTO v_programme_id;

  PERFORM public.enregistrer_programme(v_programme_id, p_contenu);
  RETURN v_programme_id;
END;
$fn$;

COMMENT ON FUNCTION public.creer_programme(uuid, jsonb) IS
  'Crée un programme complet (séances, exercices, planning) en une transaction, par enregistrer_programme.';

REVOKE ALL ON FUNCTION public.creer_programme(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.creer_programme(uuid, jsonb) TO authenticated;

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_execute text;
BEGIN
  IF (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = 'public.creer_programme(uuid, jsonb)'::regprocedure) THEN
    RAISE EXCEPTION 'Création de programme : la fonction doit être SECURITY INVOKER';
  END IF;
  IF to_regprocedure('public.enregistrer_programme(uuid, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Création de programme : enregistrer_programme est absente';
  END IF;
  SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ') INTO v_execute
    FROM pg_catalog.pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'public.creer_programme(uuid, jsonb)'::regprocedure AND a.grantee <> p.proowner;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Création de programme : EXECUTE accordé à [%], attendu [authenticated]', coalesce(v_execute, 'personne');
  END IF;
END
$controle$;
