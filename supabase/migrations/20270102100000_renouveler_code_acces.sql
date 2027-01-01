-- Renouveler le code d'accès d'un bénéficiaire (2027-01-02, audit du 2027-01-01).
--
-- Pourquoi : depuis 20261220120000, le code est tiré par la base et ne change plus jamais. Un code perdu, ou vu par
-- quelqu'un d'autre, ouvrait donc le dossier pour toujours, et une session déjà ouverte durait 30 jours sans recours.
--
-- Changement :
--   - participants.code_acces_change_le : date du dernier changement, posée par la base seule. Les routes patient
--     refusent un jeton émis avant elle. NULL (toutes les lignes actuelles) : rien ne change, personne n'est déconnecté ;
--   - renouveler_code_acces(bénéficiaire) : réservée au praticien du dossier. Tire un nouveau code, oublie les appareils
--     abonnés aux rappels (celui de l'intrus aussi) et l'inscrit au journal des accès ;
--   - le trigger du code laisse passer cette fonction, et elle seule : écrit directement, le code reste inchangé.
--
-- Ordre de livraison : cette migration AVANT la fusion, sinon le bouton échoue (le reste de l'application fonctionne).
-- Rejouable. Aucune ligne existante modifiée. Contrôle final en fin de bloc.

DO $migration$
DECLARE
  v_execute text;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  ALTER TABLE public.participants ADD COLUMN IF NOT EXISTS code_acces_change_le timestamptz;

  CREATE OR REPLACE FUNCTION public.participants_code_acces_serveur()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $fonction$
  DECLARE
    v_role text := coalesce(current_setting('role', true), 'none');
    v_serveur boolean := v_role IN ('none', 'service_role', 'postgres', 'supabase_admin');
    -- 31 caractères : 0, O, 1, I et L exclus pour qu'un code se dicte au téléphone
    -- (src/utils/codeAcces.ts). 248 = plus grand multiple de 31 tenant dans un octet.
    c_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    v_octets bytea;
    v_octet integer;
    v_code text := '';
    -- renouveler_code_acces s'exécute avec les droits du propriétaire de la table ; une requête du praticien, jamais.
    v_renouvellement boolean := TG_OP = 'UPDATE'
      AND current_user = (SELECT c.relowner::regrole::text FROM pg_class c WHERE c.oid = TG_RELID);
  BEGIN
    IF TG_OP = 'UPDATE' AND NOT v_serveur AND NOT v_renouvellement THEN
      NEW.code_acces := OLD.code_acces;
      NEW.code_acces_change_le := OLD.code_acces_change_le;
      RETURN NEW;
    END IF;

    IF NOT v_serveur OR NEW.code_acces IS NOT DISTINCT FROM 'A_TIRER' THEN
      WHILE length(v_code) < 8 LOOP
        v_octets := extensions.gen_random_bytes(16);
        FOR i IN 0 .. 15 LOOP
          v_octet := get_byte(v_octets, i);
          IF v_octet < 248 AND length(v_code) < 8 THEN
            v_code := v_code || substr(c_alphabet, (v_octet % 31) + 1, 1);
          END IF;
        END LOOP;
      END LOOP;
      NEW.code_acces := v_code;
    END IF;

    IF TG_OP = 'INSERT' THEN
      NEW.code_acces_change_le := NULL;
    ELSIF NEW.code_acces IS DISTINCT FROM OLD.code_acces AND OLD.code_acces IS NOT NULL THEN
      NEW.code_acces_change_le := now();
    ELSE
      NEW.code_acces_change_le := OLD.code_acces_change_le;
    END IF;
    RETURN NEW;
  END;
  $fonction$;

  REVOKE ALL ON FUNCTION public.participants_code_acces_serveur() FROM PUBLIC, anon, authenticated, service_role;

  -- La date aussi est gardée par le trigger : sinon le praticien pourrait l'effacer et rouvrir les anciennes sessions.
  DROP TRIGGER IF EXISTS participants_code_acces_serveur ON public.participants;
  CREATE TRIGGER participants_code_acces_serveur BEFORE INSERT OR UPDATE OF code_acces, code_acces_change_le ON public.participants
    FOR EACH ROW EXECUTE FUNCTION public.participants_code_acces_serveur();

  CREATE OR REPLACE FUNCTION public.renouveler_code_acces(p_participant_id uuid)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $fn$
  DECLARE
    v_code text;
  BEGIN
    -- Même réponse pour un dossier inconnu et pour celui d'un autre.
    IF auth.uid() IS NULL OR NOT COALESCE(public.acces_participant(p_participant_id), false) THEN
      RAISE EXCEPTION 'Bénéficiaire introuvable' USING ERRCODE = 'P0002';
    END IF;
    FOR essai IN 1 .. 5 LOOP
      BEGIN
        UPDATE public.participants SET code_acces = 'A_TIRER' WHERE id = p_participant_id RETURNING code_acces INTO v_code;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        v_code := NULL; -- code déjà pris ailleurs (une chance sur des milliards) : on retire
      END;
    END LOOP;
    IF v_code IS NULL THEN RAISE EXCEPTION 'Aucun code libre'; END IF;

    DELETE FROM public.push_subscriptions WHERE participant_id = p_participant_id;
    INSERT INTO public.audit_logs (event_type, participant_id, ip, success, metadata)
    VALUES ('praticien_code_acces_renouvele', p_participant_id, 'inconnue', true, jsonb_build_object('praticienId', auth.uid()));
    RETURN v_code;
  END;
  $fn$;

  REVOKE ALL ON FUNCTION public.renouveler_code_acces(uuid) FROM PUBLIC, anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION public.renouveler_code_acces(uuid) TO authenticated;

  -- ---------- contrôle final ----------
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
     WHERE t.tgrelid = 'public.participants'::regclass AND t.tgname = 'participants_code_acces_serveur'
       AND t.tgenabled = 'O' AND t.tgtype = 23
       AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
             WHERE a.attrelid = t.tgrelid AND a.attnum = ANY (t.tgattr::int2[])) = ARRAY['code_acces', 'code_acces_change_le']
  ) THEN
    RAISE EXCEPTION 'Trigger participants_code_acces_serveur absent, inactif ou mal déclaré';
  END IF;
  SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, ', ' ORDER BY 1)
    INTO v_execute
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'public.renouveler_code_acces(uuid)'::regprocedure AND a.grantee <> p.proowner;
  IF v_execute IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'renouveler_code_acces exécutable par [%], attendu [authenticated]', COALESCE(v_execute, 'personne');
  END IF;
  -- Sans cette égalité, le trigger ne reconnaîtrait pas la fonction et garderait l'ancien code.
  IF (SELECT proowner FROM pg_proc WHERE oid = 'public.renouveler_code_acces(uuid)'::regprocedure)
     <> (SELECT relowner FROM pg_class WHERE oid = 'public.participants'::regclass) THEN
    RAISE EXCEPTION 'renouveler_code_acces et participants n''ont pas le même propriétaire';
  END IF;
END
$migration$;
