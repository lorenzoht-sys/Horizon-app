-- Un programme a toujours un type (2026-12-27).
--
-- Pourquoi : « type vide » voulait dire « ancien format » (exercices dans la ligne elle-même). L'application
-- cache ces programmes au praticien et au bénéficiaire. En production, 10 programmes complets du compte de
-- démonstration étaient invisibles pour cette raison : leur jeu de données oubliait le type.
--
-- Les lignes sans type en reçoivent un, puis la base l'exige. Valeur par défaut : une restauration de
-- sauvegarde JSON (SectionDonnees.tsx) n'envoie pas le type, et ne doit ni échouer ni écraser l'existant.
-- S'il reste de vrais exercices à l'ancien format, ce fichier s'arrête : ils doivent d'abord être convertis,
-- sinon ils disparaîtraient de l'écran. Rien n'est supprimé. Idempotente.

DO $avant$
DECLARE v_reste integer;
BEGIN
  SELECT count(*) INTO v_reste FROM public.programmes p
   WHERE p.type IS NULL
     AND jsonb_array_length(coalesce(p.exercices, '[]'::jsonb)) > 0
     AND NOT EXISTS (SELECT 1 FROM public.programme_seances s WHERE s.programme_id = p.id);
  IF v_reste > 0 THEN
    RAISE EXCEPTION 'Programmes : % programme(s) à l''ancien format à convertir d''abord', v_reste;
  END IF;
END
$avant$;

UPDATE public.programmes SET type = 'domicile', nom = coalesce(nullif(btrim(nom), ''), titre) WHERE type IS NULL;
UPDATE public.programmes_modeles SET type = 'domicile' WHERE type IS NULL;

ALTER TABLE public.programmes ALTER COLUMN type SET DEFAULT 'domicile';
ALTER TABLE public.programmes ALTER COLUMN type SET NOT NULL;
ALTER TABLE public.programmes DROP CONSTRAINT IF EXISTS programmes_type_check;
ALTER TABLE public.programmes ADD CONSTRAINT programmes_type_check
  CHECK (type = ANY (ARRAY['seance'::text, 'domicile'::text, 'quotidien'::text, 'recuperation'::text]));
ALTER TABLE public.programmes_modeles ALTER COLUMN type SET DEFAULT 'domicile';
ALTER TABLE public.programmes_modeles ALTER COLUMN type SET NOT NULL;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_attribute
       WHERE attrelid IN ('public.programmes'::regclass, 'public.programmes_modeles'::regclass)
         AND attname = 'type' AND attnotnull AND atthasdef) <> 2 THEN
    RAISE EXCEPTION 'Programmes : le type n''est pas obligatoire partout';
  END IF;
END
$controle$;
