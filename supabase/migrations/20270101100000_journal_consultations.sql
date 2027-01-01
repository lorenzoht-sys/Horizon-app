-- Consultation d'un dossier par son praticien, dans le journal des accès (2027-01-01).
--
-- Pourquoi : le contrat HDS demande l'historique des accès et consultations PAR PERSONNE. Le bénéficiaire et la structure
-- sont tracés ; le praticien ne l'était pas, parce qu'il lit la base directement, sans passer par une route du serveur.
--
-- Changement : une fonction, appelée quand une fiche s'ouvre. Elle écrit au plus une ligne par praticien, dossier et
-- demi-heure (aller et revenir sur une fiche n'est pas une nouvelle consultation). L'identité vient du jeton, jamais de
-- l'appel ; un dossier auquel il n'a pas accès n'est ni journalisé ni confirmé.
--
-- Au passage : authenticated perd les droits d'écriture sur audit_logs. Ils ne servaient à rien (aucune règle d'accès ne
-- les ouvre, la RLS refusait déjà), et un journal ne doit pas dépendre d'une seule barrière.
--
-- Ordre de livraison : indifférent. Sans la fonction, l'application continue et le signale dans la console.
-- Aucune ligne existante touchée, aucune table créée. Rejouable. Contrôle final en fin de bloc.

DO $migration$
DECLARE
  v_execute text;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  CREATE OR REPLACE FUNCTION public.noter_consultation_dossier(p_participant_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $fn$
  BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.acces_participant(p_participant_id), false) THEN
      RETURN;
    END IF;
    -- Deux onglets ouverts ensemble : le second attend le premier, puis voit sa ligne.
    PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text || p_participant_id::text, 0));
    IF EXISTS (
      SELECT 1 FROM public.audit_logs a
       WHERE a.participant_id = p_participant_id
         AND a.event_type = 'praticien_dossier_consulte'
         AND a.created_at > now() - interval '30 minutes'
         AND a.metadata ->> 'praticienId' = auth.uid()::text
    ) THEN
      RETURN;
    END IF;
    INSERT INTO public.audit_logs (event_type, participant_id, ip, success, metadata)
    VALUES (
      'praticien_dossier_consulte', p_participant_id,
      -- Première adresse de l'en-tête, bornée : une indication, pas une preuve.
      COALESCE(NULLIF(left(btrim(split_part(COALESCE(NULLIF(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), 64), ''), 'inconnue'),
      true, jsonb_build_object('praticienId', auth.uid())
    );
  END;
  $fn$;

  REVOKE ALL ON FUNCTION public.noter_consultation_dossier(uuid) FROM PUBLIC, anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION public.noter_consultation_dossier(uuid) TO authenticated;

  REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM authenticated;

  -- ---------- contrôle final ----------
  SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ' ORDER BY 1)
    INTO v_execute
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'public.noter_consultation_dossier(uuid)'::regprocedure AND a.grantee <> p.proowner;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'noter_consultation_dossier exécutable par [%], attendu [authenticated]', COALESCE(v_execute, 'personne');
  END IF;
  IF NOT (SELECT prosecdef AND proconfig::text LIKE '%search_path%' FROM pg_proc
           WHERE oid = 'public.noter_consultation_dossier(uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'noter_consultation_dossier : SECURITY DEFINER ou search_path manquant';
  END IF;
  IF has_table_privilege('authenticated', 'public.audit_logs', 'INSERT')
     OR has_table_privilege('authenticated', 'public.audit_logs', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.audit_logs', 'DELETE') THEN
    RAISE EXCEPTION 'audit_logs : un praticien peut écrire directement dans le journal';
  END IF;
END
$migration$;
