-- Index : retrait de 3 index redondants (Q-81) et indexation des clés étrangères
-- et des colonnes de filtrage RLS (Q-82). Audit du schéma du 2026-12-11.
--
-- Pourquoi
-- --------
-- Q-81. Trois index simples sont le préfixe exact d'un index unique déjà présent
-- (contrainte UNIQUE). Postgres utilise l'index unique pour les mêmes recherches :
-- les index simples ne coûtent que de l'écriture et de la place. Même démarche que
-- idx_praticiens_token_planning_ics (20261119200000_nettoyage_elements_morts.sql).
--   - idx_structures_token (token_acces)
--       couvert par structures_token_acces_key UNIQUE (token_acces) ;
--   - participations_cours_collectifs_cours_id_idx (cours_id)
--       couvert par participations_cours_collectifs_unique_participant
--       UNIQUE (cours_id, participant_id) ;
--   - idx_dossier_exercice_membres_praticien (praticien_id)
--       couvert par dossier_exercice_membres_praticien_id_dossier_id_type_exerc_key
--       UNIQUE (praticien_id, dossier_id, type_exercice, exercice_ref).
-- Écarté : idx_factures_participant sur factures_suivi (préfixe de
-- idx_factures_unique). La table factures_suivi doit être supprimée par le lot
-- Q-87 ; la toucher ici créerait un conflit d'ordre entre les deux migrations.
--
-- Q-82. Les tables du cœur (seances, contrats, participants, bilans, programmes…)
-- ont été créées hors dépôt avant le 2026-10-05 avec leur seule clé primaire. Leurs
-- clés étrangères et les colonnes filtrées par la RLS (praticien_id = auth.uid())
-- ne sont pas indexées. Conséquences : chaque lecture par praticien ou par
-- bénéficiaire parcourt toute la table, et chaque suppression en cascade
-- (participant, contrat, programme, séance de programme) parcourt les tables
-- filles. Le coût croît avec le volume ; on corrige tant que les tables sont
-- petites.
--
-- Vérifications faites avant écriture (baseline + migrations jusqu'au 2026-12-05) :
-- chaque colonne existe, et aucun index non partiel ne l'a déjà en première
-- colonne. Les index partiels existants ne comptent pas : ils ne servent ni aux
-- requêtes sans leur prédicat ni aux contrôles des clés étrangères.
--   - seances : seances_no_double_contrat_idx (participant_id, date, contrat_id)
--     est partiel (statut <> 'annulee') ; idx_seances_categorie aussi.
--   - factures : factures_une_vivante_par_contrat_periode (contrat_id, periode)
--     est partiel (type = 'facture' AND statut <> 'annulee') : les avoirs et les
--     factures annulées ne sont pas couverts, d'où idx_factures_contrat_id.
--   - retours_seance : idx_retours_seance_participant commence par participant_id,
--     pas par seance_id.
--   - seances_patient : seances_patient_no_double_validation_idx commence par
--     participant_id, pas par programme_id ni seance_id.
--
-- Colonnes composées, adaptées aux requêtes réelles du code (src/, api/) :
--   - seances (praticien_id, date) : RLS praticien_id = auth.uid() + filtres et
--     tris par date (useSuiviSeances, planningIcs, rappels) ;
--   - seances (contrat_id, date) : .eq('contrat_id').gte/lt('date')
--     (releveMois, renouvellementContrats) ; sert aussi la clé étrangère ;
--   - bilans (participant_id, date) : .eq('participant_id').order('date')
--     (api/patient/me.ts) ;
--   - comptes_rendus_seances (participant_id, date_seance) :
--     .eq('participant_id').order('date_seance') (useCompteRenduSeance, assistant) ;
--   - documents_partages (structure_id, partage_le) :
--     .eq('structure_id').order('partage_le') (api/structure/data.ts).
-- Les autres sont simples : leurs lectures passent par .in(liste d'identifiants),
-- pour lesquelles une seconde colonne n'apporte rien.
--
-- Pourquoi pas CREATE INDEX CONCURRENTLY : CONCURRENTLY est interdit dans une
-- transaction, et la migration doit rester atomique (garde, suppressions,
-- créations et contrôle passent ou échouent ensemble). Les tables sont petites
-- (constat de l'audit du 2026-12-11) : le verrou SHARE posé pendant la
-- construction de chaque index ne bloque les écritures que quelques
-- millisecondes. À revoir si une table dépasse quelques centaines de milliers de
-- lignes.
--
-- Effet côté application : aucun changement de comportement, de droits ni de
-- résultat de requête. Seuls les plans d'exécution changent.
--
-- Idempotente : DROP INDEX IF EXISTS, CREATE INDEX IF NOT EXISTS, sans CASCADE.
-- Aucune nouvelle table ni fonction : pas de REVOKE/GRANT à poser.

-- ---------- garde préalable (Q-81) ----------
-- Pour chaque index à retirer : l'index couvrant doit exister, être valide, non
-- partiel, unique, et commencer par les colonnes de l'index retiré. Si l'index à
-- retirer existe encore, ses colonnes doivent être exactement celles attendues,
-- et aucune contrainte ne doit s'appuyer dessus. Sinon RAISE : rien n'est retiré.
DO $garde$
DECLARE
  r record;
  cols_couvrant text;
  cols_retire text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('idx_structures_token', 'structures', 'token_acces',
       'structures_token_acces_key'),
      ('participations_cours_collectifs_cours_id_idx', 'participations_cours_collectifs', 'cours_id',
       'participations_cours_collectifs_unique_participant'),
      ('idx_dossier_exercice_membres_praticien', 'dossier_exercice_membres', 'praticien_id',
       'dossier_exercice_membres_praticien_id_dossier_id_type_exerc_key')
    ) AS v(retire, table_, colonnes, couvrant)
  LOOP
    -- L'index couvrant, par son nom, sur la bonne table.
    SELECT (SELECT string_agg(a.attname, ',' ORDER BY k.n)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, n)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum)
      INTO cols_couvrant
      FROM pg_index i
      JOIN pg_class ci ON ci.oid = i.indexrelid
      JOIN pg_class ct ON ct.oid = i.indrelid
      JOIN pg_namespace n ON n.oid = ct.relnamespace
     WHERE n.nspname = 'public' AND ct.relname = r.table_ AND ci.relname = r.couvrant
       AND i.indisunique AND i.indisvalid AND i.indisready AND i.indpred IS NULL;
    IF cols_couvrant IS NULL THEN
      RAISE EXCEPTION 'Index Q-81 : index couvrant % absent, invalide, partiel ou non unique sur %, % conservé',
        r.couvrant, r.table_, r.retire;
    END IF;
    IF left(cols_couvrant || ',', length(r.colonnes) + 1) <> r.colonnes || ',' THEN
      RAISE EXCEPTION 'Index Q-81 : % porte (%), qui ne commence pas par (%), % conservé',
        r.couvrant, cols_couvrant, r.colonnes, r.retire;
    END IF;
    -- Le couvrant doit être adossé à sa contrainte UNIQUE (il ne disparaîtra pas
    -- sans elle).
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = format('public.%I', r.table_)::regclass
                      AND conname = r.couvrant AND contype = 'u') THEN
      RAISE EXCEPTION 'Index Q-81 : contrainte unique % absente sur %, % conservé',
        r.couvrant, r.table_, r.retire;
    END IF;

    -- L'index à retirer, s'il existe encore.
    SELECT (SELECT string_agg(a.attname, ',' ORDER BY k.n)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, n)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum)
      INTO cols_retire
      FROM pg_index i
      JOIN pg_class ci ON ci.oid = i.indexrelid
      JOIN pg_namespace n ON n.oid = ci.relnamespace
     WHERE n.nspname = 'public' AND ci.relname = r.retire;
    IF FOUND THEN
      IF NOT EXISTS (SELECT 1 FROM pg_index i
                       JOIN pg_class ci ON ci.oid = i.indexrelid
                       JOIN pg_namespace n ON n.oid = ci.relnamespace
                      WHERE n.nspname = 'public' AND ci.relname = r.retire
                        AND i.indrelid = format('public.%I', r.table_)::regclass
                        AND i.indpred IS NULL AND i.indexprs IS NULL) THEN
        RAISE EXCEPTION 'Index Q-81 : % n''est pas l''index simple attendu sur %, conservé', r.retire, r.table_;
      END IF;
      IF cols_retire IS DISTINCT FROM r.colonnes THEN
        RAISE EXCEPTION 'Index Q-81 : % porte (%), attendu (%), conservé', r.retire, cols_retire, r.colonnes;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_constraint c
                   JOIN pg_class ci ON ci.oid = c.conindid
                   JOIN pg_namespace n ON n.oid = ci.relnamespace
                  WHERE n.nspname = 'public' AND ci.relname = r.retire) THEN
        RAISE EXCEPTION 'Index Q-81 : une contrainte s''appuie sur %, conservé', r.retire;
      END IF;
    END IF;
  END LOOP;
END
$garde$;

-- ---------- Q-81 : index redondants ----------
DROP INDEX IF EXISTS public.idx_structures_token;
DROP INDEX IF EXISTS public.participations_cours_collectifs_cours_id_idx;
DROP INDEX IF EXISTS public.idx_dossier_exercice_membres_praticien;

-- ---------- Q-82 : index manquants, priorité haute ----------
CREATE INDEX IF NOT EXISTS idx_seances_praticien_id_date   ON public.seances (praticien_id, date);
CREATE INDEX IF NOT EXISTS idx_seances_contrat_id_date     ON public.seances (contrat_id, date);
CREATE INDEX IF NOT EXISTS idx_contrats_participant_id     ON public.contrats (participant_id);
CREATE INDEX IF NOT EXISTS idx_contrats_praticien_id       ON public.contrats (praticien_id);
CREATE INDEX IF NOT EXISTS idx_participants_praticien_id   ON public.participants (praticien_id);
CREATE INDEX IF NOT EXISTS idx_bilans_participant_id_date  ON public.bilans (participant_id, date);
CREATE INDEX IF NOT EXISTS idx_factures_contrat_id         ON public.factures (contrat_id);

-- ---------- Q-82 : index manquants, priorité moyenne ----------
CREATE INDEX IF NOT EXISTS idx_programmes_participant_id              ON public.programmes (participant_id);
CREATE INDEX IF NOT EXISTS idx_programme_seances_programme_id         ON public.programme_seances (programme_id);
CREATE INDEX IF NOT EXISTS idx_programme_exercices_seance_id          ON public.programme_exercices (seance_id);
CREATE INDEX IF NOT EXISTS idx_programme_planning_programme_id        ON public.programme_planning (programme_id);
CREATE INDEX IF NOT EXISTS idx_programme_modele_seances_modele_id     ON public.programme_modele_seances (modele_id);
CREATE INDEX IF NOT EXISTS idx_programme_modele_exercices_seance_id   ON public.programme_modele_exercices (seance_id);
CREATE INDEX IF NOT EXISTS idx_programme_modele_planning_modele_id    ON public.programme_modele_planning (modele_id);
CREATE INDEX IF NOT EXISTS idx_programmes_modeles_praticien_id        ON public.programmes_modeles (praticien_id);
CREATE INDEX IF NOT EXISTS idx_seances_patient_programme_id           ON public.seances_patient (programme_id);
CREATE INDEX IF NOT EXISTS idx_seances_patient_seance_id              ON public.seances_patient (seance_id);
CREATE INDEX IF NOT EXISTS idx_exercices_realises_seance_patient_id   ON public.exercices_realises (seance_patient_id);
CREATE INDEX IF NOT EXISTS idx_exercices_realises_exercice_id         ON public.exercices_realises (exercice_id);
CREATE INDEX IF NOT EXISTS idx_retours_seance_seance_id               ON public.retours_seance (seance_id);
CREATE INDEX IF NOT EXISTS idx_comptes_rendus_seances_participant_id_date_seance
  ON public.comptes_rendus_seances (participant_id, date_seance);
CREATE INDEX IF NOT EXISTS idx_documents_partages_structure_id_partage_le
  ON public.documents_partages (structure_id, partage_le);
CREATE INDEX IF NOT EXISTS idx_documents_partages_participant_id      ON public.documents_partages (participant_id);

-- ---------- contrôle final ----------
-- Ensembles exacts (docs/REGLES.md, règle de méthode) :
--   1. parmi les noms du périmètre (retirés + créés), l'ensemble présent en base
--      doit être exactement l'ensemble des créés ;
--   2. chaque index créé : bonne table, colonnes exactes dans l'ordre, btree,
--      non unique, non partiel, sans expression, valide et prêt ;
--   3. aucun autre index non partiel de la même table ne commence déjà par les
--      mêmes colonnes (sinon l'index créé serait lui-même redondant : signe d'un
--      index posé hors migration) ;
--   4. les index couvrants des retraits sont toujours là.
DO $controle$
DECLARE
  attendus text;
  presents text;
  r record;
  cols text;
  doublon text;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS q82_attendus (nom text, table_ text, colonnes text) ON COMMIT DROP;
  TRUNCATE q82_attendus;
  INSERT INTO q82_attendus VALUES
    ('idx_seances_praticien_id_date',                       'seances',                    'praticien_id,date'),
    ('idx_seances_contrat_id_date',                         'seances',                    'contrat_id,date'),
    ('idx_contrats_participant_id',                         'contrats',                   'participant_id'),
    ('idx_contrats_praticien_id',                           'contrats',                   'praticien_id'),
    ('idx_participants_praticien_id',                       'participants',               'praticien_id'),
    ('idx_bilans_participant_id_date',                      'bilans',                     'participant_id,date'),
    ('idx_factures_contrat_id',                             'factures',                   'contrat_id'),
    ('idx_programmes_participant_id',                       'programmes',                 'participant_id'),
    ('idx_programme_seances_programme_id',                  'programme_seances',          'programme_id'),
    ('idx_programme_exercices_seance_id',                   'programme_exercices',        'seance_id'),
    ('idx_programme_planning_programme_id',                 'programme_planning',         'programme_id'),
    ('idx_programme_modele_seances_modele_id',              'programme_modele_seances',   'modele_id'),
    ('idx_programme_modele_exercices_seance_id',            'programme_modele_exercices', 'seance_id'),
    ('idx_programme_modele_planning_modele_id',             'programme_modele_planning',  'modele_id'),
    ('idx_programmes_modeles_praticien_id',                 'programmes_modeles',         'praticien_id'),
    ('idx_seances_patient_programme_id',                    'seances_patient',            'programme_id'),
    ('idx_seances_patient_seance_id',                       'seances_patient',            'seance_id'),
    ('idx_exercices_realises_seance_patient_id',            'exercices_realises',         'seance_patient_id'),
    ('idx_exercices_realises_exercice_id',                  'exercices_realises',         'exercice_id'),
    ('idx_retours_seance_seance_id',                        'retours_seance',             'seance_id'),
    ('idx_comptes_rendus_seances_participant_id_date_seance','comptes_rendus_seances',    'participant_id,date_seance'),
    ('idx_documents_partages_structure_id_partage_le',      'documents_partages',         'structure_id,partage_le'),
    ('idx_documents_partages_participant_id',               'documents_partages',         'participant_id');

  -- 1. Ensemble exact des index du périmètre présents en base.
  SELECT string_agg(nom, ', ' ORDER BY nom) INTO attendus FROM q82_attendus;
  SELECT string_agg(ci.relname, ', ' ORDER BY ci.relname) INTO presents
    FROM pg_class ci
    JOIN pg_namespace n ON n.oid = ci.relnamespace
   WHERE n.nspname = 'public' AND ci.relkind = 'i'
     AND ci.relname IN (SELECT nom FROM q82_attendus
                        UNION ALL SELECT unnest(ARRAY['idx_structures_token',
                                                      'participations_cours_collectifs_cours_id_idx',
                                                      'idx_dossier_exercice_membres_praticien']));
  IF presents IS DISTINCT FROM attendus THEN
    RAISE EXCEPTION 'Index Q-81/Q-82 : présents [%], attendu [%]', COALESCE(presents, 'aucun'), attendus;
  END IF;

  -- 2. Définition exacte de chaque index créé.
  FOR r IN SELECT * FROM q82_attendus LOOP
    SELECT (SELECT string_agg(a.attname, ',' ORDER BY k.n)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, n)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum)
      INTO cols
      FROM pg_index i
      JOIN pg_class ci ON ci.oid = i.indexrelid
      JOIN pg_namespace n ON n.oid = ci.relnamespace
      JOIN pg_am am ON am.oid = ci.relam
     WHERE n.nspname = 'public' AND ci.relname = r.nom
       AND i.indrelid = format('public.%I', r.table_)::regclass
       AND am.amname = 'btree'
       AND NOT i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL
       AND i.indisvalid AND i.indisready;
    IF cols IS DISTINCT FROM r.colonnes THEN
      RAISE EXCEPTION 'Index Q-82 : % sur % porte [%], attendu [%] (btree, non unique, non partiel, valide)',
        r.nom, r.table_, COALESCE(cols, 'absent, invalide ou mal défini'), r.colonnes;
    END IF;

    -- 3. Aucun autre index non partiel ne commence déjà par ces colonnes.
    SELECT string_agg(ci.relname, ', ') INTO doublon
      FROM pg_index i
      JOIN pg_class ci ON ci.oid = i.indexrelid
     WHERE i.indrelid = format('public.%I', r.table_)::regclass
       AND ci.relname <> r.nom
       AND i.indpred IS NULL
       AND left((SELECT string_agg(a.attname, ',' ORDER BY k.n)
                   FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, n)
                   JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) || ',',
                length(r.colonnes) + 1) = r.colonnes || ',';
    IF doublon IS NOT NULL THEN
      RAISE EXCEPTION 'Index Q-82 : % fait doublon avec [%] sur %', r.nom, doublon, r.table_;
    END IF;
  END LOOP;

  -- 4. Les index couvrants des retraits Q-81 sont toujours là.
  SELECT string_agg(ci.relname, ', ' ORDER BY ci.relname) INTO presents
    FROM pg_index i
    JOIN pg_class ci ON ci.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = ci.relnamespace
   WHERE n.nspname = 'public' AND i.indisunique AND i.indisvalid
     AND ci.relname IN ('structures_token_acces_key',
                        'participations_cours_collectifs_unique_participant',
                        'dossier_exercice_membres_praticien_id_dossier_id_type_exerc_key');
  IF presents IS DISTINCT FROM 'dossier_exercice_membres_praticien_id_dossier_id_type_exerc_key, '
                               'participations_cours_collectifs_unique_participant, structures_token_acces_key' THEN
    RAISE EXCEPTION 'Index Q-81 : index couvrants présents [%], attendu les trois contraintes uniques',
      COALESCE(presents, 'aucun');
  END IF;

  DROP TABLE IF EXISTS q82_attendus;
END
$controle$;
