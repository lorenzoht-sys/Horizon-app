-- Modèles de programme : quatre tables vers une, étape 2 sur 2 (2026-12-23).
--
-- ⚠️ IRRÉVERSIBLE : retire programme_modele_seances, programme_modele_exercices et programme_modele_planning.
-- Ordre : sauvegarde vérifiée, étape 1 (20261222100000) appliquée, code qui lit `contenu` EN LIGNE, puis ce
-- fichier. Il s'arrête sans rien changer si un seul modèle diffère entre l'ancienne forme et la nouvelle.
--
-- enregistrer_modele écrit le document directement ; dupliquer_programme_modele le lit. Mêmes signatures,
-- mêmes droits, mêmes refus. Rejouable : sans les anciennes tables, seules les fonctions sont reposées.

DO $avant$
DECLARE v_ecarts integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = 'public.programmes_modeles'::regclass
                    AND attname = 'contenu' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Modèles, étape 2 : appliquer d''abord l''étape 1 (20261222100000)';
  END IF;
  IF to_regclass('public.programme_modele_seances') IS NULL THEN RETURN; END IF;

  LOCK TABLE public.programmes_modeles, public.programme_modele_seances,
             public.programme_modele_exercices, public.programme_modele_planning IN ACCESS EXCLUSIVE MODE;
  SELECT count(*) INTO v_ecarts FROM public.programmes_modeles m
   WHERE m.contenu IS DISTINCT FROM public.modele_contenu_depuis_tables(m.id);
  IF v_ecarts > 0 THEN
    RAISE EXCEPTION 'Modèles, étape 2 : % modèle(s) différent(s) entre les deux formes, rien n''est retiré', v_ecarts;
  END IF;
  -- Une clé étrangère arrivée entre-temps serait perdue avec la table.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.contype = 'f'
      AND c.confrelid IN ('public.programme_modele_seances'::regclass, 'public.programme_modele_exercices'::regclass, 'public.programme_modele_planning'::regclass)
      AND c.conrelid NOT IN ('public.programme_modele_exercices'::regclass, 'public.programme_modele_planning'::regclass)) THEN
    RAISE EXCEPTION 'Modèles, étape 2 : une autre table référence les anciennes tables';
  END IF;

  -- Exercices et planning référencent les séances : retirés d'abord, sans CASCADE.
  DROP TABLE public.programme_modele_planning;
  DROP TABLE public.programme_modele_exercices;
  DROP TABLE public.programme_modele_seances;
END
$avant$;

DROP FUNCTION IF EXISTS public.modele_contenu_depuis_tables(uuid);

CREATE OR REPLACE FUNCTION public.enregistrer_modele(p_modele_id uuid, p_contenu jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_modele_id       uuid;
  v_seances_saisies jsonb;
  v_seances         jsonb;
  v_planning        jsonb;
  v_correspondance  jsonb;
  v_contenu         jsonb;
BEGIN
  v_seances_saisies := p_contenu -> 'seances';
  IF jsonb_typeof(v_seances_saisies) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Séances obligatoires' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- La référence d'une séance relie le planning à la séance créée : absente ou en double, le planning
  -- serait faux.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_seances_saisies) s WHERE jsonb_typeof(s -> 'ref') IS DISTINCT FROM 'string')
     OR (SELECT count(*) <> count(DISTINCT s ->> 'ref') FROM jsonb_array_elements(v_seances_saisies) s) THEN
    RAISE EXCEPTION 'Références de séance manquantes ou en double' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- Exercices : un tableau (ou absent) par séance. Bornes très au-dessus de tout usage réel (un modèle compte
  -- quelques séances de quelques exercices) : un contenu démesuré est refusé avant toute écriture.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_seances_saisies) s
              WHERE jsonb_typeof(coalesce(s -> 'exercices', '[]'::jsonb)) IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'Exercices d''une séance mal formés' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF jsonb_array_length(v_seances_saisies) > 100
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_seances_saisies) s
                 WHERE jsonb_array_length(coalesce(s -> 'exercices', '[]'::jsonb)) > 200) THEN
    RAISE EXCEPTION 'Modèle trop volumineux (100 séances et 200 exercices par séance au plus)' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_seances_saisies) s WHERE s ->> 'nom' IS NULL)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_seances_saisies) s, jsonb_array_elements(coalesce(s -> 'exercices', '[]'::jsonb)) e
                 WHERE e ->> 'nom' IS NULL) THEN
    RAISE EXCEPTION 'Nom de séance ou d''exercice manquant' USING ERRCODE = 'not_null_violation';
  END IF;

  -- Identifiant de chaque séance, par référence du formulaire.
  SELECT coalesce(jsonb_object_agg(s ->> 'ref', gen_random_uuid()), '{}'::jsonb) INTO v_correspondance
    FROM jsonb_array_elements(v_seances_saisies) s;

  -- Champs choisis un par un : rien d'autre que le modèle n'entre dans la base. Les conversions en entier
  -- refusent une valeur mal formée, comme les colonnes d'avant.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', v_correspondance ->> (s ->> 'ref'), 'nom', s ->> 'nom', 'description', s ->> 'description',
      'exercices', (SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', gen_random_uuid(), 'nom', e ->> 'nom', 'categorie', e ->> 'categorie', 'description', e ->> 'description',
          'conseil_securite', e ->> 'conseil_securite', 'series', (e ->> 'series')::integer,
          'repetitions', (e ->> 'repetitions')::integer, 'duree_secondes', (e ->> 'duree_secondes')::integer) ORDER BY oe), '[]'::jsonb)
        FROM jsonb_array_elements(coalesce(s -> 'exercices', '[]'::jsonb)) WITH ORDINALITY AS x(e, oe))
    ) ORDER BY o), '[]'::jsonb)
    INTO v_seances
    FROM jsonb_array_elements(v_seances_saisies) WITH ORDINALITY AS t(s, o);

  -- Un jour sans séance, ou qui pointe une référence inconnue, est ignoré.
  SELECT coalesce(jsonb_agg(jsonb_build_object('jour', j, 'seance_id', v_correspondance ->> (p_contenu -> 'planning' ->> j)) ORDER BY o), '[]'::jsonb)
    INTO v_planning
    FROM unnest(ARRAY['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']) WITH ORDINALITY AS t(j, o)
   WHERE v_correspondance ? (p_contenu -> 'planning' ->> j);

  v_contenu := jsonb_build_object('seances', v_seances, 'planning', v_planning);

  IF p_modele_id IS NULL THEN
    INSERT INTO public.programmes_modeles (nom, objectif, objectif_seances_autonomes, message_motivation, type, contenu)
    VALUES (
      p_contenu ->> 'nom',
      p_contenu ->> 'objectif',
      (p_contenu ->> 'objectif_seances_autonomes')::integer,
      p_contenu ->> 'message_motivation',
      p_contenu ->> 'type',
      v_contenu)
    RETURNING id INTO v_modele_id;
    RETURN v_modele_id;
  END IF;

  SELECT m.id INTO v_modele_id
    FROM public.programmes_modeles m
   WHERE m.id = p_modele_id AND m.praticien_id = auth.uid()
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modèle introuvable' USING ERRCODE = 'no_data_found';
  END IF;
  UPDATE public.programmes_modeles SET
    nom = p_contenu ->> 'nom',
    objectif = p_contenu ->> 'objectif',
    objectif_seances_autonomes = (p_contenu ->> 'objectif_seances_autonomes')::integer,
    message_motivation = p_contenu ->> 'message_motivation',
    type = p_contenu ->> 'type',
    contenu = v_contenu
  WHERE id = v_modele_id;
  RETURN v_modele_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.enregistrer_modele(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enregistrer_modele(uuid, jsonb) TO authenticated;

-- Droits conservés par CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION public.dupliquer_programme_modele(p_modele_id uuid, p_participant_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
DECLARE
  v_modele           public.programmes_modeles%ROWTYPE;
  v_programme_id     uuid;
  v_seance           jsonb;
  v_ordre            integer;
  v_seance_id        uuid;
  v_correspondance   jsonb := '{}'::jsonb;
BEGIN
  -- Le modèle doit exister ET appartenir au praticien appelant.
  SELECT * INTO v_modele FROM public.programmes_modeles WHERE id = p_modele_id AND praticien_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Modèle introuvable ou accès refusé'; END IF;
  IF NOT public.acces_participant(p_participant_id) THEN RAISE EXCEPTION 'Bénéficiaire introuvable ou accès refusé'; END IF;

  INSERT INTO public.programmes (
    participant_id, nom, titre, objectif, objectif_seances_autonomes,
    message_motivation, type, actif, date_creation, date_debut, exercices, suivi_semaines
  ) VALUES (
    p_participant_id, v_modele.nom, v_modele.nom, v_modele.objectif, v_modele.objectif_seances_autonomes,
    v_modele.message_motivation, v_modele.type, true, CURRENT_DATE, CURRENT_DATE, '[]'::jsonb, '[]'::jsonb
  ) RETURNING id INTO v_programme_id;

  FOR v_seance, v_ordre IN
    SELECT s, o::integer FROM jsonb_array_elements(v_modele.contenu -> 'seances') WITH ORDINALITY AS t(s, o) ORDER BY o
  LOOP
    INSERT INTO public.programme_seances (programme_id, nom, description, ordre)
    VALUES (v_programme_id, v_seance ->> 'nom', v_seance ->> 'description', v_ordre)
    RETURNING id INTO v_seance_id;
    v_correspondance := v_correspondance || jsonb_build_object(v_seance ->> 'id', v_seance_id);

    INSERT INTO public.programme_exercices (seance_id, nom, categorie, description, conseil_securite, series, repetitions, duree_secondes, ordre)
    SELECT v_seance_id, e ->> 'nom', e ->> 'categorie', e ->> 'description', e ->> 'conseil_securite',
           (e ->> 'series')::integer, (e ->> 'repetitions')::integer, (e ->> 'duree_secondes')::integer, o::integer
      FROM jsonb_array_elements(v_seance -> 'exercices') WITH ORDINALITY AS t(e, o) ORDER BY o;
  END LOOP;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_modele.contenu -> 'planning') p WHERE NOT v_correspondance ? (p ->> 'seance_id')) THEN
    RAISE EXCEPTION 'Incohérence de données : le planning du modèle désigne une séance absente';
  END IF;
  INSERT INTO public.programme_planning (programme_id, seance_id, jour)
  SELECT v_programme_id, (v_correspondance ->> (p ->> 'seance_id'))::uuid, p ->> 'jour'
    FROM jsonb_array_elements(v_modele.contenu -> 'planning') WITH ORDINALITY AS t(p, o) ORDER BY o;

  RETURN v_programme_id;
END;
$fn$;

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_execute text;
BEGIN
  IF to_regclass('public.programme_modele_seances') IS NOT NULL OR to_regclass('public.programme_modele_exercices') IS NOT NULL
     OR to_regclass('public.programme_modele_planning') IS NOT NULL OR to_regprocedure('public.modele_contenu_depuis_tables(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Modèles, étape 2 : un ancien objet est encore là';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'programme_modele_(seances|exercices|planning)') THEN
    RAISE EXCEPTION 'Modèles, étape 2 : une fonction cite encore les anciennes tables';
  END IF;
  IF (SELECT bool_or(prosecdef) FROM pg_catalog.pg_proc WHERE pronamespace = 'public'::regnamespace
        AND proname IN ('enregistrer_modele', 'dupliquer_programme_modele')) THEN
    RAISE EXCEPTION 'Modèles, étape 2 : les deux fonctions doivent être SECURITY INVOKER';
  END IF;
  SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ') INTO v_execute
    FROM pg_catalog.pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'public.enregistrer_modele(uuid, jsonb)'::regprocedure AND a.grantee <> p.proowner;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Modèles, étape 2 : EXECUTE accordé à [%], attendu [authenticated]', coalesce(v_execute, 'personne');
  END IF;
END
$controle$;
