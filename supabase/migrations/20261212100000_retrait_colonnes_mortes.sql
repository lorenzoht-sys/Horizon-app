-- Nettoyage, lot Q-88a (2026-12-12) : retrait de deux colonnes mortes.
--
-- Constat (relecture du code réel et du schéma = base 20260528000000 + migrations suivantes) :
--
--   1. praticiens.adresse : héritée du schéma de départ, remplacée par adresse_rue,
--      adresse_code_postal, adresse_ville (réglages, accueil, profil de facturation). Ni lue ni
--      écrite par le front (src/lib/settingsPraticien.ts, src/lib/onboarding.ts n'utilisent que les
--      trois colonnes détaillées ; les select('*') de SettingsPage et OnboardingPage la ramènent
--      sans l'exploiter, et ligneOnboarding ne recopie pas la fiche lue), ni par api/, clevercloud/
--      ou les Edge Functions. Le PDF de facture (supabase/functions/facturation-pdf) lit l'adresse
--      de l'émetteur dans le snapshot figé par valider_facture, qui la compose depuis
--      facturation_* / adresse_* (dernière définition : 20261009100000), jamais depuis
--      praticiens.adresse ; l'adresse en texte libre de ce composant est celle du proche payeur
--      (contrats.payeur_adresse).
--   2. exercices_personnalises.dossier_id : le rangement des exercices passe depuis le 2026-07-18
--      par dossier_exercice_membres (migration archivée 20260718_dossier_exercice_membres.sql, qui
--      a repris les rattachements existants). Le code ne la lit ni ne l'écrit plus. Seule la règle
--      d'accès praticien_gere_exercices_personnalises la citait encore, dans le WITH CHECK posé
--      par le lot K3 (20261105100000_rls_ecriture_faible_portee.sql) pour empêcher un praticien de
--      ranger un exercice dans le dossier d'un autre. Sans la colonne, ce risque disparaît : la
--      règle est recréée avec sa portée d'origine (même commande ALL, même rôle PUBLIC, mêmes
--      USING et WITH CHECK praticien_id = auth.uid()), seule la clause sur dossier_id part.
--      La colonne `ordre` de la même table reste : loadExercicesPraticien trie encore dessus.
--
-- Effet attendu côté application : aucun. Aucun écran ne lit ces colonnes ; les select('*') sur
-- praticiens et exercices_personnalises renvoient simplement une colonne de moins. L'index
-- idx_exercices_personnalises_dossier et la clé étrangère exercices_personnalises_dossier_id_fkey,
-- portés par la seule colonne dossier_id, disparaissent avec elle (DROP COLUMN sans CASCADE).
--
-- Garde-fous, revérifiés au moment de l'exécution (sinon RAISE, transaction entière annulée) :
--   * praticiens.adresse ne doit contenir aucune valeur non vide. Pas de recopie automatique vers
--     adresse_rue/… : une valeur trouvée est à examiner à la main avant de rejouer ;
--   * aucune fonction, vue, règle de réécriture, trigger ou règle d'accès (autre que celle recréée
--     ici) ne doit citer l'une des deux colonnes.
-- exercices_personnalises.dossier_id peut encore contenir les anciens rattachements d'avant juillet,
-- figés depuis (un retrait fait dans dossier_exercice_membres ne les a pas mis à jour) : ils ne
-- sont plus la source de vérité, leur nombre est seulement signalé (NOTICE).
--
-- Aucune table ni fonction nouvelle, aucun droit modifié. Idempotente (IF EXISTS, DROP POLICY IF
-- EXISTS puis CREATE POLICY). Bloc de contrôle final.

-- ---------- garde préalable ----------
DO $garde$
DECLARE
  v_attnum_adresse smallint;
  v_attnum_dossier smallint;
  v_nb             bigint;
  v_objets         text;
BEGIN
  SELECT a.attnum INTO v_attnum_adresse FROM pg_attribute a
   WHERE a.attrelid = 'public.praticiens'::regclass AND a.attname = 'adresse' AND NOT a.attisdropped;
  SELECT a.attnum INTO v_attnum_dossier FROM pg_attribute a
   WHERE a.attrelid = 'public.exercices_personnalises'::regclass AND a.attname = 'dossier_id' AND NOT a.attisdropped;

  -- 1. praticiens.adresse vide partout.
  IF v_attnum_adresse IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.praticiens WHERE nullif(btrim(adresse), '''') IS NOT NULL' INTO v_nb;
    IF v_nb > 0 THEN
      RAISE EXCEPTION 'Q-88a : praticiens.adresse contient % valeur(s) non vide(s), suppression annulée (à examiner à la main, aucune recopie automatique)', v_nb;
    END IF;
  END IF;

  -- 2. Objets dépendant d'une des deux colonnes, d'après pg_depend (vues, règles de réécriture,
  --    règles d'accès, triggers). Seule la règle recréée plus bas est admise.
  SELECT string_agg(DISTINCT pg_describe_object(d.classid, d.objid, d.objsubid), ', ')
    INTO v_objets
    FROM pg_depend d
   WHERE d.classid IN ('pg_rewrite'::regclass, 'pg_policy'::regclass, 'pg_trigger'::regclass)
     AND ((d.refobjid = 'public.praticiens'::regclass AND d.refobjsubid = v_attnum_adresse)
       OR (d.refobjid = 'public.exercices_personnalises'::regclass AND d.refobjsubid = v_attnum_dossier))
     AND NOT (d.classid = 'pg_policy'::regclass
              AND d.objid IS NOT DISTINCT FROM (SELECT pol.oid FROM pg_policy pol
                              WHERE pol.polrelid = 'public.exercices_personnalises'::regclass
                                AND pol.polname = 'praticien_gere_exercices_personnalises'));
  IF v_objets IS NOT NULL THEN
    RAISE EXCEPTION 'Q-88a : objet(s) dépendant de praticiens.adresse ou exercices_personnalises.dossier_id : %', v_objets;
  END IF;

  -- 3. Fonctions : pg_depend ne suit pas les corps PL/pgSQL, on lit donc le source, commentaires et
  --    chaînes littérales retirés (valider_facture contient la clé JSON 'adresse', qui n'est pas la
  --    colonne). Une fonction qui cite la table ET le nom de colonne bloque.
  SELECT string_agg(n.nspname || '.' || p.proname, ', ' ORDER BY n.nspname, p.proname)
    INTO v_objets
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL (
      SELECT regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '''[^'']*''', '', 'g') AS src
    ) s
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
     AND ((s.src ~ '\mpraticiens\M' AND s.src ~ '\madresse\M')
       OR (s.src ~ '\mexercices_personnalises\M' AND s.src ~ '\mdossier_id\M'));
  IF v_objets IS NOT NULL THEN
    RAISE EXCEPTION 'Q-88a : fonction(s) citant praticiens.adresse ou exercices_personnalises.dossier_id : %', v_objets;
  END IF;

  -- 4. Information seulement : anciens rattachements encore portés par dossier_id.
  IF v_attnum_dossier IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.exercices_personnalises WHERE dossier_id IS NOT NULL' INTO v_nb;
    RAISE NOTICE 'Q-88a : % exercice(s) personnalisé(s) portent encore un ancien dossier_id (rangement réel dans dossier_exercice_membres)', v_nb;
  END IF;
END
$garde$;

-- ---------- règle d'accès recréée sans dossier_id ----------
-- Portée d'origine (base 20260528000000, ligne 2908) : FOR ALL, TO PUBLIC, PERMISSIVE.
DROP POLICY IF EXISTS "praticien_gere_exercices_personnalises" ON public.exercices_personnalises;
CREATE POLICY "praticien_gere_exercices_personnalises" ON public.exercices_personnalises
  AS PERMISSIVE FOR ALL TO public
  USING (praticien_id = auth.uid())
  WITH CHECK (praticien_id = auth.uid());

-- ---------- colonnes ----------
ALTER TABLE public.praticiens DROP COLUMN IF EXISTS adresse;
ALTER TABLE public.exercices_personnalises DROP COLUMN IF EXISTS dossier_id;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_colonnes  text;
  v_attendues text := 'adaptations,categorie,consigne_securite,created_at,description,duree_estimee_minutes,'
                   || 'id,materiel_necessaire,niveau_config,niveau_mobilite,niveaux,nom,ordre,photo_url,'
                   || 'position_requise,praticien_id,profils_compatibles,reference,updated_at,video_youtube_id';
  v_politiques text;
  v_pol       record;
BEGIN
  -- 1. praticiens.adresse absente, les trois colonnes détaillées présentes.
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'praticiens' AND column_name = 'adresse') THEN
    RAISE EXCEPTION 'Q-88a : praticiens.adresse toujours présente';
  END IF;
  SELECT string_agg(column_name, ',' ORDER BY column_name) INTO v_colonnes
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'praticiens'
     AND column_name IN ('adresse_rue', 'adresse_code_postal', 'adresse_ville');
  IF v_colonnes IS DISTINCT FROM 'adresse_code_postal,adresse_rue,adresse_ville' THEN
    RAISE EXCEPTION 'Q-88a : colonnes d''adresse détaillées de praticiens inattendues : %', v_colonnes;
  END IF;

  -- 2. exercices_personnalises : ensemble exact des colonnes (dossier_id absente, ordre gardée).
  SELECT string_agg(column_name, ',' ORDER BY column_name) INTO v_colonnes
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'exercices_personnalises';
  IF v_colonnes IS DISTINCT FROM v_attendues THEN
    RAISE EXCEPTION 'Q-88a : colonnes de exercices_personnalises inattendues. Obtenu : %. Attendu : %', v_colonnes, v_attendues;
  END IF;

  -- 3. Ensemble exact des règles d'accès de la table : une seule.
  SELECT string_agg(policyname, ',' ORDER BY policyname) INTO v_politiques
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'exercices_personnalises';
  IF v_politiques IS DISTINCT FROM 'praticien_gere_exercices_personnalises' THEN
    RAISE EXCEPTION 'Q-88a : règles d''accès de exercices_personnalises inattendues : %', v_politiques;
  END IF;

  -- 4. Sa portée exacte.
  SELECT permissive, roles::text AS roles, cmd, qual, with_check INTO v_pol
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'exercices_personnalises'
     AND policyname = 'praticien_gere_exercices_personnalises';
  IF v_pol.permissive IS DISTINCT FROM 'PERMISSIVE' OR v_pol.roles IS DISTINCT FROM '{public}'
     OR v_pol.cmd IS DISTINCT FROM 'ALL'
     OR v_pol.qual IS DISTINCT FROM '(praticien_id = auth.uid())'
     OR v_pol.with_check IS DISTINCT FROM '(praticien_id = auth.uid())' THEN
    RAISE EXCEPTION 'Q-88a : portée de praticien_gere_exercices_personnalises inattendue : % % % USING % WITH CHECK %',
      v_pol.permissive, v_pol.roles, v_pol.cmd, v_pol.qual, v_pol.with_check;
  END IF;

  -- 5. La RLS de la table est toujours active.
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.exercices_personnalises'::regclass) THEN
    RAISE EXCEPTION 'Q-88a : RLS désactivée sur exercices_personnalises';
  END IF;

  -- 6. Index et clé étrangère portés par dossier_id partis avec elle ; l'index praticien reste.
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_exercices_personnalises_dossier')
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exercices_personnalises_dossier_id_fkey') THEN
    RAISE EXCEPTION 'Q-88a : index ou clé étrangère de exercices_personnalises.dossier_id toujours présents';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_exercices_personnalises_praticien') THEN
    RAISE EXCEPTION 'Q-88a : idx_exercices_personnalises_praticien a disparu, il ne devait pas être touché';
  END IF;
END
$controle$;
