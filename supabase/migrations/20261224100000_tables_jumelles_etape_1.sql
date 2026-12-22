-- Tables jumelles réunies, étape 1 sur 2 (2026-12-24) : 50 tables, puis 46 après l'étape 2.
--
-- Pourquoi : ces tables vont par paires et disent deux fois la même chose, avec leurs règles d'accès, leurs index et leur code.
--   tests_etalons_activations   + exercices_libres_activations  -> activites_autonomes
--   tests_etalons_resultats     + exercices_libres_validations  -> activites_autonomes_resultats
--   praticien_push_subscriptions                                -> push_subscriptions
--   structure_access_logs                                       -> audit_logs
-- « Activité autonome » : ce que le bénéficiaire fait seul, hors programme (test chronométré ou exercice).
--
-- Étape 1 (ce fichier) : AJOUTE et recopie, ne retire rien. Des triggers provisoires recopient aussi chaque
-- écriture de l'ancienne version de l'application, encore ouverte sur certains appareils : ce fichier peut
-- donc précéder le déploiement du code.
-- Étape 2 (20261225100000, après déploiement) : contrôle qu'il ne manque rien, puis retire les six anciennes tables.
--
-- Droits inchangés, sauf un resserrement : authenticated n'a plus que SELECT sur les résultats (les autres
-- droits étaient déjà neutralisés par la RLS). Idempotente. Contrôle final.

-- ---------- 1. activités autonomes ----------
CREATE TABLE IF NOT EXISTS public.activites_autonomes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id    uuid NOT NULL REFERENCES public.participants(id) ON DELETE CASCADE,
  praticien_id      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  type              text NOT NULL,
  -- Identifiant du test (src/data/testsEtalons.ts) ou de l'exercice (catalogue ou exercice personnel).
  reference         text NOT NULL,
  nom               text,
  description       text,
  consigne_securite text,
  categorie         text,
  actif             boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activites_autonomes_type CHECK (type IN ('test', 'exercice')),
  -- Un exercice garde son libellé au moment où il est donné ; celui d'un test vient de l'application.
  CONSTRAINT activites_autonomes_nom CHECK (type <> 'exercice' OR nom IS NOT NULL),
  CONSTRAINT activites_autonomes_unique UNIQUE (participant_id, type, reference)
);
COMMENT ON TABLE public.activites_autonomes IS
  'Ce que le praticien propose hors programme : tests chronométrés et exercices libres. Rien n''est visible du bénéficiaire sans actif = true.';

CREATE TABLE IF NOT EXISTS public.activites_autonomes_resultats (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id uuid NOT NULL REFERENCES public.participants(id) ON DELETE CASCADE,
  type           text NOT NULL,
  reference      text NOT NULL,
  date           date NOT NULL,
  valeur         integer,
  fait           boolean,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activites_autonomes_resultats_forme CHECK (
    (type = 'test' AND valeur IS NOT NULL AND valeur >= 0 AND fait IS NULL AND note IS NULL)
    OR (type = 'exercice' AND fait IS NOT NULL AND valeur IS NULL))
);
COMMENT ON TABLE public.activites_autonomes_resultats IS
  'Saisies du bénéficiaire : valeur d''un test (plusieurs par jour possibles) ou exercice fait (un par jour).';
CREATE INDEX IF NOT EXISTS activites_autonomes_resultats_suivi_idx
  ON public.activites_autonomes_resultats (participant_id, type, date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS activites_autonomes_resultats_exercice_jour_idx
  ON public.activites_autonomes_resultats (participant_id, reference, date) WHERE type = 'exercice';

ALTER TABLE public.activites_autonomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activites_autonomes_resultats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.activites_autonomes, public.activites_autonomes_resultats FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.activites_autonomes TO authenticated;
GRANT SELECT ON public.activites_autonomes_resultats TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.activites_autonomes, public.activites_autonomes_resultats TO service_role;

DROP POLICY IF EXISTS acces_beneficiaire_activites_autonomes ON public.activites_autonomes;
CREATE POLICY acces_beneficiaire_activites_autonomes ON public.activites_autonomes TO authenticated
  USING (public.acces_participant(participant_id))
  WITH CHECK (public.acces_participant(participant_id) AND (praticien_id IS NULL OR praticien_id = auth.uid()));
DROP POLICY IF EXISTS lecture_beneficiaire_activites_autonomes_resultats ON public.activites_autonomes_resultats;
CREATE POLICY lecture_beneficiaire_activites_autonomes_resultats ON public.activites_autonomes_resultats FOR SELECT TO authenticated
  USING (public.acces_participant(participant_id));

-- ---------- 2. abonnements aux notifications ----------
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS praticien_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.push_subscriptions ALTER COLUMN participant_id DROP NOT NULL;
ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_un_destinataire;
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_un_destinataire CHECK (num_nonnulls(participant_id, praticien_id) = 1);
ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_praticien_id_endpoint_key;
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_praticien_id_endpoint_key UNIQUE (praticien_id, endpoint);
COMMENT ON TABLE public.push_subscriptions IS
  'Appareils abonnés aux notifications : ceux d''un bénéficiaire (participant_id) OU ceux d''un praticien (praticien_id).';

-- Le praticien gère ses propres appareils ; ceux de ses bénéficiaires restent en lecture seule.
DROP POLICY IF EXISTS proprietaire_push_subscriptions ON public.push_subscriptions;
CREATE POLICY proprietaire_push_subscriptions ON public.push_subscriptions TO authenticated
  USING (praticien_id = auth.uid()) WITH CHECK (praticien_id = auth.uid());

-- ---------- 3. journal des accès ----------
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS structure_id uuid REFERENCES public.structures(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.audit_logs.structure_id IS 'Accès au portail d''une structure (event_type = structure_acces) ; sert aussi à limiter le débit.';
CREATE INDEX IF NOT EXISTS idx_audit_logs_structure_date ON public.audit_logs (structure_id, created_at) WHERE structure_id IS NOT NULL;

-- Toujours inaltérable. Seule exception, comme avant : un lien vidé parce que le bénéficiaire (et maintenant la
-- structure) a été supprimé. La trace reste.
CREATE OR REPLACE FUNCTION public.audit_logs_immuable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.participant_id IS NOT DISTINCT FROM OLD.participant_id OR NEW.participant_id IS NULL)
     AND (NEW.structure_id   IS NOT DISTINCT FROM OLD.structure_id   OR NEW.structure_id   IS NULL)
     AND (NEW.participant_id IS DISTINCT FROM OLD.participant_id OR NEW.structure_id IS DISTINCT FROM OLD.structure_id)
     AND NEW.id         IS NOT DISTINCT FROM OLD.id
     AND NEW.event_type IS NOT DISTINCT FROM OLD.event_type
     AND NEW.ip         IS NOT DISTINCT FROM OLD.ip
     AND NEW.success    IS NOT DISTINCT FROM OLD.success
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
     AND NEW.metadata   IS NOT DISTINCT FROM OLD.metadata
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'audit_logs est append-only : UPDATE/DELETE interdits (voir docs/REGLES.md pour la procédure de purge RGPD délibérée)';
END;
$fn$;

DROP POLICY IF EXISTS lecture_beneficiaire_audit_logs ON public.audit_logs;
CREATE POLICY lecture_beneficiaire_audit_logs ON public.audit_logs FOR SELECT TO authenticated
  USING ((participant_id IS NOT NULL AND public.acces_participant(participant_id))
      OR (structure_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.structures s WHERE s.id = audit_logs.structure_id AND s.praticien_id = auth.uid())));

-- ---------- 4. recopie des écritures de l'ancienne version (provisoire, retirée à l'étape 2) ----------
-- SECURITY INVOKER : chaque recopie passe par les mêmes droits que l'écriture d'origine.
CREATE OR REPLACE FUNCTION public.recopier_table_jumelle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'tests_etalons_activations' THEN
    INSERT INTO public.activites_autonomes (id, participant_id, praticien_id, type, reference, actif, created_at)
    VALUES (NEW.id, NEW.participant_id, NEW.praticien_id, 'test', NEW.test_id, NEW.actif, NEW.created_at)
    ON CONFLICT (participant_id, type, reference) DO UPDATE SET actif = excluded.actif, praticien_id = excluded.praticien_id;
  ELSIF TG_TABLE_NAME = 'exercices_libres_activations' THEN
    INSERT INTO public.activites_autonomes (id, participant_id, praticien_id, type, reference, nom, description, consigne_securite, categorie, actif, created_at)
    VALUES (NEW.id, NEW.participant_id, NEW.praticien_id, 'exercice', NEW.exercice_id, NEW.nom, NEW.description, NEW.consigne_securite, NEW.categorie, NEW.actif, NEW.created_at)
    ON CONFLICT (participant_id, type, reference) DO UPDATE SET actif = excluded.actif, praticien_id = excluded.praticien_id,
      nom = excluded.nom, description = excluded.description, consigne_securite = excluded.consigne_securite, categorie = excluded.categorie;
  ELSIF TG_TABLE_NAME = 'tests_etalons_resultats' THEN
    INSERT INTO public.activites_autonomes_resultats (id, participant_id, type, reference, date, valeur, created_at)
    VALUES (NEW.id, NEW.participant_id, 'test', NEW.test_id, NEW.date_test, NEW.valeur, NEW.created_at)
    ON CONFLICT (id) DO UPDATE SET valeur = excluded.valeur, date = excluded.date;
  ELSIF TG_TABLE_NAME = 'exercices_libres_validations' THEN
    INSERT INTO public.activites_autonomes_resultats (id, participant_id, type, reference, date, fait, note, created_at)
    VALUES (NEW.id, NEW.participant_id, 'exercice', NEW.exercice_id, NEW.date, NEW.fait, NEW.note, NEW.created_at)
    ON CONFLICT (participant_id, reference, date) WHERE type = 'exercice' DO UPDATE SET fait = excluded.fait, note = excluded.note;
  ELSIF TG_TABLE_NAME = 'praticien_push_subscriptions' THEN
    IF TG_OP = 'DELETE' THEN
      DELETE FROM public.push_subscriptions WHERE praticien_id = OLD.praticien_id AND endpoint = OLD.endpoint;
      RETURN NULL;
    END IF;
    INSERT INTO public.push_subscriptions (id, praticien_id, endpoint, p256dh, auth_key, user_agent, created_at)
    VALUES (NEW.id, NEW.praticien_id, NEW.endpoint, NEW.p256dh, NEW.auth_key, NEW.user_agent, NEW.created_at)
    ON CONFLICT (praticien_id, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth_key = excluded.auth_key, user_agent = excluded.user_agent;
  ELSIF TG_TABLE_NAME = 'structure_access_logs' THEN
    INSERT INTO public.audit_logs (event_type, structure_id, ip, success, created_at, metadata)
    VALUES ('structure_acces', NEW.structure_id, NEW.ip, true, NEW.accessed_at, jsonb_build_object('ancien_id', NEW.id));
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.recopier_table_jumelle() FROM PUBLIC, anon, authenticated, service_role;

DO $triggers$
DECLARE v_table text;
BEGIN
  -- Rejouable après l'étape 2 : les anciennes tables n'existent plus.
  IF to_regclass('public.tests_etalons_activations') IS NULL THEN RETURN; END IF;
  FOREACH v_table IN ARRAY ARRAY['tests_etalons_activations', 'exercices_libres_activations', 'tests_etalons_resultats', 'exercices_libres_validations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS recopie_jumelle ON public.%I', v_table);
    EXECUTE format('CREATE TRIGGER recopie_jumelle AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.recopier_table_jumelle()', v_table);
  END LOOP;
  DROP TRIGGER IF EXISTS recopie_jumelle ON public.praticien_push_subscriptions;
  CREATE TRIGGER recopie_jumelle AFTER INSERT OR UPDATE OR DELETE ON public.praticien_push_subscriptions FOR EACH ROW EXECUTE FUNCTION public.recopier_table_jumelle();
  DROP TRIGGER IF EXISTS recopie_jumelle ON public.structure_access_logs;
  CREATE TRIGGER recopie_jumelle AFTER INSERT ON public.structure_access_logs FOR EACH ROW EXECUTE FUNCTION public.recopier_table_jumelle();

  -- ---------- 5. reprise de l'existant : seulement ce qui manque ----------
  INSERT INTO public.activites_autonomes (id, participant_id, praticien_id, type, reference, actif, created_at)
  SELECT id, participant_id, praticien_id, 'test', test_id, actif, created_at FROM public.tests_etalons_activations
  ON CONFLICT DO NOTHING;
  INSERT INTO public.activites_autonomes (id, participant_id, praticien_id, type, reference, nom, description, consigne_securite, categorie, actif, created_at)
  SELECT id, participant_id, praticien_id, 'exercice', exercice_id, nom, description, consigne_securite, categorie, actif, created_at FROM public.exercices_libres_activations
  ON CONFLICT DO NOTHING;
  INSERT INTO public.activites_autonomes_resultats (id, participant_id, type, reference, date, valeur, created_at)
  SELECT id, participant_id, 'test', test_id, date_test, valeur, created_at FROM public.tests_etalons_resultats
  ON CONFLICT DO NOTHING;
  INSERT INTO public.activites_autonomes_resultats (id, participant_id, type, reference, date, fait, note, created_at)
  SELECT id, participant_id, 'exercice', exercice_id, date, fait, note, created_at FROM public.exercices_libres_validations
  ON CONFLICT DO NOTHING;
  INSERT INTO public.push_subscriptions (id, praticien_id, endpoint, p256dh, auth_key, user_agent, created_at)
  SELECT id, praticien_id, endpoint, p256dh, auth_key, user_agent, created_at FROM public.praticien_push_subscriptions
  ON CONFLICT DO NOTHING;
  INSERT INTO public.audit_logs (event_type, structure_id, ip, success, created_at, metadata)
  SELECT 'structure_acces', l.structure_id, l.ip, true, l.accessed_at, jsonb_build_object('ancien_id', l.id)
    FROM public.structure_access_logs l
   WHERE NOT EXISTS (SELECT 1 FROM public.audit_logs a WHERE a.event_type = 'structure_acces' AND a.metadata ->> 'ancien_id' = l.id::text)
   ORDER BY l.id;
END
$triggers$;

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_manque integer; v_droits text;
BEGIN
  IF to_regclass('public.tests_etalons_activations') IS NOT NULL THEN
    SELECT
      (SELECT count(*) FROM public.tests_etalons_activations t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes a WHERE a.type = 'test' AND a.participant_id = t.participant_id AND a.reference = t.test_id))
    + (SELECT count(*) FROM public.exercices_libres_activations t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes a WHERE a.type = 'exercice' AND a.participant_id = t.participant_id AND a.reference = t.exercice_id))
    + (SELECT count(*) FROM public.tests_etalons_resultats t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes_resultats r WHERE r.id = t.id AND r.valeur = t.valeur))
    + (SELECT count(*) FROM public.exercices_libres_validations t WHERE NOT EXISTS (SELECT 1 FROM public.activites_autonomes_resultats r WHERE r.type = 'exercice' AND r.participant_id = t.participant_id AND r.reference = t.exercice_id AND r.date = t.date))
    + (SELECT count(*) FROM public.praticien_push_subscriptions t WHERE NOT EXISTS (SELECT 1 FROM public.push_subscriptions p WHERE p.praticien_id = t.praticien_id AND p.endpoint = t.endpoint))
    + (SELECT count(*) FROM public.structure_access_logs t WHERE NOT EXISTS (SELECT 1 FROM public.audit_logs a WHERE a.event_type = 'structure_acces' AND a.metadata ->> 'ancien_id' = t.id::text))
    INTO v_manque;
    IF v_manque > 0 THEN RAISE EXCEPTION 'Tables jumelles, étape 1 : % ligne(s) non recopiée(s)', v_manque; END IF;
  END IF;

  SELECT string_agg(format('%s:%s:%s', x.t, x.r, x.p), ', ' ORDER BY x.t, x.r, x.p) INTO v_droits
    FROM (SELECT t, r, p FROM unnest(ARRAY['activites_autonomes', 'activites_autonomes_resultats']) t, unnest(ARRAY['anon', 'authenticated']) r,
            unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p) x
   WHERE has_table_privilege(x.r, format('public.%I', x.t), x.p);
  IF v_droits IS DISTINCT FROM 'activites_autonomes:authenticated:DELETE, activites_autonomes:authenticated:INSERT, activites_autonomes:authenticated:SELECT, activites_autonomes:authenticated:UPDATE, activites_autonomes_resultats:authenticated:SELECT' THEN
    RAISE EXCEPTION 'Tables jumelles, étape 1 : droits inattendus [%]', v_droits;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class WHERE oid IN ('public.activites_autonomes'::regclass, 'public.activites_autonomes_resultats'::regclass,
        'public.push_subscriptions'::regclass, 'public.audit_logs'::regclass) AND relrowsecurity) <> 4 THEN
    RAISE EXCEPTION 'Tables jumelles, étape 1 : RLS non activée partout';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.audit_logs'::regclass AND tgname = 'trg_audit_logs_immuable' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'Tables jumelles, étape 1 : le journal n''est plus inaltérable';
  END IF;
END
$controle$;
