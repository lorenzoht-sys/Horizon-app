-- Suivi des bilans par bénéficiaire (2026-11-30, demande de Pierre).
--
-- « Je ne fais pas forcément des bilans de suivi à chaque personne. » Chaque bénéficiaire peut
-- désormais avoir des bilans réguliers (fréquence en mois, comme avant), un bilan ponctuel (une date),
-- ou aucun bilan prévu pour le moment. Le rappel du tableau de bord suit ce réglage
-- (src/lib/tableauDeBord.ts, echeanceBilan) ; « aucun » se réactive d'un clic.
--
-- Deux colonnes sur bilans_auto, la table qui porte déjà la fréquence (une ligne par bénéficiaire,
-- créée au premier réglage ; pas de ligne = bilans réguliers tous les 3 mois) :
--   * suivi          'regulier' (défaut, comportement actuel) | 'ponctuel' | 'aucun'
--   * date_ponctuel  date du bilan ponctuel, obligatoire en mode ponctuel
-- La pose automatique dans l'agenda (`actif`) n'a de sens que pour des bilans réguliers : la base le
-- refuse pour les deux autres modes, l'écran demande de la couper d'abord.
--
-- Aucune donnée de santé. Privilèges : aucune table créée, les colonnes suivent les droits et la RLS
-- de bilans_auto (praticien_id = auth.uid()). Idempotente. Les lignes existantes prennent 'regulier' :
-- rien ne change pour elles. Le code lit la table avec select('*') : il fonctionne avant comme après
-- l'application ; seul l'enregistrement d'un mode demande que la migration soit passée.

ALTER TABLE public.bilans_auto ADD COLUMN IF NOT EXISTS suivi text NOT NULL DEFAULT 'regulier';
ALTER TABLE public.bilans_auto ADD COLUMN IF NOT EXISTS date_ponctuel date;

ALTER TABLE public.bilans_auto DROP CONSTRAINT IF EXISTS bilans_auto_suivi_valide;
ALTER TABLE public.bilans_auto ADD CONSTRAINT bilans_auto_suivi_valide
  CHECK (suivi IN ('regulier', 'ponctuel', 'aucun'));

ALTER TABLE public.bilans_auto DROP CONSTRAINT IF EXISTS bilans_auto_ponctuel_requiert_date;
ALTER TABLE public.bilans_auto ADD CONSTRAINT bilans_auto_ponctuel_requiert_date
  CHECK (suivi <> 'ponctuel' OR date_ponctuel IS NOT NULL);

ALTER TABLE public.bilans_auto DROP CONSTRAINT IF EXISTS bilans_auto_pose_si_regulier;
ALTER TABLE public.bilans_auto ADD CONSTRAINT bilans_auto_pose_si_regulier
  CHECK (suivi = 'regulier' OR NOT actif);

COMMENT ON COLUMN public.bilans_auto.suivi IS
  'Suivi des bilans : regulier (frequence_mois), ponctuel (date_ponctuel) ou aucun (2026-11-30).';
COMMENT ON COLUMN public.bilans_auto.date_ponctuel IS
  'Date du bilan ponctuel quand suivi = ponctuel (2026-11-30).';

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'bilans_auto' AND column_name = 'suivi'
                   AND is_nullable = 'NO' AND column_default LIKE '''regulier''%') THEN
    RAISE EXCEPTION 'Suivi des bilans : bilans_auto.suivi absente ou mal définie';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'bilans_auto' AND column_name = 'date_ponctuel'
                   AND data_type = 'date') THEN
    RAISE EXCEPTION 'Suivi des bilans : bilans_auto.date_ponctuel absente';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.bilans_auto'::regclass
        AND conname IN ('bilans_auto_suivi_valide', 'bilans_auto_ponctuel_requiert_date', 'bilans_auto_pose_si_regulier')) <> 3 THEN
    RAISE EXCEPTION 'Suivi des bilans : contraintes manquantes';
  END IF;
END
$controle$;
