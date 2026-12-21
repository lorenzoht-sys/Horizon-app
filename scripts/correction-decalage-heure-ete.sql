-- Correction des séances d'été 2027 enregistrées la veille (bug de genererDatesSeances corrigé par
-- #240 le 01/12/2026). À lancer par Lorenzo, APRÈS scripts/diagnostic-decalage-heure-ete.sql et sa
-- relecture avec Pierre. Rien ne part seul : la transaction se termine par ROLLBACK tant que la
-- dernière ligne n'a pas été changée à la main en COMMIT.
--
-- Pourquoi c'est urgent depuis le 21/12/2026 : le renouvellement automatique et la reprise lisent
-- désormais le rythme dans l'agenda (src/lib/rythmeContrat.ts). Des mercredis décalés laissés en
-- place jusqu'à l'automne 2027 seraient lus comme un vrai créneau au renouvellement suivant.
--
-- Règle du dépôt : modification par identifiants précis, jamais par un filtre hérité d'une lecture.
-- 1. Copier dans `a_corriger` les identifiants de la colonne `id` du diagnostic, relus avec Pierre,
--    uniquement ceux où collision = false.
-- 2. Lancer tel quel : les contrôles lèvent une exception au moindre écart, sinon les séances
--    passent au lendemain et le contrôle final vérifie le résultat ; ROLLBACK annule tout.
-- 3. Si tout est vert, remplacer ROLLBACK par COMMIT et relancer.
--
-- Seules des séances PLANIFIÉES de la période d'heure d'été 2027 (28/03 – 30/10/2027) peuvent
-- bouger : une séance réalisée, annulée ou d'une autre période fait échouer le script. Les séances
-- passées que le diagnostic remonterait (un vrai changement de jour en 2026, par exemple) ne sont
-- jamais concernées. heure_debut et heure_fin ne changent pas : seule la date était fausse.

BEGIN;

CREATE TEMP TABLE a_corriger (id uuid PRIMARY KEY) ON COMMIT DROP;
INSERT INTO a_corriger (id) VALUES
  -- ('00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-000000000000');  -- ← remplacer par les identifiants relus

DO $$
DECLARE
  v_attendu int;
  v_trouve int;
  v_hors_regle int;
  v_collisions int;
BEGIN
  SELECT count(*) INTO v_attendu FROM a_corriger;
  IF v_attendu = 0 OR EXISTS (SELECT 1 FROM a_corriger WHERE id = '00000000-0000-0000-0000-000000000000') THEN
    RAISE EXCEPTION 'Liste d''identifiants vide ou encore le modèle : rien n''est modifié.';
  END IF;

  SELECT count(*) INTO v_trouve FROM public.seances s JOIN a_corriger a ON a.id = s.id;
  IF v_trouve <> v_attendu THEN
    RAISE EXCEPTION 'Séances introuvables : % attendues, % trouvées.', v_attendu, v_trouve;
  END IF;

  SELECT count(*) INTO v_hors_regle
  FROM public.seances s JOIN a_corriger a ON a.id = s.id
  WHERE s.statut <> 'planifiee'
     OR s.contrat_id IS NULL
     OR s.date < date '2027-03-28' OR s.date > date '2027-10-30'
     OR s.date < (now() AT TIME ZONE 'Europe/Paris')::date;
  IF v_hors_regle > 0 THEN
    RAISE EXCEPTION '% séance(s) hors règle (non planifiée, sans contrat, passée ou hors été 2027).', v_hors_regle;
  END IF;

  -- Le lendemain ne doit pas déjà porter une séance du même contrat (seances_no_double_contrat_idx).
  SELECT count(*) INTO v_collisions
  FROM public.seances s JOIN a_corriger a ON a.id = s.id
  WHERE EXISTS (
    SELECT 1 FROM public.seances y
    WHERE y.participant_id = s.participant_id AND y.contrat_id = s.contrat_id
      AND y.date = s.date + 1 AND y.statut <> 'annulee' AND y.id <> s.id
  );
  IF v_collisions > 0 THEN
    RAISE EXCEPTION '% séance(s) en collision avec une séance existante le lendemain : à traiter à la main.', v_collisions;
  END IF;
END $$;

CREATE TEMP TABLE avant ON COMMIT DROP AS
  SELECT s.id, s.date, s.heure_debut, s.heure_fin FROM public.seances s JOIN a_corriger a ON a.id = s.id;

UPDATE public.seances s
   SET date = s.date + 1
  FROM a_corriger a
 WHERE s.id = a.id
   AND s.statut = 'planifiee';

DO $$
DECLARE
  v_ok int;
  v_attendu int;
BEGIN
  SELECT count(*) INTO v_attendu FROM avant;
  SELECT count(*) INTO v_ok
  FROM public.seances s JOIN avant b ON b.id = s.id
  WHERE s.date = b.date + 1 AND s.heure_debut = b.heure_debut AND s.heure_fin IS NOT DISTINCT FROM b.heure_fin;
  IF v_ok <> v_attendu THEN
    RAISE EXCEPTION 'Contrôle final : % séance(s) corrigée(s) sur % attendue(s).', v_ok, v_attendu;
  END IF;
  RAISE NOTICE 'Contrôle final vert : % séance(s) avancée(s) d''un jour.', v_ok;
END $$;

ROLLBACK;  -- ← remplacer par COMMIT une fois le contrôle final vert
