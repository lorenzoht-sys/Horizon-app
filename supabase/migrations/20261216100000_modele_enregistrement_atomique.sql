-- Enregistrement atomique d'un modèle de programme (lot Q-51, second volet, 2026-12-16).
--
-- Le premier volet (migration 20261214100000, PR #289) a fait passer la modification d'un programme de
-- bénéficiaire dans une seule fonction SQL. Les MODÈLES de programme (programmes_modeles →
-- programme_modele_seances → programme_modele_exercices, planning dans programme_modele_planning) restaient
-- écrits par une suite de requêtes PostgREST envoyées par le navigateur (src/hooks/useProgrammesModeles.ts) :
--   * modification : mise à jour du modèle, suppression de tous ses exercices, de son planning et de ses
--     séances, puis réinsertion une par une, SANS contrôle d'erreur sur les réinsertions. Une coupure réseau
--     ou une erreur en cours de route laissait un modèle vidé ou incomplet, et l'écran annonçait « Modèle mis
--     à jour ! » quand même ;
--   * création : insertions une par une, puis suppression du modèle incomplet en cas d'échec ; une coupure
--     avant ce nettoyage laissait un modèle à moitié créé.
--
-- enregistrer_modele fait tout dans une seule transaction : toute erreur annule l'ensemble.
--   * p_modele_id NULL : crée le modèle (praticien_id posé par le trigger set_praticien_id_from_auth) et
--     renvoie son identifiant ;
--   * sinon : verrouille le modèle (FOR UPDATE : deux enregistrements du même modèle passent l'un après
--     l'autre), le met à jour, remplace ses séances, exercices et planning, et renvoie son identifiant.
--
-- Remplacer les séances (nouveaux identifiants à chaque enregistrement) est le comportement d'avant, gardé à
-- dessein : un modèle n'a pas d'historique. Seuls ses exercices et son planning référencent ses séances
-- (ON DELETE CASCADE) ; un programme créé depuis un modèle (dupliquer_programme_modele) en est une copie
-- indépendante, et cours_collectifs / participations_cours_collectifs référencent le MODÈLE, dont
-- l'identifiant ne change pas.
--
-- SECURITY INVOKER : la RLS du praticien s'applique à chaque lecture, verrou et écriture. Le contrôle
-- explicite praticien_id = auth.uid() rend « introuvable » un modèle d'un autre praticien sans dépendre de
-- la seule RLS. EXECUTE réservé à authenticated (le serveur n'en a pas l'usage).
--
-- Aucune table créée, aucune clé modifiée. L'ancien client n'appelle pas cette fonction : la migration peut
-- précéder le déploiement du code. Idempotente (CREATE OR REPLACE, REVOKE puis GRANT), bloc de contrôle final.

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

  RETURN v_modele_id;
END;
$fn$;

COMMENT ON FUNCTION public.enregistrer_modele(uuid, jsonb) IS
  'Crée (p_modele_id NULL) ou modifie un modèle de programme en une transaction (lot Q-51, second volet).';

REVOKE ALL ON FUNCTION public.enregistrer_modele(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enregistrer_modele(uuid, jsonb) TO authenticated;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_oid     regprocedure := to_regprocedure('public.enregistrer_modele(uuid, jsonb)');
  v_src     text;
  v_execute text;
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Modèle atomique : fonction enregistrer_modele(uuid, jsonb) absente';
  END IF;
  IF (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = v_oid) THEN
    RAISE EXCEPTION 'Modèle atomique : enregistrer_modele doit être SECURITY INVOKER';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p CROSS JOIN LATERAL unnest(p.proconfig) c
                  WHERE p.oid = v_oid AND c IN ('search_path=""', 'search_path=')) THEN
    RAISE EXCEPTION 'Modèle atomique : search_path vide attendu sur enregistrer_modele';
  END IF;

  SELECT string_agg(g, ', ' ORDER BY g) INTO v_execute FROM (
    SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS g
      FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = v_oid AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
  ) t;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Modèle atomique : EXECUTE accordé à [%], attendu [authenticated]', coalesce(v_execute, 'personne');
  END IF;

  SELECT prosrc INTO v_src FROM pg_catalog.pg_proc WHERE oid = v_oid;
  IF position('m.praticien_id = auth.uid()' IN v_src) = 0
     OR position('FOR UPDATE' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Modèle atomique : enregistrer_modele a perdu son contrôle de propriétaire ou son verrou';
  END IF;

  -- Le remplacement des séances suppose qu'aucune autre table ne les référence (pas d'historique perdu).
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
              WHERE c.contype = 'f'
                AND c.confrelid IN ('public.programme_modele_seances'::regclass, 'public.programme_modele_exercices'::regclass)
                AND c.conrelid NOT IN ('public.programme_modele_exercices'::regclass, 'public.programme_modele_planning'::regclass)) THEN
    RAISE EXCEPTION 'Modèle atomique : une autre table référence les séances ou exercices de modèle, le remplacement effacerait ses lignes';
  END IF;
END
$controle$;
