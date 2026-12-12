-- Une seule table de limites de débit (lot Q-8C2, 2026-12-11). Étape A sur deux.
--
-- Trois tables faisaient la même chose, une ligne horodatée par tentative, comptée sur une fenêtre :
--   patient_login_attempts       connexion patient, 5 / 15 min / IP      (api/_lib/patientAuth.ts)
--   claude_rate_limit            assistant, 100 / 60 min / praticien     (api/_lib/rateLimit.ts)
--   patient_activite_rate_limit  activité patient, 10 / 10 min / participant / type (api/_lib/activiteRateLimit.ts)
-- Aucune n'était jamais purgée. Elles sont remplacées par limites_debit, discriminée par `portee`, et
-- purgée chaque heure par le cron existant (api/cron/rappels.ts, lignes de plus d'un jour). Les seuils et
-- les fenêtres ne changent pas : ils sont dans le code, pas dans la base.
--
-- Cette étape crée la table et y copie la dernière heure des trois anciennes (60 min = la plus longue
-- fenêtre, celle de l'assistant), pour que le nouveau code reprenne les compteurs en cours. Elle ne touche
-- pas aux anciennes tables : l'ancien code continue de tourner jusqu'au déploiement du nouveau. Leur
-- retrait est l'étape B (20261211120100_limites_debit_retrait_anciennes.sql), à appliquer APRÈS le
-- déploiement du code et au moins une heure après celle-ci.
--
-- Ordre :
--   1. appliquer cette migration (staging puis production) ;
--   2. merger et déployer le code qui lit et écrit limites_debit ;
--   3. au moins une heure après l'étape 1, et une fois le déploiement terminé : étape B.
-- Limite assumée : les tentatives enregistrées par l'ancien code entre l'étape 1 et le déploiement ne
-- sont pas recopiées ; elles manquent aux compteurs pendant au plus une fenêtre (15 min pour la connexion)
-- après le déploiement.
--
-- Colonnes : une par clé de comptage, la contrainte limites_debit_colonnes_par_portee impose exactement
-- celles de la portée. praticien_id sans clé étrangère, comme claude_rate_limit (un compte supprimé n'a
-- pas à bloquer la suppression, et la ligne disparaît à la purge). participant_id garde la cascade de
-- patient_activite_rate_limit (suppression d'un bénéficiaire).
--
-- Droits : règle du 2026-08-29. RLS activée et forcée, aucune policy ; aucun droit pour PUBLIC, anon ni
-- authenticated ; service_role : SELECT (compter), INSERT (enregistrer), DELETE (purge du cron, nettoyage
-- de l'e2e 09). Ni UPDATE ni TRUNCATE.
-- Idempotente : la copie ne se fait que sur une table vide (un rejeu ne double aucun compteur).

-- ---------- 1. table ----------
CREATE TABLE IF NOT EXISTS public.limites_debit (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  portee         text NOT NULL,
  ip             text,
  praticien_id   uuid,
  participant_id uuid REFERENCES public.participants(id) ON DELETE CASCADE,
  type           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT limites_debit_portee_valide
    CHECK (portee IN ('connexion_patient', 'assistant', 'activite_patient')),
  CONSTRAINT limites_debit_colonnes_par_portee CHECK (
       (portee = 'connexion_patient' AND ip IS NOT NULL
          AND praticien_id IS NULL AND participant_id IS NULL AND type IS NULL)
    OR (portee = 'assistant' AND praticien_id IS NOT NULL
          AND ip IS NULL AND participant_id IS NULL AND type IS NULL)
    OR (portee = 'activite_patient' AND participant_id IS NOT NULL AND type IS NOT NULL
          AND ip IS NULL AND praticien_id IS NULL)
  )
);

-- Un index par comptage, restreint à sa portée (mêmes colonnes que les index des anciennes tables).
CREATE INDEX IF NOT EXISTS idx_limites_debit_connexion_patient
  ON public.limites_debit (ip, created_at) WHERE portee = 'connexion_patient';
CREATE INDEX IF NOT EXISTS idx_limites_debit_assistant
  ON public.limites_debit (praticien_id, created_at) WHERE portee = 'assistant';
CREATE INDEX IF NOT EXISTS idx_limites_debit_activite_patient
  ON public.limites_debit (participant_id, type, created_at) WHERE portee = 'activite_patient';

ALTER TABLE public.limites_debit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.limites_debit FORCE ROW LEVEL SECURITY;

-- ---------- 2. droits ----------
-- En production, les privilèges par défaut de postgres accordent ALL à authenticated et service_role sur
-- toute nouvelle table et séquence : REVOKE explicite indispensable (docs/SCHEMA.md).
REVOKE ALL ON TABLE public.limites_debit FROM PUBLIC;
REVOKE ALL ON TABLE public.limites_debit FROM anon;
REVOKE ALL ON TABLE public.limites_debit FROM authenticated;
REVOKE ALL ON TABLE public.limites_debit FROM service_role;
GRANT SELECT, INSERT, DELETE ON TABLE public.limites_debit TO service_role;

REVOKE ALL ON SEQUENCE public.limites_debit_id_seq FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.limites_debit_id_seq FROM anon;
REVOKE ALL ON SEQUENCE public.limites_debit_id_seq FROM authenticated;
REVOKE ALL ON SEQUENCE public.limites_debit_id_seq FROM service_role;
GRANT USAGE ON SEQUENCE public.limites_debit_id_seq TO service_role;

-- ---------- 3. reprise des compteurs en cours ----------
-- Dernière heure seulement, et seulement si la table est vide : au rejeu, soit la copie a déjà eu lieu,
-- soit le nouveau code écrit déjà ici. Chaque ancienne table n'est lue que si elle existe encore (rejeu
-- après l'étape B, base recréée par `supabase db reset`).
DO $copie$
BEGIN
  IF EXISTS (SELECT 1 FROM public.limites_debit) THEN
    RAISE NOTICE 'limites_debit : déjà alimentée, aucune copie';
    RETURN;
  END IF;

  IF to_regclass('public.patient_login_attempts') IS NOT NULL THEN
    INSERT INTO public.limites_debit (portee, ip, created_at)
    SELECT 'connexion_patient', ip, created_at
      FROM public.patient_login_attempts
     WHERE created_at > now() - interval '1 hour';
  END IF;

  IF to_regclass('public.claude_rate_limit') IS NOT NULL THEN
    INSERT INTO public.limites_debit (portee, praticien_id, created_at)
    SELECT 'assistant', praticien_id, created_at
      FROM public.claude_rate_limit
     WHERE created_at > now() - interval '1 hour';
  END IF;

  -- Jointure sur participants : un participant_id orphelin est impossible (clé étrangère en cascade de
  -- l'ancienne table), la jointure le garantit aussi pour la nouvelle.
  IF to_regclass('public.patient_activite_rate_limit') IS NOT NULL THEN
    INSERT INTO public.limites_debit (portee, participant_id, type, created_at)
    SELECT 'activite_patient', a.participant_id, a.type, a.created_at
      FROM public.patient_activite_rate_limit a
      JOIN public.participants p ON p.id = a.participant_id
     WHERE a.created_at > now() - interval '1 hour';
  END IF;
END
$copie$;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_acl text;
BEGIN
  IF to_regclass('public.limites_debit') IS NULL THEN
    RAISE EXCEPTION 'limites_debit : table absente';
  END IF;
  IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.limites_debit'::regclass) THEN
    RAISE EXCEPTION 'limites_debit : la RLS doit être activée et forcée';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'limites_debit') THEN
    RAISE EXCEPTION 'limites_debit : aucune policy attendue';
  END IF;

  -- Ensemble exact des droits (docs/REGLES.md, règle de méthode) : tous les bénéficiaires hors
  -- propriétaire, PUBLIC compris.
  SELECT string_agg(s.g, ', ' ORDER BY s.g) INTO v_acl
    FROM (SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END
                 || '=' || a.privilege_type AS g
            FROM pg_class c
            CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
           WHERE c.oid = 'public.limites_debit'::regclass
             AND a.grantee <> c.relowner) s;
  IF v_acl IS DISTINCT FROM 'service_role=DELETE, service_role=INSERT, service_role=SELECT' THEN
    RAISE EXCEPTION 'limites_debit : droits = [%], attendu [service_role=DELETE, service_role=INSERT, service_role=SELECT]',
      COALESCE(v_acl, 'aucun');
  END IF;

  SELECT string_agg(s.g, ', ' ORDER BY s.g) INTO v_acl
    FROM (SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END
                 || '=' || a.privilege_type AS g
            FROM pg_class c
            CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('S', c.relowner))) a
           WHERE c.oid = 'public.limites_debit_id_seq'::regclass
             AND a.grantee <> c.relowner) s;
  IF v_acl IS DISTINCT FROM 'service_role=USAGE' THEN
    RAISE EXCEPTION 'limites_debit_id_seq : droits = [%], attendu [service_role=USAGE]', COALESCE(v_acl, 'aucun');
  END IF;

  IF (SELECT count(*) FROM pg_constraint
       WHERE conrelid = 'public.limites_debit'::regclass
         AND conname IN ('limites_debit_portee_valide', 'limites_debit_colonnes_par_portee')
         AND contype = 'c' AND convalidated) <> 2 THEN
    RAISE EXCEPTION 'limites_debit : contraintes de portée absentes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.limites_debit'::regclass AND contype = 'f'
                    AND confrelid = 'public.participants'::regclass AND confdeltype = 'c') THEN
    RAISE EXCEPTION 'limites_debit : clé étrangère participant_id en cascade absente';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'public.limites_debit'::regclass AND contype = 'f'
                AND confrelid <> 'public.participants'::regclass) THEN
    RAISE EXCEPTION 'limites_debit : clé étrangère inattendue';
  END IF;
  IF (SELECT count(*) FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = 'limites_debit'
         AND indexname IN ('idx_limites_debit_connexion_patient', 'idx_limites_debit_assistant',
                           'idx_limites_debit_activite_patient')) <> 3 THEN
    RAISE EXCEPTION 'limites_debit : index de comptage absents';
  END IF;
END
$controle$;
