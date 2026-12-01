-- Statut des contrats déduit des dates (audit du 2026-12-01, lot A, point 4).
--
-- Avant : le statut était une étiquette posée à la main. « À venir » ne passait jamais « actif » à sa date
-- de début (ses séances restaient hors facture : contrat_a_venir), « actif » ne passait jamais « terminé »
-- à sa date de fin (audit du 30/11 : 5 contrats actifs échus). Les dates disaient une chose, le statut une
-- autre.
--
-- Règle (une seule, statut_contrat_attendu), dans l'ordre, le jour civil de Paris :
--   1. « terminé » reste terminé : une fin anticipée est un fait, rien ne la défait automatiquement ;
--   2. date de fin passée (contrat à durée déterminée) → « terminé », suspendu compris ;
--   3. « suspendu » reste suspendu : c'est le seul choix laissé au praticien ;
--   4. date de début future → « à venir » ;
--   5. sinon → « actif ».
-- Un contrat à durée indéterminée n'est jamais terminé par sa date : sa date de fin glisse d'un an à chaque
-- renouvellement automatique (api/_lib/renouvellementContrats.ts).
--
-- Exception à la règle 1, à l'écriture seulement : repousser la date de fin d'un contrat terminé (à
-- aujourd'hui ou plus tard), ou le passer en durée indéterminée, c'est le prolonger : il est rouvert puis
-- reclassé par les règles 2 à 5. Sans elle, un contrat échu par sa date restait « terminé » après qu'on a
-- prolongé sa fin (vu par la CI de la PR #248). « Terminer » n'est pas concerné : il fait passer le
-- statut d'actif à terminé et avance la fin, il ne la repousse pas.
--
-- Appliquée :
--   * à chaque écriture (trigger BEFORE contrats_statut_dates, sur INSERT et sur UPDATE des dates ou du
--     statut) : un statut écrit à la main est corrigé s'il contredit les dates ;
--   * chaque jour (actualiser_statuts_contrats, appelée par la tâche quotidienne api/cron/rappels.ts) :
--     pour les dates qui passent sans que personne ne touche au contrat ;
--   * une fois ici, sur les contrats existants (comptes affichés, contrôlés).
--
-- Effets voulus : un contrat « à venir » commencé devient facturable ; un contrat échu sort des contrats
-- en cours (la fiche le montre terminé ; l'accueil propose de le renouveler, front).
--
-- Aucune table créée : pas de privilège de table à poser (règle du 2026-08-29). Fonctions des triggers et
-- d'actualisation retirées à PUBLIC, anon et authenticated ; l'actualisation est accordée au seul
-- service_role. Idempotent.

-- ---------- règle ----------
CREATE OR REPLACE FUNCTION public.statut_contrat_attendu(
  p_statut text, p_debut date, p_fin date, p_indeterminee boolean, p_jour date
) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_statut = 'termine' THEN 'termine'
    WHEN NOT coalesce(p_indeterminee, false) AND p_fin IS NOT NULL AND p_fin < p_jour THEN 'termine'
    WHEN p_statut = 'suspendu' THEN 'suspendu'
    WHEN p_debut > p_jour THEN 'a_venir'
    ELSE 'actif'
  END;
$$;
REVOKE ALL ON FUNCTION public.statut_contrat_attendu(text, date, date, boolean, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.statut_contrat_attendu(text, date, date, boolean, date) TO authenticated, service_role;

-- ---------- à chaque écriture ----------
CREATE OR REPLACE FUNCTION public.contrats_statut_dates()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_jour date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  -- Prolongation d'un contrat terminé (voir l'exception en tête de fichier).
  IF TG_OP = 'UPDATE' AND OLD.statut = 'termine' AND NEW.statut = 'termine'
     AND (NEW.date_fin IS DISTINCT FROM OLD.date_fin
          OR NEW.duree_indeterminee IS DISTINCT FROM OLD.duree_indeterminee)
     AND (coalesce(NEW.duree_indeterminee, false) OR NEW.date_fin >= v_jour) THEN
    NEW.statut := 'actif';
  END IF;
  NEW.statut := public.statut_contrat_attendu(
    NEW.statut, NEW.date_debut, NEW.date_fin, NEW.duree_indeterminee, v_jour);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.contrats_statut_dates() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS contrats_statut_dates ON public.contrats;
CREATE TRIGGER contrats_statut_dates
  BEFORE INSERT OR UPDATE OF statut, date_debut, date_fin, duree_indeterminee ON public.contrats
  FOR EACH ROW EXECUTE FUNCTION public.contrats_statut_dates();

-- ---------- chaque jour ----------
-- Filtre explicite et recalculé dans la même instruction (jamais une liste lue avant) ; renvoie le nombre
-- de contrats dont le statut a changé.
CREATE OR REPLACE FUNCTION public.actualiser_statuts_contrats()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_jour date := (now() AT TIME ZONE 'Europe/Paris')::date;
  v_n integer;
BEGIN
  UPDATE public.contrats c
     SET statut = public.statut_contrat_attendu(c.statut, c.date_debut, c.date_fin, c.duree_indeterminee, v_jour)
   WHERE c.statut IS DISTINCT FROM public.statut_contrat_attendu(c.statut, c.date_debut, c.date_fin, c.duree_indeterminee, v_jour);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.actualiser_statuts_contrats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.actualiser_statuts_contrats() TO service_role;

-- ---------- reprise des contrats existants ----------
DO $reprise$
DECLARE
  v_jour date := (now() AT TIME ZONE 'Europe/Paris')::date;
  v_avant text;
  v_apres text;
  v_changes integer;
  v_total_avant integer;
  v_total_apres integer;
BEGIN
  SELECT count(*), string_agg(statut || ':' || n, ', ' ORDER BY statut) INTO v_total_avant, v_avant
    FROM (SELECT statut, count(*) AS n FROM public.contrats GROUP BY statut) t;
  v_changes := public.actualiser_statuts_contrats();
  SELECT count(*), string_agg(statut || ':' || n, ', ' ORDER BY statut) INTO v_total_apres, v_apres
    FROM (SELECT statut, count(*) AS n FROM public.contrats GROUP BY statut) t;
  IF EXISTS (
    SELECT 1 FROM public.contrats c
     WHERE c.statut IS DISTINCT FROM public.statut_contrat_attendu(c.statut, c.date_debut, c.date_fin, c.duree_indeterminee, v_jour)
  ) THEN
    RAISE EXCEPTION 'Statut des contrats : un contrat contredit encore ses dates après la reprise';
  END IF;
  RAISE NOTICE 'Statut des contrats : % changé(s) ; avant [%], après [%]', v_changes, coalesce(v_avant, 'aucun'), coalesce(v_apres, 'aucun');
END
$reprise$;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  -- La règle, sur ses cas limites (jour de référence : 2026-12-01).
  IF public.statut_contrat_attendu('a_venir', '2026-11-01', '2027-01-31', false, '2026-12-01') <> 'actif'
     OR public.statut_contrat_attendu('actif', '2026-01-01', '2026-11-30', false, '2026-12-01') <> 'termine'
     OR public.statut_contrat_attendu('actif', '2026-01-01', '2026-12-01', false, '2026-12-01') <> 'actif'
     OR public.statut_contrat_attendu('suspendu', '2026-01-01', '2026-11-30', false, '2026-12-01') <> 'termine'
     OR public.statut_contrat_attendu('suspendu', '2026-01-01', '2027-06-30', false, '2026-12-01') <> 'suspendu'
     OR public.statut_contrat_attendu('termine', '2026-01-01', '2027-06-30', false, '2026-12-01') <> 'termine'
     OR public.statut_contrat_attendu('actif', '2026-01-01', '2026-06-30', true, '2026-12-01') <> 'actif'
     OR public.statut_contrat_attendu('actif', '2027-01-01', '2027-06-30', false, '2026-12-01') <> 'a_venir' THEN
    RAISE EXCEPTION 'Statut des contrats : la règle statut_contrat_attendu ne donne pas les résultats attendus';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'contrats_statut_dates'
                   AND tgrelid = 'public.contrats'::regclass AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'Statut des contrats : trigger contrats_statut_dates absent ou désactivé';
  END IF;
  IF has_function_privilege('anon', 'public.contrats_statut_dates()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.contrats_statut_dates()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.actualiser_statuts_contrats()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.actualiser_statuts_contrats()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.actualiser_statuts_contrats()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Statut des contrats : privilèges des fonctions incorrects';
  END IF;
END
$controle$;
