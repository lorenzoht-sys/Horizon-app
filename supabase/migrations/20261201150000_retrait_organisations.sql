-- Retrait du mode « organisation » (inventaire du 2026-12-01, lot 2 ; décision de Lorenzo le même jour).
--
-- Chantier de juillet 2026 (supabase/migrations_archive/20260714_0*_mode_organisation_*.sql) : un
-- établissement employeur propriétaire des données de ses bénéficiaires, partagées entre ses praticiens.
-- Seules les fondations avaient été posées : aucun écran, action « rejoindre » jamais écrite, 0 organisation
-- en production au 2026-12-01. Retirées avant la migration HDS : à reconstruire, le jour venu, sur la
-- nouvelle authentification (conception archivée : docs/archive/CONCEPTION_MODE_ORGANISATION.md).
--
-- CE QUI EST RETIRÉ : les 4 tables, participants.organisation_id, est_membre_organisation,
-- est_admin_organisation, la branche organisation de acces_participant, acces_participant_pour et
-- factures_coherence_beneficiaire, la clause organisation des règles d'écriture de participants, et
-- (même PR) l'action publique non authentifiée qui créait une organisation (api/organisation.ts).
--
-- CE QUI EST GARDÉ, RENOMMÉ : les 24 règles « orga_* ». Malgré leur préfixe, ce sont les règles d'accès
-- PAR LE BÉNÉFICIAIRE (acces_participant : « ce bénéficiaire est à moi »), et les plus complètes : elles
-- portent aussi les contrôles d'écriture croisée. La première version de cette migration les supprimait ;
-- son garde-fou l'a arrêtée sur staging le 2026-12-02 : des lignes sans praticien_id (écrites sous
-- service_role, où auth.uid() est vide : fixtures, anciennes données) n'étaient visibles de leur
-- propriétaire QUE par elles (staging : 50 contrats, 2 bilans, 2 séances…). Elles deviennent
-- acces_beneficiaire_* / lecture_beneficiaire_*, avec la même expression : aucun accès ne change.
-- Les dédoublonner avec les règles fondées sur praticien_id suppose d'abord de garantir praticien_id
-- sur chaque ligne (reprise des données) : chantier séparé.
--
-- Ce qui ne change pas non plus : structures, portail de structure, code d'accès des bénéficiaires ;
-- clés praticien_id en ON DELETE SET NULL (supprimer un compte ne supprime pas de dossier de santé).
--
-- Garde-fou : arrêt (rien n'est appliqué) si une organisation, un membre, une invitation ou un
-- bénéficiaire rattaché à une organisation existe. Sans CASCADE : une dépendance oubliée bloque au lieu
-- de partir en silence. Aucune table créée. Idempotente.

-- ---------- 0. garde-fous ----------
DO $gardes$
DECLARE
  v_rattache boolean;
BEGIN
  IF to_regclass('public.organisations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.organisations) THEN
      RAISE EXCEPTION 'Retrait des organisations : une organisation existe, retrait annulé';
    END IF;
  END IF;
  IF to_regclass('public.organisation_membres') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.organisation_membres) THEN
      RAISE EXCEPTION 'Retrait des organisations : un membre d''organisation existe, retrait annulé';
    END IF;
  END IF;
  IF to_regclass('public.organisation_invitations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.organisation_invitations) THEN
      RAISE EXCEPTION 'Retrait des organisations : une invitation existe, retrait annulé';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'participants' AND column_name = 'organisation_id') THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.participants WHERE organisation_id IS NOT NULL)' INTO v_rattache;
    IF v_rattache THEN
      RAISE EXCEPTION 'Retrait des organisations : un bénéficiaire est rattaché à une organisation, retrait annulé';
    END IF;
  END IF;

END
$gardes$;

-- ---------- 1. accès : le praticien propriétaire, seul ----------
CREATE OR REPLACE FUNCTION public.acces_participant(p_participant_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM participants p
    WHERE p.id = p_participant_id
      AND p.praticien_id = auth.uid()
  );
$function$;

-- Même règle pour un utilisateur donné (ouverture de l'espace bénéficiaire par son praticien,
-- api/_lib/patientSession.ts, sous service_role : auth.uid() y est vide).
CREATE OR REPLACE FUNCTION public.acces_participant_pour(p_participant_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM participants p
    WHERE p.id = p_participant_id
      AND p.praticien_id = p_user_id
  );
$function$;

-- Corps repris de 20261106100000 (dernière définition), sans la branche organisation.
CREATE OR REPLACE FUNCTION public.factures_coherence_beneficiaire()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c  public.contrats%ROWTYPE;
  pa public.participants%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.contrats WHERE id = NEW.contrat_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Facture : contrat introuvable';
  END IF;
  IF c.participant_id IS DISTINCT FROM NEW.participant_id THEN
    RAISE EXCEPTION 'Facture : le bénéficiaire doit être celui du contrat';
  END IF;
  SELECT * INTO pa FROM public.participants WHERE id = NEW.participant_id;
  IF coalesce(c.praticien_id, pa.praticien_id) IS DISTINCT FROM NEW.praticien_id THEN
    RAISE EXCEPTION 'Facture : le praticien doit être celui du contrat';
  END IF;
  -- Le bénéficiaire appartient au praticien qui facture (même règle que acces_participant, évaluée pour
  -- NEW.praticien_id et non pour auth.uid(), absent sous service_role).
  IF pa.praticien_id IS DISTINCT FROM NEW.praticien_id THEN
    RAISE EXCEPTION 'Facture : ce bénéficiaire n''appartient pas au praticien qui facture';
  END IF;
  RETURN NEW;
END;
$function$;

-- Commentaire seul mis à jour ; corps identique à la définition en base.
CREATE OR REPLACE FUNCTION public.dupliquer_programme_modele(p_modele_id uuid, p_participant_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
  DECLARE
    v_modele            programmes_modeles%ROWTYPE;
    v_new_programme_id  UUID;
    v_seance            programme_modele_seances%ROWTYPE;
    v_new_seance_id     UUID;
    v_exercice          programme_modele_exercices%ROWTYPE;
    v_planning          programme_modele_planning%ROWTYPE;
    v_mapped_seance_id  UUID;
    v_seance_id_map     JSONB := '{}'::jsonb;
  BEGIN
    -- (a) Le modèle doit exister ET appartenir au praticien appelant.
    SELECT * INTO v_modele
    FROM programmes_modeles
    WHERE id = p_modele_id AND praticien_id = auth.uid();

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Modèle introuvable ou accès refusé';
    END IF;

    -- (b) Le bénéficiaire cible doit être accessible à l'appelant — réutilise
    -- acces_participant(), pas de check ad hoc : le praticien propriétaire du
    -- bénéficiaire (mode organisation retiré le 2026-12-01, 20261201150000).
    IF NOT public.acces_participant(p_participant_id) THEN
      RAISE EXCEPTION 'Bénéficiaire introuvable ou accès refusé';
    END IF;

    -- 1. Créer le programme réel (praticien_id auto-rempli par le trigger existant)
    INSERT INTO programmes (
      participant_id, nom, titre, objectif, objectif_seances_autonomes,
      message_motivation, type, actif, date_creation, date_debut, exercices, suivi_semaines
    ) VALUES (
      p_participant_id, v_modele.nom, v_modele.nom, v_modele.objectif, v_modele.objectif_seances_autonomes,
      v_modele.message_motivation, v_modele.type, true, CURRENT_DATE, CURRENT_DATE, '[]'::jsonb, '[]'::jsonb
    )
    RETURNING id INTO v_new_programme_id;

    -- 2. Copier chaque séance, puis (dans la même itération) ses exercices —
    --    v_new_seance_id vient tout juste d'être produit par RETURNING, aucune
    --    ambiguïté possible avec l'ancien id de la séance modèle.
    FOR v_seance IN
      SELECT * FROM programme_modele_seances WHERE modele_id = p_modele_id ORDER BY ordre
    LOOP
      INSERT INTO programme_seances (programme_id, nom, description, ordre)
      VALUES (v_new_programme_id, v_seance.nom, v_seance.description, v_seance.ordre)
      RETURNING id INTO v_new_seance_id;

      -- Mémorisé pour le planning, traité plus loin dans une boucle séparée.
      v_seance_id_map := v_seance_id_map || jsonb_build_object(v_seance.id::text, v_new_seance_id::text);

      FOR v_exercice IN
        SELECT * FROM programme_modele_exercices WHERE seance_id = v_seance.id ORDER BY ordre
      LOOP
        INSERT INTO programme_exercices (
          seance_id, nom, categorie, description, conseil_securite,
          series, repetitions, duree_secondes, ordre
        ) VALUES (
          v_new_seance_id, v_exercice.nom, v_exercice.categorie, v_exercice.description,
          v_exercice.conseil_securite, v_exercice.series, v_exercice.repetitions,
          v_exercice.duree_secondes, v_exercice.ordre
        );
      END LOOP;
    END LOOP;

    -- 3. Copier le planning en recâblant seance_id via la correspondance construite ci-dessus.
    FOR v_planning IN
      SELECT * FROM programme_modele_planning WHERE modele_id = p_modele_id
    LOOP
      v_mapped_seance_id := (v_seance_id_map ->> v_planning.seance_id::text)::uuid;

      IF v_mapped_seance_id IS NULL THEN
        RAISE EXCEPTION 'Incohérence de données : séance modèle % introuvable dans la correspondance', v_planning.seance_id;
      END IF;

      INSERT INTO programme_planning (programme_id, seance_id, jour)
      VALUES (v_new_programme_id, v_mapped_seance_id, v_planning.jour);
    END LOOP;

    RETURN v_new_programme_id;
  END;
  $function$;

-- ---------- 2. écriture des bénéficiaires : sans la clause organisation ----------
ALTER POLICY "participants_insert" ON public.participants
  WITH CHECK (praticien_id = auth.uid() AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id)));
ALTER POLICY "participants_update" ON public.participants
  WITH CHECK (praticien_id = auth.uid() AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id)));

-- ---------- 3. les 24 règles « orga_* » : gardées, renommées (même expression) ----------
DO $renommage$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('audit_logs', 'orga_lecture_audit_logs', 'lecture_beneficiaire_audit_logs'),
    ('bilans', 'orga_acces_bilans', 'acces_beneficiaire_bilans'),
    ('comptes_rendus_seances', 'orga_acces_comptes_rendus_seances', 'acces_beneficiaire_comptes_rendus_seances'),
    ('contrats', 'orga_acces_contrats', 'acces_beneficiaire_contrats'),
    ('cours_collectifs', 'orga_acces_cours_collectifs', 'acces_beneficiaire_cours_collectifs'),
    ('documents_patient', 'orga_acces_documents_patient', 'acces_beneficiaire_documents_patient'),
    ('exercices_libres_activations', 'orga_acces_exercices_libres_activations', 'acces_beneficiaire_exercices_libres_activations'),
    ('exercices_libres_validations', 'orga_lecture_exercices_libres_validations', 'lecture_beneficiaire_exercices_libres_validations'),
    ('exercices_realises', 'orga_acces_exercices_realises', 'acces_beneficiaire_exercices_realises'),
    ('notes_seances', 'orga_acces_notes_seances', 'acces_beneficiaire_notes_seances'),
    ('participants', 'orga_acces_participants', 'acces_beneficiaire_participants'),
    ('participations_cours_collectifs', 'orga_acces_participations_cours_collectifs', 'acces_beneficiaire_participations_cours_collectifs'),
    ('programme_exercices', 'orga_acces_programme_exercices', 'acces_beneficiaire_programme_exercices'),
    ('programme_planning', 'orga_acces_programme_planning', 'acces_beneficiaire_programme_planning'),
    ('programme_seances', 'orga_acces_programme_seances', 'acces_beneficiaire_programme_seances'),
    ('programmes', 'orga_acces_programmes', 'acces_beneficiaire_programmes'),
    ('push_subscriptions', 'orga_lecture_push_subscriptions', 'lecture_beneficiaire_push_subscriptions'),
    ('rappels_envoyes', 'orga_lecture_rappels_envoyes', 'lecture_beneficiaire_rappels_envoyes'),
    ('retours_seance', 'orga_lecture_retours_seance', 'lecture_beneficiaire_retours_seance'),
    ('seances', 'orga_acces_seances', 'acces_beneficiaire_seances'),
    ('seances_patient', 'orga_acces_seances_patient', 'acces_beneficiaire_seances_patient'),
    ('tarifs_contrats', 'orga_acces_tarifs_contrats', 'acces_beneficiaire_tarifs_contrats'),
    ('tests_etalons_activations', 'orga_acces_tests_etalons_activations', 'acces_beneficiaire_tests_etalons_activations'),
    ('tests_etalons_resultats', 'orga_lecture_tests_etalons_resultats', 'lecture_beneficiaire_tests_etalons_resultats')
  ) AS v(table_, ancien, nouveau)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = r.table_ AND policyname = r.ancien)
       AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = r.table_ AND policyname = r.nouveau) THEN
      EXECUTE format('ALTER POLICY %I ON public.%I RENAME TO %I', r.ancien, r.table_, r.nouveau);
    END IF;
  END LOOP;
END
$renommage$;

-- La seule de ces règles qui citait les organisations : son contrôle d'écriture, sans la clause.
ALTER POLICY "acces_beneficiaire_participants" ON public.participants
  WITH CHECK (acces_participant(id) AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id)));

-- ---------- 4. colonne, fonctions, tables ----------
ALTER TABLE public.participants DROP CONSTRAINT IF EXISTS participants_orga_ou_portail;
ALTER TABLE public.participants DROP COLUMN IF EXISTS organisation_id;

DROP TABLE IF EXISTS public.organisation_invitations;
DROP TABLE IF EXISTS public.organisation_membres;
DROP TABLE IF EXISTS public.organisation_demande_attempts;
DROP TABLE IF EXISTS public.organisations;

DROP FUNCTION IF EXISTS public.est_membre_organisation(uuid);
DROP FUNCTION IF EXISTS public.est_admin_organisation(uuid);

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_src text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname LIKE 'organisation%') THEN
    RAISE EXCEPTION 'Retrait des organisations : une table, un index ou une séquence d''organisation subsiste';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
             AND (policyname LIKE 'orga%' OR coalesce(qual, '') || coalesce(with_check, '') ~* 'organisation')) THEN
    RAISE EXCEPTION 'Retrait des organisations : une règle d''accès cite encore les organisations';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'public' AND (p.proname ~* 'organisation'
                OR (p.prosrc ~* 'organisation' AND p.proname <> 'dupliquer_programme_modele'))) THEN
    RAISE EXCEPTION 'Retrait des organisations : une fonction cite encore les organisations';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND column_name = 'organisation_id') THEN
    RAISE EXCEPTION 'Retrait des organisations : une colonne organisation_id subsiste';
  END IF;
  -- Les droits des fonctions d'accès sont inchangés (CREATE OR REPLACE les garde).
  IF NOT has_function_privilege('authenticated', 'public.acces_participant(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.acces_participant(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.acces_participant_pour(uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.acces_participant_pour(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.factures_coherence_beneficiaire()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Retrait des organisations : droits des fonctions d''accès modifiés';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
        AND policyname IN ('lecture_beneficiaire_audit_logs', 'acces_beneficiaire_bilans', 'acces_beneficiaire_comptes_rendus_seances', 'acces_beneficiaire_contrats', 'acces_beneficiaire_cours_collectifs', 'acces_beneficiaire_documents_patient', 'acces_beneficiaire_exercices_libres_activations', 'lecture_beneficiaire_exercices_libres_validations', 'acces_beneficiaire_exercices_realises', 'acces_beneficiaire_notes_seances', 'acces_beneficiaire_participants', 'acces_beneficiaire_participations_cours_collectifs', 'acces_beneficiaire_programme_exercices', 'acces_beneficiaire_programme_planning', 'acces_beneficiaire_programme_seances', 'acces_beneficiaire_programmes', 'lecture_beneficiaire_push_subscriptions', 'lecture_beneficiaire_rappels_envoyes', 'lecture_beneficiaire_retours_seance', 'acces_beneficiaire_seances', 'acces_beneficiaire_seances_patient', 'acces_beneficiaire_tarifs_contrats', 'acces_beneficiaire_tests_etalons_activations', 'lecture_beneficiaire_tests_etalons_resultats')) <> 24 THEN
    RAISE EXCEPTION 'Retrait des organisations : les 24 règles d''accès par le bénéficiaire ne sont pas toutes là';
  END IF;
  -- Chaque table qui avait une règle orga_* garde une règle de lecture.
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['audit_logs','bilans','comptes_rendus_seances','contrats','cours_collectifs',
        'documents_patient','exercices_libres_activations','exercices_libres_validations','exercices_realises',
        'notes_seances','participants','participations_cours_collectifs','programme_exercices','programme_planning',
        'programme_seances','programmes','push_subscriptions','rappels_envoyes','retours_seance','seances',
        'seances_patient','tarifs_contrats','tests_etalons_activations','tests_etalons_resultats']) AS t(nom)
     WHERE NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.nom
                         AND p.cmd IN ('SELECT', 'ALL'))) THEN
    RAISE EXCEPTION 'Retrait des organisations : une table a perdu toute règle de lecture';
  END IF;
END
$controle$;
