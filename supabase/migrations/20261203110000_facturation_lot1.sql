-- Facturation, lot 1 (2026-12-03) : suivre dans Horizon une activité facturée avec un autre logiciel.
--
-- Contexte (réponses de Pierre du 2026-12-03) : tant qu'Horizon n'est pas relié à l'avance immédiate de
-- l'Urssaf, les vraies factures sont émises par un autre logiciel (Pierre : Sinao). Horizon doit servir au
-- suivi (prestations, montants, chiffre d'affaires, règlements) sans produire une seconde facture officielle,
-- et sans que des factures de suivi soient prises pour des factures à régler. Générique : tout enseignant
-- qui facture ailleurs est dans ce cas.
--
-- 1. contrats.reglement reçoit une quatrième valeur, 'facture_externe' : le contrat est facturé hors
--    d'Horizon. Rien d'autre à changer : generer_brouillon_facture et suivi_facturation_seances testent
--    « reglement <> 'facture' », et le trigger contrats_reglement_brouillons retire le brouillon du mois
--    écoulé et du mois en cours dès que le règlement change. Une facture déjà validée n'est jamais touchée.
-- 2. praticiens.factures_visibles_beneficiaire (oui par défaut : comportement inchangé) : décoché, AUCUNE
--    facture ni aucun avoir n'apparaît dans l'espace bénéficiaire, et leur PDF ne s'y télécharge plus
--    (api/_lib/facturesPatient.ts ne sert que ce que rend documents_du_beneficiaire). Rien n'est supprimé ni
--    modifié : recocher les fait réapparaître. Le réglage « factures payées par un proche » (20261030100000)
--    reste appliqué en plus.
--
-- Données existantes : aucune n'est réécrite. Aucune table créée (règle du 2026-08-29 sans objet). Idempotent.

-- ---------- 1. règlement « facturé avec un autre logiciel » ----------
ALTER TABLE public.contrats DROP CONSTRAINT IF EXISTS contrats_reglement_valide;
ALTER TABLE public.contrats ADD CONSTRAINT contrats_reglement_valide
  CHECK (reglement IN ('facture', 'releve_structure', 'cesu_declaratif', 'facture_externe'));

-- ---------- contrôle du point 1 ----------
DO $$
DECLARE
  v_def text;
  v_src text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def FROM pg_constraint
  WHERE conname = 'contrats_reglement_valide' AND conrelid = 'public.contrats'::regclass;
  IF v_def IS NULL OR position('facture_externe' IN v_def) = 0 OR position('cesu_declaratif' IN v_def) = 0
     OR position('releve_structure' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Règlement externe : contrainte contrats_reglement_valide incomplète (%)', v_def;
  END IF;
  -- L'exclusion repose sur ce test : s'il disparaît, un contrat « facturé ailleurs » recevrait un brouillon.
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.generer_brouillon_facture(uuid, date)'::regprocedure;
  IF position('c.reglement <> ''facture''' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Règlement externe : generer_brouillon_facture ne tient plus compte du règlement';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE proname = 'suivi_facturation_seances' AND pronamespace = 'public'::regnamespace;
  IF position('reglement_sans_facture' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Règlement externe : suivi_facturation_seances ne note plus les contrats sans facture';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'contrats_reglement_brouillons'
                 AND tgrelid = 'public.contrats'::regclass) THEN
    RAISE EXCEPTION 'Règlement externe : trigger de recalcul des brouillons absent ou désactivé';
  END IF;
END $$;

-- ---------- 2. factures visibles dans l'espace bénéficiaire ----------
ALTER TABLE public.praticiens ADD COLUMN IF NOT EXISTS factures_visibles_beneficiaire boolean NOT NULL DEFAULT true;

-- Corps repris de 20261030100000 (dernière définition), plus le seul filtre p.factures_visibles_beneficiaire.
CREATE OR REPLACE FUNCTION public.documents_du_beneficiaire(p_participant_id uuid)
RETURNS TABLE (
  id uuid,
  type text,
  numero text,
  periode date,
  date_emission date,
  total numeric,
  statut text,
  pdf_path text,
  payeur_proche boolean
)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT f.id, f.type, f.numero, f.periode, f.date_emission, f.total, f.statut, f.pdf_path,
         coalesce(f.snapshot_destinataire->>'role', '') = 'proche' AS payeur_proche
    FROM public.factures f
    JOIN public.praticiens p ON p.id = f.praticien_id
   WHERE f.participant_id = p_participant_id
     AND p.factures_visibles_beneficiaire
     AND f.statut <> 'brouillon'
     AND f.numero IS NOT NULL
     AND (coalesce(f.snapshot_destinataire->>'role', '') <> 'proche' OR p.factures_proche_visibles)
   ORDER BY f.date_emission DESC, f.numero DESC;
$$;

REVOKE ALL ON FUNCTION public.documents_du_beneficiaire(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.documents_du_beneficiaire(uuid) TO service_role;

-- ---------- contrôle du point 2 ----------
DO $controle$
DECLARE
  v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'praticiens' AND column_name = 'factures_visibles_beneficiaire'
                   AND is_nullable = 'NO' AND data_type = 'boolean' AND column_default = 'true') THEN
    RAISE EXCEPTION 'Lot 1 : praticiens.factures_visibles_beneficiaire absente ou mal définie';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.documents_du_beneficiaire(uuid)'::regprocedure;
  IF position('factures_visibles_beneficiaire' IN v_src) = 0 OR position('factures_proche_visibles' IN v_src) = 0
     OR position('brouillon' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Lot 1 : documents_du_beneficiaire incomplète';
  END IF;
  IF has_function_privilege('anon', 'public.documents_du_beneficiaire(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.documents_du_beneficiaire(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.documents_du_beneficiaire(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Lot 1 : privilèges de documents_du_beneficiaire incorrects';
  END IF;
END
$controle$;
