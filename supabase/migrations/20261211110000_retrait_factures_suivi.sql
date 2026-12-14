-- Retrait de la table factures_suivi (audit du 2026-12-11, lot Q-87).
--
-- Pourquoi : factures_suivi portait l'ancienne ébauche de facturation (section « Factures à
-- envoyer » de la page Stats, carte « Facturation » de la fiche structure) : pas de numérotation,
-- pas de lignes de facture, aucune mention légale. Masquée de l'interface le 2026-10-05
-- (interrupteur EBAUCHE_FACTURATION_VISIBLE), elle est remplacée par la facturation réelle
-- (`factures`, `lignes_facture`, `paiements`, `compteurs_facture`, migrations du 2026-10-06 et
-- suivantes), qui n'est PAS touchée ici. Le portail structure ne la lit plus depuis le 2026-12-02.
-- Le code qui la lisait encore (hook useFactures, monté par la fiche structure sans rien afficher)
-- est retiré dans la même PR. Table vide en production au relevé du 2026-10-05.
--
-- ORDRE : à passer APRÈS le déploiement du code de la PR (l'ancien code lit la table à chaque
-- ouverture d'une fiche structure ; une lecture en échec n'y affiche rien, mais autant l'éviter).
--
-- Garde-fous : arrêt (rien n'est appliqué) si la table contient au moins une ligne (des factures,
-- même d'ébauche, peuvent être des pièces comptables : l'archivage se déciderait à part), ou si
-- une fonction, une vue, une règle d'accès ou une clé étrangère d'une AUTRE table la cite. Sans
-- CASCADE : une dépendance oubliée bloque au lieu de partir en silence. Ses règles d'accès sont
-- retirées explicitement ; ses index, contraintes et privilèges partent avec elle. Aucune table
-- créée. Idempotente : rejouée sur une base où la table n'existe plus, elle ne fait rien.

-- ---------- 0. garde-fous ----------
DO $gardes$
DECLARE
  v_table  regclass := to_regclass('public.factures_suivi');
  v_lignes bigint;
  v_cite   text;
BEGIN
  IF v_table IS NULL THEN
    RETURN;
  END IF;

  SELECT count(*) INTO v_lignes FROM public.factures_suivi;
  IF v_lignes > 0 THEN
    RAISE EXCEPTION 'Retrait factures_suivi : la table contient % ligne(s), suppression annulée (archivage à décider à part)', v_lignes;
  END IF;

  -- Fonctions (tous schémas hors catalogue) dont le corps cite la table.
  SELECT string_agg(n.nspname || '.' || p.proname, ', ') INTO v_cite
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
     AND p.prosrc ILIKE '%factures_suivi%';
  IF v_cite IS NOT NULL THEN
    RAISE EXCEPTION 'Retrait factures_suivi : des fonctions la citent encore (%)', v_cite;
  END IF;

  -- Vues et vues matérialisées qui en dépendent (dépendance réelle, pas seulement le texte).
  SELECT string_agg(DISTINCT r.ev_class::regclass::text, ', ') INTO v_cite
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass
     AND d.refobjid = v_table
     AND r.ev_class <> v_table;
  IF v_cite IS NOT NULL THEN
    RAISE EXCEPTION 'Retrait factures_suivi : des vues en dépendent (%)', v_cite;
  END IF;

  -- Règles d'accès d'AUTRES tables qui la citent.
  SELECT string_agg(schemaname || '.' || tablename || ' / ' || policyname, ', ') INTO v_cite
    FROM pg_policies
   WHERE NOT (schemaname = 'public' AND tablename = 'factures_suivi')
     AND (coalesce(qual, '') ILIKE '%factures_suivi%' OR coalesce(with_check, '') ILIKE '%factures_suivi%');
  IF v_cite IS NOT NULL THEN
    RAISE EXCEPTION 'Retrait factures_suivi : des règles d''accès d''autres tables la citent (%)', v_cite;
  END IF;

  -- Clés étrangères d'autres tables qui pointent vers elle.
  SELECT string_agg(c.conrelid::regclass::text || ' / ' || c.conname, ', ') INTO v_cite
    FROM pg_constraint c
   WHERE c.contype = 'f' AND c.confrelid = v_table AND c.conrelid <> v_table;
  IF v_cite IS NOT NULL THEN
    RAISE EXCEPTION 'Retrait factures_suivi : des clés étrangères pointent vers elle (%)', v_cite;
  END IF;
END
$gardes$;

-- ---------- 1. règles d'accès de la table ----------
-- Toutes celles présentes, quel que soit leur nom (staging et production ont pu diverger) ;
-- en production : « praticien_gere_factures » (baseline, resserrée par 20261103100000).
DO $regles$
DECLARE
  v_regle record;
BEGIN
  IF to_regclass('public.factures_suivi') IS NULL THEN
    RETURN;
  END IF;
  FOR v_regle IN
    SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'factures_suivi'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.factures_suivi', v_regle.policyname);
  END LOOP;
END
$regles$;

-- ---------- 2. suppression ----------
DROP TABLE IF EXISTS public.factures_suivi;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF to_regclass('public.factures_suivi') IS NOT NULL THEN
    RAISE EXCEPTION 'Retrait factures_suivi : la table est encore là';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'factures_suivi') THEN
    RAISE EXCEPTION 'Retrait factures_suivi : une règle d''accès subsiste';
  END IF;
  -- La facturation réelle, elle, reste.
  IF to_regclass('public.factures') IS NULL OR to_regclass('public.lignes_facture') IS NULL
     OR to_regclass('public.paiements') IS NULL OR to_regclass('public.compteurs_facture') IS NULL THEN
    RAISE EXCEPTION 'Retrait factures_suivi : une table de la facturation réelle a disparu';
  END IF;
END
$controle$;
