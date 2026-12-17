-- Le code d'accès patient (participants.code_acces) n'est plus choisi par le navigateur : la base le
-- tire elle-même à la création, et il ne change plus ensuite (audit de sécurité du 2026-12-09, point
-- F201, vérifié dans le code le 2026-12-17).
--
-- Pourquoi : le code était tiré par le front (src/utils/codeAcces.ts) puis écrit tel quel, et
-- l'index unique idx_participants_code_acces (baseline) couvre TOUS les praticiens. Un compte
-- praticien pouvait donc proposer un code de son choix, à la création ou en modification d'une
-- fiche, et lire dans le refus 23505 qu'il existe déjà chez quelqu'un d'autre. C'est un test
-- d'existence hors de la limite de connexion patient (5 essais / 15 min / IP), et un code trouvé
-- ouvre l'espace du bénéficiaire.
--
-- Changement : un trigger, pour tout rôle qui n'est pas serveur (liste FERMÉE, la même que
-- factures_pdf_path_serveur et valider_facture : 'none', service_role, postgres, supabase_admin) :
--   - à l'INSERT, remplace le code reçu par un code tiré ici (même format que le front : 8
--     caractères parmi 23456789ABCDEFGHJKMNPQRSTUVWXYZ, tirage par rejet sur gen_random_bytes,
--     donc uniforme) ;
--   - à l'UPDATE, garde l'ancien code sans erreur. Sans erreur parce que la restauration d'une
--     sauvegarde (src/lib/acces/sauvegarde.ts) fait un upsert de toute la fiche : l'erreur la
--     bloquerait, alors qu'il suffit de ne jamais écrire la valeur proposée.
-- Le praticien ne peut donc plus écrire aucun code de son choix : l'index unique ne lui répond plus
-- sur une valeur qu'il a choisie. Une collision sur un code tiré ici (probabilité de l'ordre de
-- n / 31^8) reste un 23505, que le front rattrape déjà en recommençant.
--
-- Les rôles serveur (scripts de staging, fixtures e2e et harnais RLS sous service_role, SQL Editor)
-- écrivent toujours le code de leur choix.
--
-- Ordre de livraison : le front qui relit le code renvoyé par la base (useParticipants.ts) est
-- mergé AVANT d'appliquer cette migration ; sinon l'écran afficherait, jusqu'au rechargement, le
-- code tiré par le navigateur au lieu du vrai.
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable. Aucune table créée,
-- aucun privilège de table modifié, aucune ligne existante touchée ; la fonction du trigger n'est
-- exécutable par aucun rôle. Contrôle final : trigger présent, actif, BEFORE INSERT OR UPDATE par
-- ligne, relié à la bonne fonction ; bénéficiaires d'EXECUTE : personne (ensemble exact).

DO $migration$
DECLARE
  v_execute text;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  IF to_regclass('public.participants') IS NULL THEN
    RAISE EXCEPTION 'Table public.participants absente';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute
                 WHERE attrelid = 'public.participants'::regclass AND attname = 'code_acces' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Colonne public.participants.code_acces absente';
  END IF;
  IF to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL THEN
    RAISE EXCEPTION 'extensions.gen_random_bytes absente (pgcrypto)';
  END IF;
  -- Le trigger est SECURITY INVOKER : il tire le code avec les droits du praticien. Sans ce droit
  -- (accordé par défaut chez Supabase, et par clevercloud/sql/01_compat_auth.sql), toute création
  -- de bénéficiaire échouerait : on s'arrête avant de poser le trigger.
  IF NOT has_function_privilege('authenticated', 'extensions.gen_random_bytes(integer)', 'EXECUTE')
     OR NOT has_schema_privilege('authenticated', 'extensions', 'USAGE') THEN
    RAISE EXCEPTION 'authenticated ne peut pas appeler extensions.gen_random_bytes : la création de bénéficiaires échouerait';
  END IF;

  CREATE OR REPLACE FUNCTION public.participants_code_acces_serveur()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $fonction$
  DECLARE
    v_role text := coalesce(current_setting('role', true), 'none');
    -- 31 caractères : 0, O, 1, I et L exclus pour qu'un code se dicte au téléphone
    -- (src/utils/codeAcces.ts). 248 = plus grand multiple de 31 tenant dans un octet.
    c_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    v_octets bytea;
    v_octet integer;
    v_code text := '';
  BEGIN
    IF v_role IN ('none', 'service_role', 'postgres', 'supabase_admin') THEN
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      NEW.code_acces := OLD.code_acces;
      RETURN NEW;
    END IF;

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
    RETURN NEW;
  END;
  $fonction$;

  REVOKE ALL ON FUNCTION public.participants_code_acces_serveur() FROM PUBLIC, anon, authenticated, service_role;

  DROP TRIGGER IF EXISTS participants_code_acces_serveur ON public.participants;
  CREATE TRIGGER participants_code_acces_serveur BEFORE INSERT OR UPDATE OF code_acces ON public.participants
    FOR EACH ROW EXECUTE FUNCTION public.participants_code_acces_serveur();

  -- ---------- contrôle final ----------
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    WHERE t.tgrelid = 'public.participants'::regclass
      AND t.tgname = 'participants_code_acces_serveur'
      AND NOT t.tgisinternal
      AND t.tgenabled = 'O'
      AND t.tgfoid = 'public.participants_code_acces_serveur()'::regprocedure
      -- BEFORE (2) + ROW (1) + INSERT (4) + UPDATE (16) = 23
      AND t.tgtype = 23
      -- UPDATE OF code_acces seulement : la colonne est la seule de la liste du trigger.
      AND t.tgattr::text = (SELECT a.attnum::text FROM pg_attribute a
                             WHERE a.attrelid = 'public.participants'::regclass AND a.attname = 'code_acces')
  ) THEN
    RAISE EXCEPTION 'Trigger participants_code_acces_serveur absent, inactif ou mal déclaré';
  END IF;

  -- Bénéficiaires d'EXECUTE comparés à un ensemble exact (règle du 2026-08-29, docs/REGLES.md).
  SELECT string_agg(g, ', ' ORDER BY g) INTO v_execute FROM (
    SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS g
      FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.participants_code_acces_serveur()'::regprocedure
       AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
  ) t;
  IF v_execute IS NOT NULL THEN
    RAISE EXCEPTION 'participants_code_acces_serveur : EXECUTE accordé à [%], attendu [personne]', v_execute;
  END IF;
END
$migration$;
