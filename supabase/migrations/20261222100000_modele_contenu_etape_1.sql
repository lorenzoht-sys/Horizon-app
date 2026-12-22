-- Modèles de programme : quatre tables vers une, étape 1 sur 2 (2026-12-22).
--
-- Pourquoi : un modèle s'écrit et se lit toujours EN ENTIER (enregistrer_modele, useProgrammesModeles.ts).
-- Rien ne référence ses séances, ses exercices ni son planning. Trois tables, leurs règles d'accès et leurs
-- index n'apportent donc rien, et alourdissent la base à transférer et à relire pour la migration HDS.
--
-- Étape 1 (ce fichier) : AJOUTE la colonne programmes_modeles.contenu, y recopie chaque modèle, et fait
-- écrire les deux formes par enregistrer_modele. Rien n'est retiré, l'écran actuel ne change pas : ce fichier
-- peut précéder le déploiement du code.
-- Étape 2 (20261223100000, après déploiement du code qui lit `contenu`) : vérifie que les deux formes sont
-- identiques pour TOUS les modèles, puis retire les trois tables.
--
-- Forme : { "seances": [ { id, nom, description, exercices: [ … ] } ], "planning": [ { jour, seance_id } ] }.
-- L'ordre est celui des tableaux.
--
-- Droits inchangés : contenu suit la règle d'accès de programmes_modeles (le praticien, ses modèles). La
-- fonction de lecture est SECURITY INVOKER : la RLS des trois tables s'y applique. Idempotente. Contrôle final.

ALTER TABLE public.programmes_modeles
  ADD COLUMN IF NOT EXISTS contenu jsonb NOT NULL DEFAULT '{"seances": [], "planning": []}'::jsonb;

ALTER TABLE public.programmes_modeles DROP CONSTRAINT IF EXISTS programmes_modeles_contenu_forme;
ALTER TABLE public.programmes_modeles ADD CONSTRAINT programmes_modeles_contenu_forme CHECK (
  jsonb_typeof(contenu -> 'seances') IS NOT DISTINCT FROM 'array'
  AND jsonb_typeof(contenu -> 'planning') IS NOT DISTINCT FROM 'array');

COMMENT ON COLUMN public.programmes_modeles.contenu IS
  'Séances, exercices et planning du modèle, en un document. Écrit par enregistrer_modele seulement.';

-- Provisoire : retirée à l'étape 2.
CREATE OR REPLACE FUNCTION public.modele_contenu_depuis_tables(p_modele_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $fn$
  SELECT jsonb_build_object(
    'seances', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', s.id, 'nom', s.nom, 'description', s.description,
        'exercices', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', e.id, 'nom', e.nom, 'categorie', e.categorie, 'description', e.description,
            'conseil_securite', e.conseil_securite, 'series', e.series, 'repetitions', e.repetitions,
            'duree_secondes', e.duree_secondes) ORDER BY e.ordre, e.id)
          FROM public.programme_modele_exercices e WHERE e.seance_id = s.id), '[]'::jsonb)
      ) ORDER BY s.ordre, s.id)
      FROM public.programme_modele_seances s WHERE s.modele_id = p_modele_id), '[]'::jsonb),
    'planning', coalesce((
      SELECT jsonb_agg(jsonb_build_object('jour', p.jour, 'seance_id', p.seance_id)
        ORDER BY array_position(ARRAY['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'], p.jour), p.id)
      FROM public.programme_modele_planning p WHERE p.modele_id = p_modele_id), '[]'::jsonb))
$fn$;

REVOKE ALL ON FUNCTION public.modele_contenu_depuis_tables(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.modele_contenu_depuis_tables(uuid) TO authenticated;

-- Identique à 20261216100000, plus l'écriture de `contenu` juste avant le RETURN.
CREATE OR REPLACE FUNCTION public.enregistrer_modele(p_modele_id uuid, p_contenu jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_modele_id       uuid;
  v_seances_saisies jsonb;
  v_seance          jsonb;
  v_exercice        jsonb;
  v_ordre           integer;
  v_ordre_ex        integer;
  v_seance_id       uuid;
  v_ref             text;
  v_jour            text;
  v_correspondance  jsonb := '{}'::jsonb;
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

  IF p_modele_id IS NULL THEN
    INSERT INTO public.programmes_modeles (nom, objectif, objectif_seances_autonomes, message_motivation, type)
    VALUES (
      p_contenu ->> 'nom',
      p_contenu ->> 'objectif',
      (p_contenu ->> 'objectif_seances_autonomes')::integer,
      p_contenu ->> 'message_motivation',
      p_contenu ->> 'type')
    RETURNING id INTO v_modele_id;
  ELSE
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
      type = p_contenu ->> 'type'
    WHERE id = v_modele_id;

    -- Exercices et planning suivent par ON DELETE CASCADE ; supprimés explicitement pour ne pas en dépendre.
    DELETE FROM public.programme_modele_planning WHERE modele_id = v_modele_id;
    DELETE FROM public.programme_modele_exercices
     WHERE seance_id IN (SELECT s.id FROM public.programme_modele_seances s WHERE s.modele_id = v_modele_id);
    DELETE FROM public.programme_modele_seances WHERE modele_id = v_modele_id;
  END IF;

  FOR v_seance, v_ordre IN
    SELECT s, o::integer FROM jsonb_array_elements(v_seances_saisies) WITH ORDINALITY AS t(s, o) ORDER BY o
  LOOP
    INSERT INTO public.programme_modele_seances (modele_id, nom, description, ordre)
    VALUES (v_modele_id, v_seance ->> 'nom', v_seance ->> 'description', v_ordre)
    RETURNING id INTO v_seance_id;
    v_correspondance := v_correspondance || jsonb_build_object(v_seance ->> 'ref', v_seance_id);

    FOR v_exercice, v_ordre_ex IN
      SELECT e, o::integer FROM jsonb_array_elements(coalesce(v_seance -> 'exercices', '[]'::jsonb)) WITH ORDINALITY AS t(e, o) ORDER BY o
    LOOP
      INSERT INTO public.programme_modele_exercices
        (seance_id, nom, categorie, description, conseil_securite, series, repetitions, duree_secondes, ordre)
      VALUES (
        v_seance_id, v_exercice ->> 'nom', v_exercice ->> 'categorie', v_exercice ->> 'description',
        v_exercice ->> 'conseil_securite', (v_exercice ->> 'series')::integer,
        (v_exercice ->> 'repetitions')::integer, (v_exercice ->> 'duree_secondes')::integer, v_ordre_ex);
    END LOOP;
  END LOOP;

  -- Un jour sans séance, ou qui pointe une référence inconnue, est ignoré (comme le client d'avant).
  FOREACH v_jour IN ARRAY ARRAY['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'] LOOP
    v_ref := p_contenu -> 'planning' ->> v_jour;
    CONTINUE WHEN v_ref IS NULL OR NOT (v_correspondance ? v_ref);
    INSERT INTO public.programme_modele_planning (modele_id, seance_id, jour)
    VALUES (v_modele_id, (v_correspondance ->> v_ref)::uuid, v_jour);
  END LOOP;

  -- Le même contenu, en un seul document : c'est lui que l'écran lira (étape 2 : les trois tables partent).
  UPDATE public.programmes_modeles SET contenu = public.modele_contenu_depuis_tables(v_modele_id) WHERE id = v_modele_id;

  RETURN v_modele_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.enregistrer_modele(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enregistrer_modele(uuid, jsonb) TO authenticated;

-- Reprise des modèles existants, un par un, limitée à ceux dont le document diffère des tables. Le trigger
-- de date est suspendu le temps de la reprise : ces modèles n'ont pas été modifiés par leur praticien.
ALTER TABLE public.programmes_modeles DISABLE TRIGGER programmes_modeles_updated_at;
UPDATE public.programmes_modeles m
   SET contenu = public.modele_contenu_depuis_tables(m.id)
 WHERE m.contenu IS DISTINCT FROM public.modele_contenu_depuis_tables(m.id);
ALTER TABLE public.programmes_modeles ENABLE TRIGGER programmes_modeles_updated_at;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_ecarts integer; v_seances integer; v_exercices integer; v_planning integer; v_execute text;
BEGIN
  SELECT count(*) INTO v_ecarts FROM public.programmes_modeles m
   WHERE m.contenu IS DISTINCT FROM public.modele_contenu_depuis_tables(m.id);
  IF v_ecarts > 0 THEN RAISE EXCEPTION 'Modèles, étape 1 : % modèle(s) mal recopié(s)', v_ecarts; END IF;

  -- Recompté autrement que par la fonction : aucune ligne des trois tables ne doit manquer.
  SELECT coalesce(sum(jsonb_array_length(contenu -> 'seances')), 0), coalesce(sum(jsonb_array_length(contenu -> 'planning')), 0)
    INTO v_seances, v_planning FROM public.programmes_modeles;
  SELECT coalesce(sum(jsonb_array_length(s -> 'exercices')), 0) INTO v_exercices
    FROM public.programmes_modeles m, jsonb_array_elements(m.contenu -> 'seances') s;
  IF v_seances <> (SELECT count(*) FROM public.programme_modele_seances)
     OR v_exercices <> (SELECT count(*) FROM public.programme_modele_exercices)
     OR v_planning <> (SELECT count(*) FROM public.programme_modele_planning) THEN
    RAISE EXCEPTION 'Modèles, étape 1 : lignes manquantes (séances %, exercices %, planning %)', v_seances, v_exercices, v_planning;
  END IF;

  IF (SELECT tgenabled FROM pg_catalog.pg_trigger
       WHERE tgrelid = 'public.programmes_modeles'::regclass AND tgname = 'programmes_modeles_updated_at') <> 'O' THEN
    RAISE EXCEPTION 'Modèles, étape 1 : trigger programmes_modeles_updated_at resté suspendu';
  END IF;
  SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ') INTO v_execute
    FROM pg_catalog.pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid IN ('public.enregistrer_modele(uuid, jsonb)'::regprocedure, 'public.modele_contenu_depuis_tables(uuid)'::regprocedure)
     AND a.grantee <> p.proowner;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Modèles, étape 1 : EXECUTE accordé à [%], attendu [authenticated]', coalesce(v_execute, 'personne');
  END IF;
END
$controle$;
