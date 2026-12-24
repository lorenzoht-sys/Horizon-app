-- Adapter un programme à ce que dit le bénéficiaire (2026-12-23).
--
-- 1. Retirer un exercice ou une séance déjà faits. enregistrer_programme le refusait pour ne pas perdre l'historique :
--    un exercice qui fait mal restait donc dans le programme. Il est maintenant archivé (retire_le) : invisible pour
--    tous, son historique reste sur la fiche. Sans historique, il est supprimé comme avant. Un élément archivé que
--    l'écran renvoie (second appareil resté ouvert) redevient actif : ce qui est affiché est ce qui est enregistré.
-- 2. exercices_realises.raison : pourquoi l'exercice a été passé. Facultatif.
-- 3. seances_patient : statut « non_realisee » et sa raison. Ce n'est pas une séance faite : le code l'exclut des
--    compteurs (assiduité, séances autonomes, assistant).
--
-- 4. Refaire une séance le même jour (Pierre, 24/12/2026) : seances_patient.passage, 1, 2, 3… L'index unique d'avant
--    (une séance par jour) refusait la seconde. Le nouveau garde la protection contre le double envoi : deux envois
--    du même passage n'en font qu'un.
-- 5. Plusieurs séances par jour : enregistrer_programme et enregistrer_modele acceptent, pour un jour, une séance ou
--    une liste. programme_planning.ordre garde leur ordre.
-- 6. Exercice : charge (texte libre, « 2 kg », « élastique rouge »), récupération en secondes, et le lien vers la
--    bibliothèque avec le niveau choisi, perdus jusqu'ici à chaque enregistrement (boutons de niveau et vidéo du PDF).
--
-- Ordre : cette migration AVANT le code (il lit retire_le). L'ancien code continue de fonctionner. Colonnes ajoutées
-- seulement, aucune donnée modifiée, aucune table créée, aucun droit changé (CREATE OR REPLACE garde ceux des fonctions). Idempotente.

ALTER TABLE public.programme_seances ADD COLUMN IF NOT EXISTS retire_le timestamptz;
ALTER TABLE public.programme_exercices ADD COLUMN IF NOT EXISTS retire_le timestamptz;
COMMENT ON COLUMN public.programme_seances.retire_le IS 'Retirée du programme par le praticien alors qu''elle avait un historique. NULL = active.';
COMMENT ON COLUMN public.programme_exercices.retire_le IS 'Retiré du programme par le praticien alors qu''il avait un historique. NULL = actif.';

ALTER TABLE public.programme_exercices ADD COLUMN IF NOT EXISTS charge text;
ALTER TABLE public.programme_exercices ADD COLUMN IF NOT EXISTS recuperation_secondes integer;
ALTER TABLE public.programme_exercices ADD COLUMN IF NOT EXISTS bibliotheque_id text;
ALTER TABLE public.programme_exercices ADD COLUMN IF NOT EXISTS niveau text;
COMMENT ON COLUMN public.programme_exercices.bibliotheque_id IS 'Exercice de la bibliothèque dont celui-ci est la copie (identifiant du catalogue ou d''un exercice personnalisé). Sans clé étrangère : la bibliothèque n''est pas toute en base.';
ALTER TABLE public.programme_exercices DROP CONSTRAINT IF EXISTS programme_exercices_reglages_valides;
ALTER TABLE public.programme_exercices ADD CONSTRAINT programme_exercices_reglages_valides CHECK (
  (charge IS NULL OR char_length(charge) <= 60)
  AND (recuperation_secondes IS NULL OR recuperation_secondes BETWEEN 1 AND 3600)
  AND (bibliotheque_id IS NULL OR char_length(bibliotheque_id) <= 100)
  AND (niveau IS NULL OR niveau IN ('1', '2', '3')));

ALTER TABLE public.programme_planning ADD COLUMN IF NOT EXISTS ordre smallint NOT NULL DEFAULT 1;

ALTER TABLE public.seances_patient ADD COLUMN IF NOT EXISTS passage smallint NOT NULL DEFAULT 1;
COMMENT ON COLUMN public.seances_patient.passage IS 'Combientième fois que cette séance est faite ce jour-là (1, 2…).';
ALTER TABLE public.seances_patient DROP CONSTRAINT IF EXISTS seances_patient_passage_valide;
ALTER TABLE public.seances_patient ADD CONSTRAINT seances_patient_passage_valide CHECK (passage BETWEEN 1 AND 10);
CREATE UNIQUE INDEX IF NOT EXISTS seances_patient_passage_unique_idx
  ON public.seances_patient (participant_id, seance_id, date_seance, passage);
DROP INDEX IF EXISTS public.seances_patient_no_double_validation_idx;

ALTER TABLE public.exercices_realises ADD COLUMN IF NOT EXISTS raison text;
ALTER TABLE public.exercices_realises DROP CONSTRAINT IF EXISTS exercices_realises_raison_connue;
ALTER TABLE public.exercices_realises ADD CONSTRAINT exercices_realises_raison_connue CHECK (
  raison IS NULL OR (raison IN ('douleur', 'trop_difficile', 'pas_le_temps') AND realise IS NOT TRUE));

ALTER TABLE public.seances_patient ADD COLUMN IF NOT EXISTS raison text;
ALTER TABLE public.seances_patient DROP CONSTRAINT IF EXISTS seances_patient_statut_check;
ALTER TABLE public.seances_patient ADD CONSTRAINT seances_patient_statut_check CHECK (
  statut IN ('en_cours', 'terminee', 'partielle', 'non_realisee'));
ALTER TABLE public.seances_patient DROP CONSTRAINT IF EXISTS seances_patient_raison_connue;
ALTER TABLE public.seances_patient ADD CONSTRAINT seances_patient_raison_connue CHECK (
  raison IS NULL OR (raison IN ('douleur', 'fatigue', 'pas_le_temps', 'autre') AND statut IS NOT DISTINCT FROM 'non_realisee'));

CREATE OR REPLACE FUNCTION public.enregistrer_programme(p_programme_id uuid, p_contenu jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_participant        uuid;
  v_seances_saisies    jsonb;
  v_seance             jsonb;
  v_exercice           jsonb;
  v_ordre              integer;
  v_ordre_ex           integer;
  v_seance_id          uuid;
  v_exercice_id        uuid;
  v_ref                text;
  v_correspondance     jsonb := '{}'::jsonb;
  v_seances_conservees uuid[];
  v_ex_conserves       uuid[];
  v_seances_retirees   uuid[];
  v_ex_retires         uuid[];
  v_seances_archivees  uuid[];
  v_ex_archives        uuid[];
BEGIN
  v_seances_saisies := p_contenu -> 'seances';
  IF p_programme_id IS NULL OR jsonb_typeof(v_seances_saisies) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Programme et séances obligatoires' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- Une référence de séance par séance, sans doublon ; une référence d'exercice au plus une fois : sinon la
  -- correspondance référence → identifiant (planning, exercices conservés) serait ambiguë.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_seances_saisies) s WHERE jsonb_typeof(s -> 'ref') IS DISTINCT FROM 'string')
     OR (SELECT count(*) <> count(DISTINCT s ->> 'ref') FROM jsonb_array_elements(v_seances_saisies) s)
     OR (SELECT count(ex ->> 'ref') <> count(DISTINCT ex ->> 'ref')
           FROM jsonb_array_elements(v_seances_saisies) s
           CROSS JOIN LATERAL jsonb_array_elements(coalesce(s -> 'exercices', '[]'::jsonb)) ex) THEN
    RAISE EXCEPTION 'Références de séance ou d''exercice manquantes ou en double' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- 1. Verrou du programme. Invisible (RLS) ou bénéficiaire hors de portée : même réponse.
  SELECT pr.participant_id INTO v_participant
    FROM public.programmes pr WHERE pr.id = p_programme_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.acces_participant(v_participant), false) THEN
    RAISE EXCEPTION 'Programme introuvable' USING ERRCODE = 'no_data_found';
  END IF;

  -- 2. Conservés : identifiant existant dans CE programme ; un exercice seulement dans SA séance (le
  --    formulaire ne déplace pas d'exercice ; s'il le faisait, l'exercice serait recréé).
  SELECT coalesce(array_agg(ps.id), '{}') INTO v_seances_conservees
    FROM public.programme_seances ps
   WHERE ps.programme_id = p_programme_id
     AND ps.id::text IN (SELECT s ->> 'ref' FROM jsonb_array_elements(v_seances_saisies) s);

  SELECT coalesce(array_agg(pe.id), '{}') INTO v_ex_conserves
    FROM jsonb_array_elements(v_seances_saisies) s
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(s -> 'exercices', '[]'::jsonb)) ex
    JOIN public.programme_exercices pe ON pe.id::text = ex ->> 'ref' AND pe.seance_id::text = s ->> 'ref'
   WHERE pe.seance_id = ANY (v_seances_conservees);

  -- 3. Retirés, verrouillés (FOR UPDATE, pas FOR NO KEY UPDATE : c'est lui qui bloque le FOR KEY SHARE
  --    d'une validation concurrente). Ordre fixe des verrous : par identifiant.
  SELECT coalesce(array_agg(t.id), '{}') INTO v_seances_retirees FROM (
    SELECT ps.id FROM public.programme_seances ps
     WHERE ps.programme_id = p_programme_id AND NOT (ps.id = ANY (v_seances_conservees))
     ORDER BY ps.id FOR UPDATE
  ) t;

  SELECT coalesce(array_agg(t.id), '{}') INTO v_ex_retires FROM (
    SELECT pe.id FROM public.programme_exercices pe
      JOIN public.programme_seances ps ON ps.id = pe.seance_id
     WHERE ps.programme_id = p_programme_id AND NOT (pe.id = ANY (v_ex_conserves))
     ORDER BY pe.id FOR UPDATE OF pe
  ) t;

  -- 4. Historique, sous verrou : rien ne peut plus y être ajouté pour ces éléments avant la fin. Un élément déjà
  --    fait (ou passé) par le bénéficiaire quitte le programme sans être effacé : retire_le le cache des écrans.
  SELECT coalesce(array_agg(pe.id), '{}') INTO v_ex_archives
    FROM public.programme_exercices pe
   WHERE pe.id = ANY (v_ex_retires)
     AND EXISTS (SELECT 1 FROM public.exercices_realises er WHERE er.exercice_id = pe.id);

  SELECT coalesce(array_agg(ps.id), '{}') INTO v_seances_archivees
    FROM public.programme_seances ps
   WHERE ps.id = ANY (v_seances_retirees)
     AND (EXISTS (SELECT 1 FROM public.seances_patient sp WHERE sp.seance_id = ps.id)
          OR EXISTS (SELECT 1 FROM public.programme_exercices pe WHERE pe.seance_id = ps.id AND pe.id = ANY (v_ex_archives)));

  -- 5. Écritures.
  UPDATE public.programmes SET
    nom = p_contenu ->> 'nom',
    titre = p_contenu ->> 'nom',
    objectif = p_contenu ->> 'objectif',
    objectif_seances_autonomes = (p_contenu ->> 'objectif_seances_autonomes')::integer,
    message_motivation = p_contenu ->> 'message_motivation',
    type = p_contenu ->> 'type'
  WHERE id = p_programme_id;

  FOR v_seance, v_ordre IN
    SELECT s, o::integer FROM jsonb_array_elements(v_seances_saisies) WITH ORDINALITY AS t(s, o) ORDER BY o
  LOOP
    v_ref := v_seance ->> 'ref';
    v_seance_id := NULL;
    SELECT c INTO v_seance_id FROM unnest(v_seances_conservees) c WHERE c::text = v_ref;
    IF v_seance_id IS NOT NULL THEN
      UPDATE public.programme_seances
         SET nom = v_seance ->> 'nom', description = v_seance ->> 'description', ordre = v_ordre, retire_le = NULL
       WHERE id = v_seance_id AND programme_id = p_programme_id;
    ELSE
      INSERT INTO public.programme_seances (programme_id, nom, description, ordre)
      VALUES (p_programme_id, v_seance ->> 'nom', v_seance ->> 'description', v_ordre)
      RETURNING id INTO v_seance_id;
    END IF;
    v_correspondance := v_correspondance || jsonb_build_object(v_ref, v_seance_id);

    FOR v_exercice, v_ordre_ex IN
      SELECT e, o::integer FROM jsonb_array_elements(coalesce(v_seance -> 'exercices', '[]'::jsonb)) WITH ORDINALITY AS t(e, o) ORDER BY o
    LOOP
      v_exercice_id := NULL;
      SELECT c INTO v_exercice_id FROM unnest(v_ex_conserves) c WHERE c::text = v_exercice ->> 'ref';
      IF v_exercice_id IS NOT NULL THEN
        UPDATE public.programme_exercices SET
          nom = v_exercice ->> 'nom',
          categorie = v_exercice ->> 'categorie',
          description = v_exercice ->> 'description',
          conseil_securite = v_exercice ->> 'conseil_securite',
          series = (v_exercice ->> 'series')::integer,
          repetitions = (v_exercice ->> 'repetitions')::integer,
          duree_secondes = (v_exercice ->> 'duree_secondes')::integer,
          charge = nullif(btrim(v_exercice ->> 'charge'), ''),
          recuperation_secondes = (v_exercice ->> 'recuperation_secondes')::integer,
          bibliotheque_id = v_exercice ->> 'bibliotheque_id',
          niveau = v_exercice ->> 'niveau',
          ordre = v_ordre_ex,
          retire_le = NULL
        WHERE id = v_exercice_id AND seance_id = v_seance_id;
      ELSE
        INSERT INTO public.programme_exercices
          (seance_id, nom, categorie, description, conseil_securite, series, repetitions, duree_secondes,
           charge, recuperation_secondes, bibliotheque_id, niveau, ordre)
        VALUES (
          v_seance_id, v_exercice ->> 'nom', v_exercice ->> 'categorie', v_exercice ->> 'description',
          v_exercice ->> 'conseil_securite', (v_exercice ->> 'series')::integer,
          (v_exercice ->> 'repetitions')::integer, (v_exercice ->> 'duree_secondes')::integer,
          nullif(btrim(v_exercice ->> 'charge'), ''), (v_exercice ->> 'recuperation_secondes')::integer,
          v_exercice ->> 'bibliotheque_id', v_exercice ->> 'niveau', v_ordre_ex);
      END IF;
    END LOOP;
  END LOOP;

  -- Exercices retirés : archivés s'ils ont un historique, supprimés sinon. Filet : la clé NO ACTION refuse encore un
  -- historique que la RLS n'aurait pas montré, et tout est annulé.
  UPDATE public.programme_exercices SET retire_le = now() WHERE id = ANY (v_ex_archives) AND retire_le IS NULL;
  BEGIN
    DELETE FROM public.programme_exercices WHERE id = ANY (v_ex_retires) AND NOT (id = ANY (v_ex_archives));
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'Un exercice retiré a déjà été réalisé par le bénéficiaire : il ne peut pas être retiré du programme.'
      USING ERRCODE = 'restrict_violation';
  END;

  -- Planning : aucune table ne le référence, il est recréé. Un jour vaut une référence ou une liste, dans l'ordre ;
  -- une référence inconnue est ignorée.
  DELETE FROM public.programme_planning WHERE programme_id = p_programme_id;
  INSERT INTO public.programme_planning (programme_id, seance_id, jour, ordre)
  SELECT p_programme_id, (v_correspondance ->> x.ref)::uuid, j.jour, row_number() OVER (PARTITION BY j.jour ORDER BY x.o)
    FROM unnest(ARRAY['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']) AS j(jour)
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE jsonb_typeof(p_contenu -> 'planning' -> j.jour)
     WHEN 'array' THEN p_contenu -> 'planning' -> j.jour
     WHEN 'string' THEN jsonb_build_array(p_contenu -> 'planning' -> j.jour)
     ELSE '[]'::jsonb END) WITH ORDINALITY AS x(ref, o)
   WHERE v_correspondance ? x.ref AND x.o <= 5;

  -- Séances retirées en dernier. La clé seances_patient.seance_id est en CASCADE : supprimer une séance déjà faite
  -- effacerait l'historique, d'où l'archivage.
  UPDATE public.programme_seances SET retire_le = now()
   WHERE id = ANY (v_seances_archivees) AND programme_id = p_programme_id AND retire_le IS NULL;
  DELETE FROM public.programme_seances
   WHERE id = ANY (v_seances_retirees) AND NOT (id = ANY (v_seances_archivees)) AND programme_id = p_programme_id;
END;
$fn$;

COMMENT ON FUNCTION public.enregistrer_programme(uuid, jsonb) IS
  'Enregistre un programme modifié en une transaction. Une séance ou un exercice déjà fait est archivé (retire_le), jamais effacé.';

REVOKE ALL ON FUNCTION public.enregistrer_programme(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enregistrer_programme(uuid, jsonb) TO authenticated;

-- ---------- modèles de programme : mêmes réglages, même planning ----------
CREATE OR REPLACE FUNCTION public.enregistrer_modele(p_modele_id uuid, p_contenu jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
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
          'repetitions', (e ->> 'repetitions')::integer, 'duree_secondes', (e ->> 'duree_secondes')::integer,
          'charge', left(nullif(btrim(e ->> 'charge'), ''), 60), 'recuperation_secondes', (e ->> 'recuperation_secondes')::integer,
          'bibliotheque_id', e ->> 'bibliotheque_id', 'niveau', e ->> 'niveau') ORDER BY oe), '[]'::jsonb)
        FROM jsonb_array_elements(coalesce(s -> 'exercices', '[]'::jsonb)) WITH ORDINALITY AS x(e, oe))
    ) ORDER BY o), '[]'::jsonb)
    INTO v_seances
    FROM jsonb_array_elements(v_seances_saisies) WITH ORDINALITY AS t(s, o);

  -- Un jour vaut une référence ou une liste, dans l'ordre. Un jour sans séance, ou une référence inconnue, est ignoré.
  SELECT coalesce(jsonb_agg(jsonb_build_object('jour', j.jour, 'seance_id', v_correspondance ->> x.ref) ORDER BY j.oj, x.o), '[]'::jsonb)
    INTO v_planning
    FROM unnest(ARRAY['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']) WITH ORDINALITY AS j(jour, oj)
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE jsonb_typeof(p_contenu -> 'planning' -> j.jour)
     WHEN 'array' THEN p_contenu -> 'planning' -> j.jour
     WHEN 'string' THEN jsonb_build_array(p_contenu -> 'planning' -> j.jour)
     ELSE '[]'::jsonb END) WITH ORDINALITY AS x(ref, o)
   WHERE v_correspondance ? x.ref AND x.o <= 5;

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

    INSERT INTO public.programme_exercices (seance_id, nom, categorie, description, conseil_securite, series, repetitions, duree_secondes,
      charge, recuperation_secondes, bibliotheque_id, niveau, ordre)
    SELECT v_seance_id, e ->> 'nom', e ->> 'categorie', e ->> 'description', e ->> 'conseil_securite',
           (e ->> 'series')::integer, (e ->> 'repetitions')::integer, (e ->> 'duree_secondes')::integer,
           e ->> 'charge', (e ->> 'recuperation_secondes')::integer, e ->> 'bibliotheque_id', e ->> 'niveau', o::integer
      FROM jsonb_array_elements(v_seance -> 'exercices') WITH ORDINALITY AS t(e, o) ORDER BY o;
  END LOOP;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_modele.contenu -> 'planning') p WHERE NOT v_correspondance ? (p ->> 'seance_id')) THEN
    RAISE EXCEPTION 'Incohérence de données : le planning du modèle désigne une séance absente';
  END IF;
  INSERT INTO public.programme_planning (programme_id, seance_id, jour, ordre)
  SELECT v_programme_id, (v_correspondance ->> (p ->> 'seance_id'))::uuid, p ->> 'jour', row_number() OVER (PARTITION BY p ->> 'jour' ORDER BY o)
    FROM jsonb_array_elements(v_modele.contenu -> 'planning') WITH ORDINALITY AS t(p, o) ORDER BY o;

  RETURN v_programme_id;
END;
$fn$;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_oid     regprocedure := to_regprocedure('public.enregistrer_programme(uuid, jsonb)');
  v_src     text;
  v_execute text;
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
       AND (table_name, column_name) IN (('programme_seances', 'retire_le'), ('programme_exercices', 'retire_le'),
         ('exercices_realises', 'raison'), ('seances_patient', 'raison'), ('seances_patient', 'passage'),
         ('programme_planning', 'ordre'), ('programme_exercices', 'charge'), ('programme_exercices', 'recuperation_secondes'),
         ('programme_exercices', 'bibliotheque_id'), ('programme_exercices', 'niveau'))) <> 10 THEN
    RAISE EXCEPTION 'Adapter un programme : colonnes manquantes';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conname IN ('exercices_realises_raison_connue', 'seances_patient_raison_connue')) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'seances_patient_statut_check' AND pg_get_constraintdef(oid) LIKE '%non_realisee%') THEN
    RAISE EXCEPTION 'Adapter un programme : contraintes manquantes';
  END IF;
  IF to_regclass('public.seances_patient_no_double_validation_idx') IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index WHERE indexrelid = to_regclass('public.seances_patient_passage_unique_idx') AND indisunique) THEN
    RAISE EXCEPTION 'Adapter un programme : index des passages absent';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid IN (to_regprocedure('public.enregistrer_modele(uuid, jsonb)'), to_regprocedure('public.dupliquer_programme_modele(uuid, uuid)'))
              AND (prosecdef OR has_function_privilege('anon', oid, 'EXECUTE') OR position('recuperation_secondes' IN prosrc) = 0)) THEN
    RAISE EXCEPTION 'Adapter un programme : fonctions des modèles inattendues';
  END IF;
  IF (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = v_oid) THEN
    RAISE EXCEPTION 'Adapter un programme : enregistrer_programme doit être SECURITY INVOKER';
  END IF;
  SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ') INTO v_execute
    FROM pg_catalog.pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = v_oid AND a.grantee <> p.proowner;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Adapter un programme : EXECUTE accordé à [%], attendu [authenticated]', coalesce(v_execute, 'personne');
  END IF;
  SELECT prosrc INTO v_src FROM pg_catalog.pg_proc WHERE oid = v_oid;
  IF position('FROM public.programmes pr WHERE pr.id = p_programme_id FOR UPDATE' IN v_src) = 0
     OR position('ORDER BY ps.id FOR UPDATE' IN v_src) = 0
     OR position('ORDER BY pe.id FOR UPDATE OF pe' IN v_src) = 0
     OR position('public.acces_participant(v_participant)' IN v_src) = 0
     OR position('NOT (id = ANY (v_seances_archivees))' IN v_src) = 0
     OR position('NOT (id = ANY (v_ex_archives))' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Adapter un programme : verrou ou protection de l''historique absent';
  END IF;
END
$controle$;
