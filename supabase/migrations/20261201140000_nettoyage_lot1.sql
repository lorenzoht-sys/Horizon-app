-- Nettoyage, lot 1 : trois colonnes que plus rien n'utilise (inventaire du 2026-12-01, document d'audit,
-- onglet « Inventaire nettoyage », lignes 2 à 4). Objectif : n'emporter dans la migration HDS que
-- l'essentiel (chaque colonne est à reprendre dans le transfert de la base).
--
--   * praticiens.couleur_theme : aucune référence dans le code ni dans une fonction SQL ;
--   * contrats.nombre_seances_total : plus lue depuis #245 (la progression d'un contrat se compte dans
--     l'agenda, src/lib/progressionContrat.ts) ;
--   * participants.cp_naissance : doublon de code_postal_naissance. Le front écrivait les deux et lisait
--     code_postal_naissance en premier ; il n'écrit plus que code_postal_naissance (même PR). Avant la
--     suppression, les valeurs présentes seulement dans cp_naissance sont recopiées.
--
-- ORDRE : à passer APRÈS le déploiement du code de la PR (l'ancien code écrit encore cp_naissance : la
-- supprimer avant ferait échouer l'enregistrement d'un bénéficiaire).
--
-- Pas de CASCADE : si un objet dépendait encore d'une de ces colonnes, la suppression échouerait au lieu
-- de l'emporter en silence. Aucune table créée. Idempotent (les étapes testent l'existence des colonnes).

-- ---------- 1. recopie de cp_naissance ----------
DO $recopie$
DECLARE
  v_divergents integer;
  v_recopies integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'participants' AND column_name = 'cp_naissance') THEN
    RAISE NOTICE 'Nettoyage lot 1 : participants.cp_naissance déjà supprimée';
    RETURN;
  END IF;

  -- Deux valeurs différentes : on ne choisit pas à la place du praticien, on s'arrête.
  EXECUTE $q$
    SELECT count(*) FROM public.participants
     WHERE nullif(btrim(cp_naissance), '') IS NOT NULL
       AND nullif(btrim(code_postal_naissance), '') IS NOT NULL
       AND btrim(cp_naissance) <> btrim(code_postal_naissance)
  $q$ INTO v_divergents;
  IF v_divergents > 0 THEN
    RAISE EXCEPTION 'Nettoyage lot 1 : % bénéficiaire(s) avec deux codes postaux de naissance différents, à corriger à la main', v_divergents;
  END IF;

  EXECUTE $q$
    UPDATE public.participants
       SET code_postal_naissance = btrim(cp_naissance)
     WHERE nullif(btrim(cp_naissance), '') IS NOT NULL
       AND nullif(btrim(code_postal_naissance), '') IS NULL
  $q$;
  GET DIAGNOSTICS v_recopies = ROW_COUNT;
  RAISE NOTICE 'Nettoyage lot 1 : % code(s) postal(aux) de naissance recopié(s)', v_recopies;
END
$recopie$;

-- ---------- 2. suppression ----------
ALTER TABLE public.praticiens DROP COLUMN IF EXISTS couleur_theme;
ALTER TABLE public.contrats DROP COLUMN IF EXISTS nombre_seances_total;
ALTER TABLE public.participants DROP COLUMN IF EXISTS cp_naissance;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public'
               AND (table_name, column_name) IN (('praticiens', 'couleur_theme'), ('contrats', 'nombre_seances_total'),
                                                 ('participants', 'cp_naissance'))) THEN
    RAISE EXCEPTION 'Nettoyage lot 1 : une colonne à supprimer est encore là';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'participants' AND column_name = 'code_postal_naissance') THEN
    RAISE EXCEPTION 'Nettoyage lot 1 : participants.code_postal_naissance a disparu';
  END IF;
END
$controle$;
