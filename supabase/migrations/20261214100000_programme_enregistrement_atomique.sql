-- Enregistrement atomique d'un programme modifié (lot Q-51, 2026-12-14), suite de la PR #276 (lot Q-84b).
--
-- La PR #276 a cessé d'effacer l'historique du bénéficiaire à la modification d'un programme : séances et
-- exercices conservés sont mis à jour en place (même identifiant), seuls les retirés sont supprimés, et un
-- élément retiré qui a un historique bloque l'enregistrement. Mais cela restait une suite de requêtes
-- PostgREST envoyées par le navigateur, avec deux faiblesses relevées en revue :
--   M1 — entre le contrôle d'historique et la suppression d'une séance retirée, le bénéficiaire pouvait
--        valider cette séance (api/patient/seance.ts) ; la cascade seances_patient.seance_id
--        (ON DELETE CASCADE) effaçait alors sa validation ;
--   M2 — une erreur en cours de route laissait un programme à moitié modifié (statut « partiel » à l'écran).
--
-- enregistrer_programme fait tout dans une seule transaction :
--   1. verrouille le programme (FOR UPDATE : deux enregistrements du même programme passent l'un après
--      l'autre) ;
--   2. calcule, comme planifierModification côté client avant ce lot, les séances et exercices conservés
--      (identifiant existant dans CE programme ; un exercice seulement dans SA séance) et les retirés ;
--   3. verrouille les séances et exercices retirés en FOR UPDATE. C'est ce qui ferme M1 : l'insertion d'une
--      ligne de seances_patient (ou d'exercices_realises) prend un verrou FOR KEY SHARE sur la ligne
--      référencée, incompatible avec FOR UPDATE. Une validation en cours est donc attendue puis vue par le
--      contrôle d'historique (refus) ; une validation qui arrive après le verrou attend la fin de
--      l'enregistrement et échoue sur la clé étrangère si la séance a été retirée : le bénéficiaire reçoit
--      une erreur au lieu de voir sa validation effacée en silence. (Le verrou du programme a le même effet
--      tant que seances_patient.programme_id est renseigné, ce que fait api/patient/seance.ts ; le verrou des
--      séances ne dépend pas de cette colonne, qui est nullable.)
--      Interblocage possible : la validation prend ses FOR KEY SHARE sur la séance et sur le programme dans
--      l'ordre de ses triggers de clé étrangère, la fonction verrouille le programme puis la séance. Si la
--      validation prenait la séance en premier, Postgres détecterait l'interblocage et annulerait l'une des
--      deux transactions : le praticien (message générique) ou le bénéficiaire verrait une erreur, aucune
--      donnée n'est effacée en silence. Improbable avec l'ordre de la baseline, où la clé programme_id de
--      seances_patient est créée avant la clé seance_id ;
--   4. contrôle l'historique (seances_patient, exercices_realises) des éléments retirés : refus si l'un
--      d'eux a déjà été réalisé, avec le message que le client affichait déjà ;
--   5. met à jour le programme, met à jour ou insère séances et exercices, supprime les exercices retirés,
--      recrée le planning, supprime les séances retirées en dernier.
-- Toute erreur annule l'ensemble (M2) : il n'y a plus d'état « partiel ».
--
-- Refus métier : SQLSTATE 23001 (restrict_violation), message rédigé pour le praticien, que le client
-- (src/lib/acces/programmesV2.ts) affiche tel quel. Toute autre erreur garde le message générique.
--
-- SECURITY INVOKER : la RLS du praticien s'applique à chaque lecture, verrou et écriture (un programme
-- d'un autre praticien est « introuvable »). Le contrôle d'acces_participant explicite garantit que les
-- séances réalisées du bénéficiaire sont visibles du praticien (politique acces_beneficiaire_seances_patient)
-- avant d'en conclure qu'il n'y en a pas. Les exercices restent en plus protégés par la clé NO ACTION
-- exercices_realises.exercice_id : sa violation est traduite dans le même refus.
--
-- Aucune clé étrangère modifiée (ON DELETE CASCADE conservé : décision produit). Aucune table créée.
-- L'ancien client n'appelle pas cette fonction : la migration peut précéder le déploiement du code.
-- Idempotente (CREATE OR REPLACE, REVOKE puis GRANT), bloc de contrôle final.

CREATE OR REPLACE FUNCTION public.enregistrer_programme(p_programme_id uuid, p_contenu jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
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
  v_nom                text;
  v_jour               text;
  v_correspondance     jsonb := '{}'::jsonb;
  v_seances_conservees uuid[];
  v_ex_conserves       uuid[];
  v_seances_retirees   uuid[];
  v_ex_retires         uuid[];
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

  -- 4. Historique, sous verrou : rien ne peut plus y être ajouté pour ces éléments avant la fin.
  SELECT ps.nom INTO v_nom
    FROM public.programme_seances ps
   WHERE ps.id = ANY (v_seances_retirees)
     AND EXISTS (SELECT 1 FROM public.seances_patient sp WHERE sp.seance_id = ps.id)
   ORDER BY ps.ordre, ps.id LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'La séance « % » a déjà été réalisée par le bénéficiaire : elle ne peut pas être retirée du programme.', v_nom
      USING ERRCODE = 'restrict_violation';
  END IF;

  SELECT pe.nom INTO v_nom
    FROM public.programme_exercices pe
    JOIN public.programme_seances ps ON ps.id = pe.seance_id
   WHERE pe.id = ANY (v_ex_retires)
     AND EXISTS (SELECT 1 FROM public.exercices_realises er WHERE er.exercice_id = pe.id)
   ORDER BY ps.ordre, pe.ordre, pe.id LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'L''exercice « % » a déjà été réalisé par le bénéficiaire : il ne peut pas être retiré du programme.', v_nom
      USING ERRCODE = 'restrict_violation';
  END IF;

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
         SET nom = v_seance ->> 'nom', description = v_seance ->> 'description', ordre = v_ordre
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
          ordre = v_ordre_ex
        WHERE id = v_exercice_id AND seance_id = v_seance_id;
      ELSE
        INSERT INTO public.programme_exercices
          (seance_id, nom, categorie, description, conseil_securite, series, repetitions, duree_secondes, ordre)
        VALUES (
          v_seance_id, v_exercice ->> 'nom', v_exercice ->> 'categorie', v_exercice ->> 'description',
          v_exercice ->> 'conseil_securite', (v_exercice ->> 'series')::integer,
          (v_exercice ->> 'repetitions')::integer, (v_exercice ->> 'duree_secondes')::integer, v_ordre_ex);
      END IF;
    END LOOP;
  END LOOP;

  -- Exercices retirés (sans historique visible, vérifié plus haut). Filet : la clé NO ACTION refuse encore
  -- un historique que la RLS n'aurait pas montré ; même refus, et tout est annulé.
  BEGIN
    DELETE FROM public.programme_exercices WHERE id = ANY (v_ex_retires);
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'Un exercice retiré a déjà été réalisé par le bénéficiaire : il ne peut pas être retiré du programme.'
      USING ERRCODE = 'restrict_violation';
  END;

  -- Planning : aucune table ne le référence, il est recréé (jours dans l'ordre de la semaine).
  DELETE FROM public.programme_planning WHERE programme_id = p_programme_id;
  FOREACH v_jour IN ARRAY ARRAY['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'] LOOP
    v_ref := p_contenu -> 'planning' ->> v_jour;
    CONTINUE WHEN v_ref IS NULL OR NOT (v_correspondance ? v_ref);
    INSERT INTO public.programme_planning (programme_id, seance_id, jour)
    VALUES (p_programme_id, (v_correspondance ->> v_ref)::uuid, v_jour);
  END LOOP;

  -- Séances retirées en dernier : sans historique (vérifié sous verrou), leurs exercices déjà partis.
  DELETE FROM public.programme_seances WHERE id = ANY (v_seances_retirees) AND programme_id = p_programme_id;
END;
$$;

COMMENT ON FUNCTION public.enregistrer_programme(uuid, jsonb) IS
  'Enregistre un programme modifié en une transaction, sans jamais retirer une séance ou un exercice déjà réalisé (lot Q-51).';

-- Ensemble exact des bénéficiaires d'EXECUTE : authenticated seul. Les privilèges par défaut de Supabase
-- accordent EXECUTE à anon, authenticated et service_role sur toute nouvelle fonction ; on repart de zéro.
REVOKE ALL ON FUNCTION public.enregistrer_programme(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enregistrer_programme(uuid, jsonb) TO authenticated;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_oid     regprocedure := to_regprocedure('public.enregistrer_programme(uuid, jsonb)');
  v_src     text;
  v_execute text;
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Programme atomique : fonction enregistrer_programme(uuid, jsonb) absente';
  END IF;
  IF (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = v_oid) THEN
    RAISE EXCEPTION 'Programme atomique : enregistrer_programme doit être SECURITY INVOKER';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p CROSS JOIN LATERAL unnest(p.proconfig) c
                  WHERE p.oid = v_oid AND c IN ('search_path=""', 'search_path=')) THEN
    RAISE EXCEPTION 'Programme atomique : search_path vide attendu sur enregistrer_programme';
  END IF;

  SELECT string_agg(g, ', ' ORDER BY g) INTO v_execute FROM (
    SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS g
      FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = v_oid AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
  ) t;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Programme atomique : EXECUTE accordé à [%], attendu [authenticated]', coalesce(v_execute, 'personne');
  END IF;

  SELECT prosrc INTO v_src FROM pg_catalog.pg_proc WHERE oid = v_oid;
  IF position('FROM public.programmes pr WHERE pr.id = p_programme_id FOR UPDATE' IN v_src) = 0
     OR position('ORDER BY ps.id FOR UPDATE' IN v_src) = 0
     OR position('ORDER BY pe.id FOR UPDATE OF pe' IN v_src) = 0
     OR position('FROM public.seances_patient sp WHERE sp.seance_id = ps.id' IN v_src) = 0
     OR position('FROM public.exercices_realises er WHERE er.exercice_id = pe.id' IN v_src) = 0
     OR position('public.acces_participant(v_participant)' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Programme atomique : enregistrer_programme a perdu un verrou ou un contrôle d''historique';
  END IF;

  -- Aucune clé étrangère touchée : la cascade et la clé NO ACTION sont celles que la fonction suppose.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'seances_patient_seance_id_fkey'
                   AND conrelid = 'public.seances_patient'::regclass AND confdeltype = 'c')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'exercices_realises_exercice_id_fkey'
                   AND conrelid = 'public.exercices_realises'::regclass AND confdeltype = 'a') THEN
    RAISE EXCEPTION 'Programme atomique : clés étrangères de l''historique différentes de celles attendues';
  END IF;
END
$controle$;
