-- Une heure par jour sur le contrat, et les jours fériés de chaque praticien (2026-12-23).
--
-- 1. contrats.heures_seances : le contrat ne gardait qu'une heure. Mardi 9 h et vendredi 14 h devenaient mardi 9 h et
--    vendredi 9 h dès que l'agenda n'avait pas quatre semaines de recul (reprise après une pause, renouvellement).
--    Même ordre que jours_fixe et durees_seances. NULL = la même heure chaque jour (heure_debut) : tous les contrats
--    existants restent valables sans être modifiés.
-- 2. praticiens.feries_non_travailles : les jours fériés où il ne travaille pas (Pierre : pas à Noël, mais le
--    11 novembre). Vide par défaut : rien ne change pour personne.
-- 3. praticiens.feries_territoire : jours propres à l'Alsace-Moselle et à l'outre-mer. NULL = jours nationaux seuls.
--
-- Identifiants : src/lib/joursFeries.ts. Colonnes ajoutées seulement, aucune donnée modifiée. Idempotente.

ALTER TABLE public.contrats ADD COLUMN IF NOT EXISTS heures_seances text[];
ALTER TABLE public.contrats DROP CONSTRAINT IF EXISTS contrats_heures_seances_forme;
ALTER TABLE public.contrats ADD CONSTRAINT contrats_heures_seances_forme CHECK (
  heures_seances IS NULL
  OR (array_position(heures_seances, NULL) IS NULL
      AND array_to_string(heures_seances, ',') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*$'));

ALTER TABLE public.praticiens ADD COLUMN IF NOT EXISTS feries_non_travailles text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.praticiens ADD COLUMN IF NOT EXISTS feries_territoire text;
ALTER TABLE public.praticiens DROP CONSTRAINT IF EXISTS praticiens_feries_non_travailles_connus;
ALTER TABLE public.praticiens ADD CONSTRAINT praticiens_feries_non_travailles_connus CHECK (
  feries_non_travailles <@ ARRAY['jour_an', 'paques', 'travail', 'victoire', 'ascension', 'pentecote', 'nationale',
    'assomption', 'toussaint', 'armistice', 'noel', 'vendredi_saint', 'saint_etienne', 'abolition']);
ALTER TABLE public.praticiens DROP CONSTRAINT IF EXISTS praticiens_feries_territoire_connu;
ALTER TABLE public.praticiens ADD CONSTRAINT praticiens_feries_territoire_connu CHECK (
  feries_territoire IS NULL OR feries_territoire = ANY (ARRAY['alsace_moselle', 'guadeloupe', 'guyane', 'martinique',
    'mayotte', 'reunion', 'saint_barthelemy', 'saint_martin']));

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
       AND (table_name, column_name) IN (('contrats', 'heures_seances'), ('praticiens', 'feries_non_travailles'), ('praticiens', 'feries_territoire'))) <> 3 THEN
    RAISE EXCEPTION 'Heures et fériés : colonnes manquantes';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conname IN ('contrats_heures_seances_forme',
       'praticiens_feries_non_travailles_connus', 'praticiens_feries_territoire_connu')) <> 3 THEN
    RAISE EXCEPTION 'Heures et fériés : contraintes manquantes';
  END IF;
  IF EXISTS (SELECT 1 FROM public.praticiens WHERE feries_non_travailles IS NULL) THEN
    RAISE EXCEPTION 'Heures et fériés : réglage par défaut absent';
  END IF;
END
$controle$;
