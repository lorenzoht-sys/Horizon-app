-- Retrait des trois anciennes tables de limite de débit (lot Q-8C2, 2026-12-11). Étape B sur deux.
--
-- ⚠️ À APPLIQUER APRÈS LE DÉPLOIEMENT DU CODE, ET AU MOINS UNE HEURE APRÈS L'ÉTAPE A
-- (20261211120000_limites_debit_creation.sql). Exception à la règle « migration avant le merge »
-- (docs/REGLES.md), parce que la dépendance est inversée : l'ancien code écrit dans ces tables, et les
-- supprimer sous lui le ferait échouer à chaque connexion patient, chaque appel à l'assistant et chaque
-- action patient. Le nouveau code n'y touche plus.
--   - après le déploiement : sinon l'ancien code les utilise encore ;
--   - une heure après A : les lignes que A n'a pas copiées sont alors toutes hors de la plus longue
--     fenêtre (60 min, assistant). Rien de ce qui est supprimé ne compte encore.
--
-- Garde : si une des anciennes tables a reçu une ligne dans les 10 dernières minutes, l'ancien code tourne
-- encore quelque part (déploiement pas terminé, ancienne instance encore chaude) : la migration lève et ne
-- supprime rien. Attendre, vérifier le déploiement, rejouer.
--
-- DROP sans CASCADE : si un objet dépend encore d'une de ces tables (vue, fonction compilée…), la migration
-- échoue au lieu de l'emporter avec elle. Les séquences d'identité et les index disparaissent avec leur
-- table (ils lui appartiennent, ce ne sont pas des dépendances emportées par CASCADE).
--
-- Droits retirés avec les tables : patient_login_attempts portait encore REFERENCES, TRIGGER et TRUNCATE
-- pour authenticated (dette héritée, tests/security/rls.spec.ts), et ALL pour service_role sur les trois.
-- Idempotente : un rejeu après le retrait ne fait rien.

-- ---------- garde ----------
DO $garde$
DECLARE
  v_recente text := '';
BEGIN
  IF to_regclass('public.limites_debit') IS NULL THEN
    RAISE EXCEPTION 'limites_debit absente : appliquer d''abord 20261211120000_limites_debit_creation.sql';
  END IF;

  IF to_regclass('public.patient_login_attempts') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.patient_login_attempts WHERE created_at > now() - interval '10 minutes') THEN
    v_recente := v_recente || ' patient_login_attempts';
  END IF;
  IF to_regclass('public.claude_rate_limit') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.claude_rate_limit WHERE created_at > now() - interval '10 minutes') THEN
    v_recente := v_recente || ' claude_rate_limit';
  END IF;
  IF to_regclass('public.patient_activite_rate_limit') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.patient_activite_rate_limit WHERE created_at > now() - interval '10 minutes') THEN
    v_recente := v_recente || ' patient_activite_rate_limit';
  END IF;

  IF v_recente <> '' THEN
    RAISE EXCEPTION 'Ligne(s) écrite(s) il y a moins de 10 minutes dans :% — l''ancien code tourne encore, rien n''est supprimé', v_recente;
  END IF;
END
$garde$;

-- ---------- retrait ----------
DROP TABLE IF EXISTS public.patient_login_attempts;
DROP TABLE IF EXISTS public.claude_rate_limit;
DROP TABLE IF EXISTS public.patient_activite_rate_limit;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF to_regclass('public.patient_login_attempts') IS NOT NULL
     OR to_regclass('public.claude_rate_limit') IS NOT NULL
     OR to_regclass('public.patient_activite_rate_limit') IS NOT NULL THEN
    RAISE EXCEPTION 'Une ancienne table de limite de débit existe encore';
  END IF;
  IF to_regclass('public.patient_login_attempts_id_seq') IS NOT NULL
     OR to_regclass('public.claude_rate_limit_id_seq') IS NOT NULL
     OR to_regclass('public.patient_activite_rate_limit_id_seq') IS NOT NULL THEN
    RAISE EXCEPTION 'Une séquence d''une ancienne table de limite de débit existe encore';
  END IF;
  IF to_regclass('public.limites_debit') IS NULL
     OR NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.limites_debit'::regclass) THEN
    RAISE EXCEPTION 'limites_debit absente ou sans RLS forcée';
  END IF;
END
$controle$;
