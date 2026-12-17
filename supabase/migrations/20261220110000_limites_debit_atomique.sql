-- Limites de débit patient comptées et enregistrées en une seule opération (audit de sécurité du
-- 2026-12-09, point F204, vérifié dans le code le 2026-12-17).
--
-- Pourquoi : api/_lib/patientAuth.ts (connexion par code, 5 / 15 min / IP) et
-- api/_lib/activiteRateLimit.ts (actions de l'espace patient, 10 / 10 min / bénéficiaire / type)
-- comptaient les tentatives récentes, PUIS enregistraient la nouvelle, en deux requêtes. Des requêtes
-- simultanées lisaient toutes le même compte et passaient toutes : le plafond ne tenait qu'en série.
--
-- Changement : la fonction consommer_limite_debit prend un verrou transactionnel sur la clé de comptage
-- (portée + IP, ou portée + bénéficiaire + type), compte la fenêtre, et n'enregistre la tentative que si
-- le plafond n'est pas atteint. Deux appels sur la même clé passent l'un après l'autre ; deux clés
-- différentes ne s'attendent pas. Elle renvoie true (tentative acceptée et comptée) ou false (refusée,
-- non comptée : même règle qu'avant, un refus n'allonge pas le blocage). Les seuils restent dans le code
-- (paramètres), comme avant. L'assistant (portée 'assistant') n'est pas concerné : il compte après la
-- réponse, pour un plafond de coût et non de sécurité.
--
-- Ordre de déploiement : cette migration AVANT le code qui l'appelle (staging, puis production avant le
-- merge). Le code garde un repli sur l'ancien comptage si la fonction est absente (erreur PGRST202),
-- pour qu'un ordre inversé ne coupe pas la connexion des bénéficiaires.
--
-- Droits : règle du 2026-08-29. Aucune table créée. La fonction est SECURITY INVOKER : elle s'exécute
-- avec les droits de service_role sur limites_debit (SELECT, INSERT), inchangés. EXECUTE retiré à
-- PUBLIC, anon et authenticated, accordé à service_role seul.
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable. Contrôle final : signature,
-- SECURITY INVOKER, search_path fixé, bénéficiaires d'EXECUTE exactement [service_role]. Termine par
-- un rechargement du cache de schéma de PostgREST.

DO $migration$
DECLARE
  v_execute text;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  IF to_regclass('public.limites_debit') IS NULL THEN
    RAISE EXCEPTION 'Table public.limites_debit absente (migration 20261211120000 à appliquer d''abord)';
  END IF;

  CREATE OR REPLACE FUNCTION public.consommer_limite_debit(
    p_portee text,
    p_ip text,
    p_participant_id uuid,
    p_type text,
    p_max integer,
    p_fenetre_minutes integer
  )
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = pg_catalog, public
  AS $fonction$
  DECLARE
    v_depuis timestamptz;
    v_nb integer;
  BEGIN
    IF p_max IS NULL OR p_max < 1 OR p_fenetre_minutes IS NULL OR p_fenetre_minutes < 1 THEN
      RAISE EXCEPTION 'Seuil de limite de débit invalide';
    END IF;
    v_depuis := now() - make_interval(mins => p_fenetre_minutes);

    IF p_portee = 'connexion_patient' THEN
      IF p_ip IS NULL OR p_ip = '' THEN
        RAISE EXCEPTION 'Limite de connexion : IP requise';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('limites_debit|connexion_patient|' || p_ip, 0));
      SELECT count(*) INTO v_nb FROM public.limites_debit
      WHERE portee = 'connexion_patient' AND ip = p_ip AND created_at >= v_depuis;
      IF v_nb >= p_max THEN
        RETURN false;
      END IF;
      INSERT INTO public.limites_debit (portee, ip) VALUES ('connexion_patient', p_ip);
      RETURN true;
    END IF;

    IF p_portee = 'activite_patient' THEN
      IF p_participant_id IS NULL OR p_type IS NULL OR p_type = '' THEN
        RAISE EXCEPTION 'Limite d''activité : bénéficiaire et type requis';
      END IF;
      PERFORM pg_advisory_xact_lock(
        hashtextextended('limites_debit|activite_patient|' || p_participant_id::text || '|' || p_type, 0));
      SELECT count(*) INTO v_nb FROM public.limites_debit
      WHERE portee = 'activite_patient' AND participant_id = p_participant_id AND type = p_type
        AND created_at >= v_depuis;
      IF v_nb >= p_max THEN
        RETURN false;
      END IF;
      INSERT INTO public.limites_debit (portee, participant_id, type) VALUES ('activite_patient', p_participant_id, p_type);
      RETURN true;
    END IF;

    RAISE EXCEPTION 'Portée de limite de débit non prise en charge : %', p_portee;
  END;
  $fonction$;

  REVOKE ALL ON FUNCTION public.consommer_limite_debit(text, text, uuid, text, integer, integer)
    FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.consommer_limite_debit(text, text, uuid, text, integer, integer)
    TO service_role;

  -- ---------- contrôle final ----------
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = 'public.consommer_limite_debit(text, text, uuid, text, integer, integer)'::regprocedure
      AND NOT p.prosecdef
      AND p.prorettype = 'boolean'::regtype
      AND p.proconfig @> ARRAY['search_path=pg_catalog, public']
  ) THEN
    RAISE EXCEPTION 'consommer_limite_debit absente ou mal déclarée (SECURITY INVOKER, search_path)';
  END IF;

  -- Bénéficiaires d'EXECUTE comparés à un ensemble exact (règle du 2026-08-29, docs/REGLES.md) : un
  -- droit accordé à un autre rôle, par défaut ou nommément, arrête la migration.
  SELECT string_agg(g, ', ' ORDER BY g) INTO v_execute FROM (
    SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS g
      FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.consommer_limite_debit(text, text, uuid, text, integer, integer)'::regprocedure
       AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
  ) t;
  IF v_execute IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'consommer_limite_debit : EXECUTE accordé à [%], attendu [service_role]', coalesce(v_execute, 'personne');
  END IF;

  -- PostgREST recharge son cache de schéma (Supabase le fait seul ; la cible Clever Cloud écoute ce
  -- canal) : sans cela, l'API répondrait PGRST202 et le code resterait sur l'ancien comptage.
  NOTIFY pgrst, 'reload schema';
END
$migration$;
