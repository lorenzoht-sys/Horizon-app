-- Nettoyage, lot 3 : deux tables jamais utilisées en production (inventaire du 2026-12-01, onglet
-- « Inventaire nettoyage » ; décisions de Lorenzo le 2026-12-02). Objectif : n'emporter dans la
-- migration HDS que l'essentiel.
--
--   * notes_seances : le « journal de séance » (bouton « Note » de l'agenda : ressenti, alertes,
--     douleur sur 10, texte). 0 ligne en production au 2026-12-02 : le praticien passe par le compte
--     rendu de séance (comptes_rendus_seances), qui couvre la même chose. Retiré du code dans la même PR
--     (agenda, accueil, assistant).
--   * templates_structure : les modèles de compte rendu sauvegardés pour une structure. La table ne
--     gardait que les noms de champs, jamais le PDF : un modèle sauvegardé ne pouvait pas être rempli.
--     0 ligne en production. Retiré de GenererCompteRenduModal dans la même PR.
--
-- Gardés (décisions du 2026-12-02) : tm6_variantes, documents_partages (seul moyen de partager un
-- document avec une structure, lu par le portail).
--
-- ORDRE : à passer APRÈS le déploiement du code de la PR (l'ancien code lit notes_seances à
-- l'ouverture de l'accueil et écrit dans les deux tables).
--
-- Garde-fou : arrêt (rien n'est appliqué) si l'une des deux tables contient une ligne. Sans CASCADE :
-- une dépendance oubliée (vue, fonction, clé étrangère vers ces tables) bloque au lieu de partir en
-- silence. Les règles d'accès, déclencheurs, index et clés de ces tables partent avec elles. Aucune
-- table créée. Idempotente.

-- ---------- 0. garde-fous ----------
DO $gardes$
BEGIN
  IF to_regclass('public.notes_seances') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.notes_seances) THEN
      RAISE EXCEPTION 'Nettoyage lot 3 : notes_seances contient des notes, suppression annulée';
    END IF;
  END IF;
  IF to_regclass('public.templates_structure') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.templates_structure) THEN
      RAISE EXCEPTION 'Nettoyage lot 3 : templates_structure contient des modèles, suppression annulée';
    END IF;
  END IF;
END
$gardes$;

-- ---------- 1. suppression ----------
DROP TABLE IF EXISTS public.notes_seances;
DROP TABLE IF EXISTS public.templates_structure;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF to_regclass('public.notes_seances') IS NOT NULL OR to_regclass('public.templates_structure') IS NOT NULL THEN
    RAISE EXCEPTION 'Nettoyage lot 3 : une table à supprimer est encore là';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
             AND tablename IN ('notes_seances', 'templates_structure')) THEN
    RAISE EXCEPTION 'Nettoyage lot 3 : une règle d''accès subsiste';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'public'
               AND (p.prosrc ILIKE '%notes_seances%' OR p.prosrc ILIKE '%templates_structure%')) THEN
    RAISE EXCEPTION 'Nettoyage lot 3 : une fonction cite encore une table supprimée';
  END IF;
  -- Les tables voisines, elles, restent.
  IF to_regclass('public.comptes_rendus_seances') IS NULL OR to_regclass('public.documents_partages') IS NULL
     OR to_regclass('public.tm6_variantes') IS NULL OR to_regclass('public.structures') IS NULL THEN
    RAISE EXCEPTION 'Nettoyage lot 3 : une table gardée a disparu';
  END IF;
END
$controle$;
