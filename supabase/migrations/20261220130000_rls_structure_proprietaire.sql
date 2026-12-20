-- Cohérence de propriété des rattachements à une structure (revue de sécurité du 2026-12-18).
--
-- POURQUOI : trois tables portent une colonne structure_id qui rattache la ligne à une structure
-- (participants, documents_partages, cours_collectifs). Depuis 20261104100000_rls_ecriture_structure_verifiee.sql
-- (lot K2), leurs règles d'écriture vérifient que la structure citée existe :
--   structure_id IS NULL OR EXISTS (SELECT 1 FROM structures st WHERE st.id = structure_id)
-- Cette sous-requête est soumise à la RLS de structures (praticien_gere_structures : la structure
-- appartient au praticien connecté) : aujourd'hui, elle ne voit donc que les structures du praticien
-- connecté, et le harnais tests/security/rls-ecriture-cles.spec.ts le confirme. Mais la propriété
-- n'est alors garantie que par la règle de LECTURE d'une autre table : élargir un jour cette lecture
-- (structure partagée, règle ajoutée sur la cible HDS…) relâcherait sans bruit le contrôle d'écriture
-- de ces trois tables. La revue du 2026-12-18 demande que la règle se suffise à elle-même.
--
-- CE QUI CHANGE : la sous-requête des contrôles d'écriture (WITH CHECK) gagne
-- « AND st.praticien_id = auth.uid() », sur les 4 règles qui la portent :
--   - participants         acces_beneficiaire_participants      (seule règle depuis 20261217100000)
--   - documents_partages   praticien_gere_partages
--   - cours_collectifs     praticien_gere_cours_collectifs, acces_beneficiaire_cours_collectifs
-- Toutes les autres conditions sont recopiées à l'identique (bénéficiaire du praticien, cours contenant
-- un de ses bénéficiaires, modèle de programme visible).
--
-- CE QUI NE CHANGE PAS :
--   - les conditions de lecture (USING) : y ajouter la propriété de la structure masquerait à son
--     praticien une ligne existante rattachée à une structure qui n'est pas la sienne, ce qui n'est
--     pas l'objet de ce correctif ;
--   - les droits, les tables, les fonctions, les données ;
--   - le comportement pour un praticien connecté, tant que structures n'est lisible que de son
--     praticien : la nouvelle condition dit alors exactement la même chose que l'ancienne.
-- Côté application : aucun effet attendu. Les écrans praticien ne proposent que les structures
-- lues sous RLS (useStructures), donc les siennes ; les routes api/ et les Edge Functions écrivent
-- en service_role, hors RLS.
--
-- Lignes existantes : une règle ne s'évalue qu'à l'écriture. Une ligne déjà rattachée à la structure
-- d'un autre praticien reste lisible de son praticien, mais toute modification de cette ligne (même
-- sans toucher structure_id) est refusée tant que structure_id n'est pas remis à vide ou à une de ses
-- structures : le WITH CHECK porte sur la ligne entière après modification. C'est déjà le cas depuis
-- le lot K2 (la structure n'est pas visible).
--
-- Garde-fous, avant tout changement (rien n'est modifié si l'un d'eux échoue) : chacune des 4 règles
-- existe avec la commande, le rôle, la condition de lecture et la condition d'écriture attendues
-- (texte d'avant ou d'après, pour le rejeu ; espaces et préfixe « public. » normalisés).
-- Contrôle final : l'ensemble EXACT des règles des 3 tables (nom, commande, rôles, type, lecture,
-- écriture) est comparé à l'ensemble attendu, dans les deux sens ; chaque règle modifiée contient
-- la condition de propriété ; RLS active. La règle service_role_acces_serveur
-- (clevercloud/sql/05_service_role_sans_bypassrls.sql, cible HDS) n'est pas comptée, et seulement si
-- elle est exactement celle-là (service_role, FOR ALL, true).
--
-- Un seul bloc, sans table temporaire (SQL Editor de Supabase). Rejouable : une fois appliqué, le bloc
-- refait les mêmes ALTER POLICY (sans effet) et les contrôles. Aucune table créée, aucun privilège
-- modifié, aucune donnée lue ou écrite.

DO $migration$
DECLARE
  -- Fragments communs (textes de pg_policies normalisés).
  c_struct_av constant text := '((structure_id IS NULL) OR (EXISTS ( SELECT 1 FROM structures st WHERE (st.id = %1$s.structure_id))))';
  c_struct_ap constant text := '((structure_id IS NULL) OR (EXISTS ( SELECT 1 FROM structures st WHERE ((st.id = %1$s.structure_id) AND (st.praticien_id = auth.uid())))))';
  c_modele constant text := '((programme_commun_id IS NULL) OR (EXISTS ( SELECT 1 FROM programmes_modeles m WHERE (m.id = cours_collectifs.programme_commun_id))))';
  c_pcc constant text := '(EXISTS ( SELECT 1 FROM participations_cours_collectifs pcc WHERE ((pcc.cours_id = cours_collectifs.id) AND acces_participant(pcc.participant_id))))';
  c_benef constant text := '(participant_id IN ( SELECT participants.id FROM participants WHERE (participants.praticien_id = auth.uid())))';
  c_proprio constant text := '(st.praticien_id = auth.uid())';
  v_attendu jsonb;
  r record;
  v_nb integer;
  v_ecarts text;
BEGIN
  -- Textes de pg_policies indépendants du search_path de la session (même précaution que
  -- 20261217100000_regle_unique_beneficiaire.sql).
  PERFORM set_config('search_path', 'pg_catalog, public', true);

  -- Une entrée par règle : table, nom, commande, rôles, lecture, écriture avant, écriture après.
  v_attendu := jsonb_build_array(
    jsonb_build_object('t', 'participants', 'nom', 'acces_beneficiaire_participants', 'cmd', 'ALL', 'roles', '{authenticated}',
      'q', '(praticien_id = auth.uid())',
      'w_av', '((praticien_id = auth.uid()) AND ' || format(c_struct_av, 'participants') || ')',
      'w_ap', '((praticien_id = auth.uid()) AND ' || format(c_struct_ap, 'participants') || ')'),
    jsonb_build_object('t', 'documents_partages', 'nom', 'praticien_gere_partages', 'cmd', 'ALL', 'roles', '{public}',
      'q', c_benef,
      'w_av', '(' || c_benef || ' AND ' || format(c_struct_av, 'documents_partages') || ')',
      'w_ap', '(' || c_benef || ' AND ' || format(c_struct_ap, 'documents_partages') || ')'),
    jsonb_build_object('t', 'cours_collectifs', 'nom', 'praticien_gere_cours_collectifs', 'cmd', 'ALL', 'roles', '{public}',
      'q', '(praticien_id = auth.uid())',
      'w_av', '((praticien_id = auth.uid()) AND ' || format(c_struct_av, 'cours_collectifs') || ' AND ' || c_modele || ')',
      'w_ap', '((praticien_id = auth.uid()) AND ' || format(c_struct_ap, 'cours_collectifs') || ' AND ' || c_modele || ')'),
    jsonb_build_object('t', 'cours_collectifs', 'nom', 'acces_beneficiaire_cours_collectifs', 'cmd', 'ALL', 'roles', '{authenticated}',
      'q', c_pcc,
      'w_av', '(' || c_pcc || ' AND ' || format(c_struct_av, 'cours_collectifs') || ' AND ' || c_modele || ')',
      'w_ap', '(' || c_pcc || ' AND ' || format(c_struct_ap, 'cours_collectifs') || ' AND ' || c_modele || ')'));

  -- ---------- 1. garde-fous : chaque règle au texte d'avant ou d'après ----------
  FOR r IN SELECT e ->> 't' AS t, e ->> 'nom' AS nom, e ->> 'cmd' AS cmd, e ->> 'roles' AS roles,
                  e ->> 'q' AS q, e ->> 'w_av' AS w_av, e ->> 'w_ap' AS w_ap
             FROM jsonb_array_elements(v_attendu) e
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.t AND p.policyname = r.nom
        AND p.cmd = r.cmd AND p.permissive = 'PERMISSIVE' AND p.roles::text = r.roles
        AND regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') = r.q
        AND regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g')
            IN (r.w_av, r.w_ap)
    ) THEN
      RAISE EXCEPTION 'Règle %.% absente ou différente de l''attendu (commande, rôle, lecture ou écriture) : rien n''est modifié', r.t, r.nom;
    END IF;
  END LOOP;

  -- ---------- 2. changements (WITH CHECK seulement, USING intact) ----------
  ALTER POLICY "acces_beneficiaire_participants" ON public.participants
    WITH CHECK (
      praticien_id = auth.uid()
      AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id AND st.praticien_id = auth.uid()))
    );

  ALTER POLICY "praticien_gere_partages" ON public.documents_partages
    WITH CHECK (
      participant_id IN (SELECT participants.id FROM public.participants WHERE participants.praticien_id = auth.uid())
      AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id AND st.praticien_id = auth.uid()))
    );

  ALTER POLICY "praticien_gere_cours_collectifs" ON public.cours_collectifs
    WITH CHECK (
      praticien_id = auth.uid()
      AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id AND st.praticien_id = auth.uid()))
      AND (programme_commun_id IS NULL OR EXISTS (SELECT 1 FROM public.programmes_modeles m WHERE m.id = programme_commun_id))
    );

  ALTER POLICY "acces_beneficiaire_cours_collectifs" ON public.cours_collectifs
    WITH CHECK (
      EXISTS (SELECT 1 FROM public.participations_cours_collectifs pcc WHERE pcc.cours_id = cours_collectifs.id AND public.acces_participant(pcc.participant_id))
      AND (structure_id IS NULL OR EXISTS (SELECT 1 FROM public.structures st WHERE st.id = structure_id AND st.praticien_id = auth.uid()))
      AND (programme_commun_id IS NULL OR EXISTS (SELECT 1 FROM public.programmes_modeles m WHERE m.id = programme_commun_id))
    );

  -- ---------- 3. contrôle final : ensemble exact des règles des 3 tables ----------
  WITH reel AS (
    SELECT p.tablename::text AS t, p.policyname::text AS nom, p.cmd::text AS cmd, p.roles::text AS roles,
           p.permissive::text AS permissive,
           regexp_replace(regexp_replace(coalesce(p.qual, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') AS q,
           regexp_replace(regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g'), 'public\.', '', 'g') AS w
      FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename IN ('participants', 'documents_partages', 'cours_collectifs')
       AND NOT (p.policyname = 'service_role_acces_serveur' AND p.roles::text = '{service_role}' AND p.cmd = 'ALL'
                AND p.permissive = 'PERMISSIVE' AND p.qual = 'true' AND p.with_check = 'true')
  ), attendu AS (
    SELECT e ->> 't' AS t, e ->> 'nom' AS nom, e ->> 'cmd' AS cmd, e ->> 'roles' AS roles,
           'PERMISSIVE'::text AS permissive, e ->> 'q' AS q, e ->> 'w_ap' AS w
      FROM jsonb_array_elements(v_attendu) e
  ), ecarts AS (
    (SELECT 'en trop ou différente' AS sens, t, nom FROM (SELECT * FROM reel EXCEPT SELECT * FROM attendu) x)
    UNION ALL
    (SELECT 'manquante ou différente' AS sens, t, nom FROM (SELECT * FROM attendu EXCEPT SELECT * FROM reel) y)
  )
  SELECT count(*), string_agg(format('%s.%s (%s)', t, nom, sens), ', ' ORDER BY t, nom, sens)
    INTO v_nb, v_ecarts FROM ecarts;
  IF v_nb <> 0 THEN
    RAISE EXCEPTION 'Règles de participants, documents_partages, cours_collectifs différentes de l''ensemble attendu : %', v_ecarts;
  END IF;

  SELECT count(*) INTO v_nb FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.tablename IN ('participants', 'documents_partages', 'cours_collectifs')
     AND NOT (p.policyname = 'service_role_acces_serveur' AND p.roles::text = '{service_role}');
  IF v_nb <> jsonb_array_length(v_attendu) THEN
    RAISE EXCEPTION 'Règles de participants, documents_partages, cours_collectifs : % au lieu de %', v_nb, jsonb_array_length(v_attendu);
  END IF;

  -- Chaque règle modifiée contient la condition de propriété (redondant avec l'ensemble exact, mais
  -- c'est l'objet de la migration : message explicite si elle manque).
  FOR r IN SELECT e ->> 't' AS t, e ->> 'nom' AS nom FROM jsonb_array_elements(v_attendu) e LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.t AND p.policyname = r.nom
        AND position(c_proprio IN regexp_replace(coalesce(p.with_check, ''), '\s+', ' ', 'g')) > 0
    ) THEN
      RAISE EXCEPTION 'Règle %.% : contrôle d''écriture sans la condition de propriété de la structure %', r.t, r.nom, c_proprio;
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname IN ('participants', 'documents_partages', 'cours_collectifs')
               AND NOT c.relrowsecurity)
     OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname IN ('participants', 'documents_partages', 'cours_collectifs')) <> 3 THEN
    RAISE EXCEPTION 'participants, documents_partages, cours_collectifs : table absente ou RLS désactivée';
  END IF;

  RAISE NOTICE 'Rattachement à une structure réservé à son praticien : % règles conformes.', jsonb_array_length(v_attendu);
END
$migration$;
