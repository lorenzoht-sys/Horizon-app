-- Le chemin du PDF d'une facture (factures.pdf_path) n'est plus écrit que par le serveur (audit de
-- sécurité du 2026-12-09, point F303, vérifié dans le code le 2026-12-17).
--
-- Pourquoi : authenticated a UPDATE sur public.factures (20261006100100) et le trigger
-- factures_inalterables laisse pdf_path modifiable même sur une facture validée (le PDF est produit
-- après la validation). Un praticien pouvait donc écrire, sur SA facture, le chemin du PDF d'un AUTRE
-- praticien. Ce chemin est ensuite signé avec la clé service_role, qui ignore les règles du bucket :
--   - api/_lib/facturesPatient.ts (espace patient, depuis documents_du_beneficiaire) ;
--   - supabase/functions/facture-lien (lien de facture envoyé par e-mail) ;
--   - clevercloud/serveur/stockageS3.mjs reprend la même surface (cible HDS).
-- Le chemin vaut `<praticien_id>/<numero>.pdf` (supabase/functions/facturation-pdf) : un numéro se
-- devine, l'identifiant d'un autre praticien est la seule barrière. Le PDF contient des données de
-- santé et d'identité.
--
-- Qui écrit pdf_path aujourd'hui : uniquement l'Edge Function facturation-pdf, avec la clé
-- service_role. Aucun écran (src/ ne fait que le lire), aucune fonction SQL ne l'écrit. Le front
-- n'est donc pas touché.
--
-- Changement : un trigger refuse toute écriture de pdf_path (INSERT non vide, ou UPDATE qui le
-- change) sauf pour les rôles serveur, par liste FERMÉE, la même que valider_facture
-- (20261006100200) : service_role, postgres, supabase_admin, et 'none' (SQL Editor, session directe).
-- Tout autre rôle, authenticated, anon ou un rôle client nommé autrement sur la cible HDS, est
-- refusé. Le rôle est lu dans le réglage `role` : current_user vaudrait le propriétaire dans une
-- fonction SECURITY DEFINER. Erreur 42501 (droit insuffisant), comme un refus de RLS.
--
-- Garde-fou, avant tout changement : aucune facture ne porte déjà un chemin autre que celui que
-- pose facturation-pdf (`<praticien_id>/<numero>.pdf`). Sinon la migration s'arrête sans rien
-- changer et donne le nombre de lignes (aucune donnée) : une ligne déjà détournée serait à examiner
-- avant de poser le verrou, qui ne la corrigerait pas.
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable. Aucune table créée,
-- aucun privilège de table modifié ; la fonction du trigger n'est exécutable par aucun rôle.
-- Contrôle final : trigger présent, actif, BEFORE INSERT OR UPDATE par ligne, relié à la bonne
-- fonction ; bénéficiaires d'EXECUTE : personne (ensemble exact, pas une liste de cas).

DO $migration$
DECLARE
  v_nb integer;
  v_execute text;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  IF to_regclass('public.factures') IS NULL THEN
    RAISE EXCEPTION 'Table public.factures absente';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute
                 WHERE attrelid = 'public.factures'::regclass AND attname = 'pdf_path' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Colonne public.factures.pdf_path absente';
  END IF;

  SELECT count(*) INTO v_nb FROM public.factures
  WHERE pdf_path IS NOT NULL
    AND pdf_path IS DISTINCT FROM praticien_id::text || '/' || numero || '.pdf';
  IF v_nb > 0 THEN
    RAISE EXCEPTION '% facture(s) avec un chemin de PDF inattendu : à examiner avant ce verrou', v_nb;
  END IF;

  CREATE OR REPLACE FUNCTION public.factures_pdf_path_serveur()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $fonction$
  DECLARE
    v_role text := coalesce(current_setting('role', true), 'none');
    v_avant text;
  BEGIN
    IF v_role IN ('none', 'service_role', 'postgres', 'supabase_admin') THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      v_avant := OLD.pdf_path;
    END IF;
    IF NEW.pdf_path IS DISTINCT FROM v_avant THEN
      RAISE EXCEPTION 'Le fichier PDF d''une facture n''est attribué que par le serveur'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END;
  $fonction$;

  REVOKE ALL ON FUNCTION public.factures_pdf_path_serveur() FROM PUBLIC, anon, authenticated, service_role;

  DROP TRIGGER IF EXISTS factures_pdf_path_serveur ON public.factures;
  CREATE TRIGGER factures_pdf_path_serveur BEFORE INSERT OR UPDATE OF pdf_path ON public.factures
    FOR EACH ROW EXECUTE FUNCTION public.factures_pdf_path_serveur();

  -- ---------- contrôle final ----------
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    WHERE t.tgrelid = 'public.factures'::regclass
      AND t.tgname = 'factures_pdf_path_serveur'
      AND NOT t.tgisinternal
      AND t.tgenabled = 'O'
      AND t.tgfoid = 'public.factures_pdf_path_serveur()'::regprocedure
      -- BEFORE (2) + ROW (1) + INSERT (4) + UPDATE (16) = 23
      AND t.tgtype = 23
  ) THEN
    RAISE EXCEPTION 'Trigger factures_pdf_path_serveur absent, inactif ou mal déclaré';
  END IF;

  -- Bénéficiaires d'EXECUTE comparés à un ensemble exact (règle du 2026-08-29, docs/REGLES.md) : une
  -- fonction de trigger n'a besoin du droit d'exécution pour personne, le trigger l'appelle de toute façon.
  SELECT string_agg(g, ', ' ORDER BY g) INTO v_execute FROM (
    SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS g
      FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.factures_pdf_path_serveur()'::regprocedure
       AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
  ) t;
  IF v_execute IS NOT NULL THEN
    RAISE EXCEPTION 'factures_pdf_path_serveur : EXECUTE accordé à [%], attendu [personne]', v_execute;
  END IF;
END
$migration$;
