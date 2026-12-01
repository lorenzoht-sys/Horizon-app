-- Lien durable entre une fiche de bilan et sa séance de l'agenda (audit du 2026-12-01, lot A, point 2).
--
-- Avant : « Ouvrir le bilan » depuis une séance de type bilan ouvrait /bilan/new?seance=<id> ; à
-- l'enregistrement, le FRONT passait la séance en « réalisée » (src/lib/liaisonSeanceBilan.ts), mais le
-- bilan ne gardait pas la trace de sa séance. Conséquences : rouvrir « Ouvrir le bilan » sur une séance
-- déjà faite proposait un formulaire vierge (doublon possible) ; un bilan fait dans l'agenda mais pas
-- encore saisi restait invisible du rappel ; la mise à « réalisée » dépendait de l'écran (deux copies,
-- ordinateur et téléphone).
--
-- 1. bilans.seance_id (uuid, NULL, FK seances ON DELETE SET NULL) : la séance d'où vient le bilan. Une
--    séance porte au plus UN bilan (index unique partiel). Supprimer la séance garde le bilan.
-- 2. Trigger BEFORE INSERT OR UPDATE OF seance_id, participant_id : la séance doit exister, appartenir au
--    MÊME bénéficiaire et ne pas être annulée. Indispensable : une clé étrangère se vérifie sans RLS, elle
--    accepterait l'id d'une séance d'un autre praticien. L'accès au bénéficiaire est déjà exigé par la RLS
--    de bilans (WITH CHECK acces_participant, 20261103100000), donc « même bénéficiaire » suffit, y compris
--    pour un collègue d'une même organisation. Nommé bilans_verifier_seance pour passer APRÈS
--    bilans_set_praticien (ordre alphabétique des triggers BEFORE).
-- 3. Trigger AFTER : la séance liée passe « réalisée » si elle était « planifiée » (rien d'autre n'est
--    touché : une séance déjà réalisée ou reportée reste telle quelle). La règle vit en base, une fois,
--    pour les deux écrans ; le recalcul du brouillon de facture suit par son propre trigger.
-- 4. Reprise prudente : un bilan existant est relié à une séance seulement si, pour ce bénéficiaire et ce
--    jour, il y a exactement UN bilan saisi et UNE séance de type bilan DÉJÀ réalisée, sans lien. Aucun
--    statut de séance ne change (le trigger AFTER n'a rien à faire sur une séance déjà réalisée).
--
-- Aucune table créée : pas de privilège de table à poser (règle du 2026-08-29). La colonne suit les droits
-- et la RLS de bilans ; les routes patient et structure listent leurs colonnes, elle n'y sort pas.
-- Idempotent.

-- ---------- 1. colonne et unicité ----------
ALTER TABLE public.bilans ADD COLUMN IF NOT EXISTS seance_id uuid;

ALTER TABLE public.bilans DROP CONSTRAINT IF EXISTS bilans_seance_id_fkey;
ALTER TABLE public.bilans ADD CONSTRAINT bilans_seance_id_fkey
  FOREIGN KEY (seance_id) REFERENCES public.seances(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bilans_seance_id_unique ON public.bilans (seance_id) WHERE seance_id IS NOT NULL;

-- ---------- 2. cohérence de la séance ----------
CREATE OR REPLACE FUNCTION public.bilans_verifier_seance()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.seance_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.seances s
     WHERE s.id = NEW.seance_id AND s.participant_id = NEW.participant_id AND s.statut <> 'annulee'
  ) THEN
    -- Message volontairement neutre : il ne dit pas si la séance existe chez un autre praticien.
    RAISE EXCEPTION 'Séance du bilan introuvable pour ce bénéficiaire' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.bilans_verifier_seance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bilans_verifier_seance ON public.bilans;
CREATE TRIGGER bilans_verifier_seance
  BEFORE INSERT OR UPDATE OF seance_id, participant_id ON public.bilans
  FOR EACH ROW EXECUTE FUNCTION public.bilans_verifier_seance();

-- ---------- 3. la séance d'un bilan saisi est réalisée ----------
CREATE OR REPLACE FUNCTION public.bilans_realiser_seance()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.seances
     SET statut = 'realisee'
   WHERE id = NEW.seance_id AND participant_id = NEW.participant_id AND statut = 'planifiee';
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.bilans_realiser_seance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bilans_realiser_seance ON public.bilans;
CREATE TRIGGER bilans_realiser_seance
  AFTER INSERT OR UPDATE OF seance_id ON public.bilans
  FOR EACH ROW WHEN (NEW.seance_id IS NOT NULL)
  EXECUTE FUNCTION public.bilans_realiser_seance();

-- ---------- 4. reprise prudente ----------
DO $reprise$
DECLARE
  v_avant integer;
  v_relies integer;
  v_apres integer;
  v_statuts_avant text;
  v_statuts_apres text;
BEGIN
  SELECT count(*) INTO v_avant FROM public.bilans WHERE seance_id IS NOT NULL;
  SELECT string_agg(statut || ':' || n, ',' ORDER BY statut) INTO v_statuts_avant
    FROM (SELECT statut, count(*) AS n FROM public.seances GROUP BY statut) t;

  WITH jours AS (
    -- (bénéficiaire, jour) avec exactement un bilan saisi sans lien ET une séance bilan réalisée sans bilan.
    SELECT b.participant_id, b.date::date AS jour
      FROM public.bilans b
     WHERE b.seance_id IS NULL
     GROUP BY b.participant_id, b.date::date
    HAVING count(*) = 1
  ),
  seances_jour AS (
    SELECT s.participant_id, s.date AS jour, min(s.id::text)::uuid AS seance_id
      FROM public.seances s
     WHERE s.type IN ('bilan', 'bilan_initial') AND s.statut = 'realisee'
       AND NOT EXISTS (SELECT 1 FROM public.bilans b2 WHERE b2.seance_id = s.id)
     GROUP BY s.participant_id, s.date
    HAVING count(*) = 1
  )
  UPDATE public.bilans b
     SET seance_id = sj.seance_id
    FROM jours j
    JOIN seances_jour sj ON sj.participant_id = j.participant_id AND sj.jour = j.jour
   WHERE b.participant_id = j.participant_id AND b.date::date = j.jour AND b.seance_id IS NULL;
  GET DIAGNOSTICS v_relies = ROW_COUNT;

  SELECT count(*) INTO v_apres FROM public.bilans WHERE seance_id IS NOT NULL;
  SELECT string_agg(statut || ':' || n, ',' ORDER BY statut) INTO v_statuts_apres
    FROM (SELECT statut, count(*) AS n FROM public.seances GROUP BY statut) t;

  IF v_apres <> v_avant + v_relies THEN
    RAISE EXCEPTION 'Reprise bilan-séance : compte incohérent (avant %, reliés %, après %)', v_avant, v_relies, v_apres;
  END IF;
  IF v_statuts_avant IS DISTINCT FROM v_statuts_apres THEN
    RAISE EXCEPTION 'Reprise bilan-séance : un statut de séance a changé (% → %)', v_statuts_avant, v_statuts_apres;
  END IF;
  RAISE NOTICE 'Bilans reliés à leur séance : % déjà, % reliés par la reprise', v_avant, v_relies;
END
$reprise$;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'bilans' AND column_name = 'seance_id'
                   AND data_type = 'uuid' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'Bilan-séance : colonne bilans.seance_id absente ou mal définie';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bilans_seance_id_fkey' AND confdeltype = 'n' AND convalidated) THEN
    RAISE EXCEPTION 'Bilan-séance : clé étrangère absente ou sans ON DELETE SET NULL';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'bilans_seance_id_unique') THEN
    RAISE EXCEPTION 'Bilan-séance : index unique absent';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.bilans'::regclass AND tgenabled = 'O'
        AND tgname IN ('bilans_verifier_seance', 'bilans_realiser_seance', 'bilans_set_praticien')) <> 3 THEN
    RAISE EXCEPTION 'Bilan-séance : un trigger manque ou est désactivé';
  END IF;
  -- Ordre des BEFORE : le praticien est posé avant la vérification.
  IF 'bilans_set_praticien' > 'bilans_verifier_seance' THEN
    RAISE EXCEPTION 'Bilan-séance : ordre des triggers BEFORE inattendu';
  END IF;
  IF has_function_privilege('anon', 'public.bilans_verifier_seance()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bilans_verifier_seance()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bilans_realiser_seance()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bilans_realiser_seance()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Bilan-séance : fonction de trigger exécutable par anon ou authenticated';
  END IF;
END
$controle$;
