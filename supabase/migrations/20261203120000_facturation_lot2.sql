-- Facturation, lot 2 (2026-12-03) : facturations faites hors d'Horizon et règlements, sans double comptage.
--
-- Contexte (réponses de Pierre du 2026-12-03) : tant qu'Horizon n'est pas relié à l'avance immédiate de
-- l'Urssaf, les vraies factures sont émises par un autre logiciel. Horizon doit distinguer, mois par mois et
-- contrat par contrat : prestations réalisées, à facturer, facturées par Horizon, facturées hors Horizon,
-- réglées, en attente. Sans nouvelle table (décision de Lorenzo du 2026-12-01 avant la migration HDS) :
-- ca_externe (20261012100000), jusqu'ici une saisie libre par bénéficiaire et par mois, devient aussi la
-- trace d'une facturation faite ailleurs pour un contrat et un mois.
--
-- 1. ca_externe gagne :
--      contrat_id      le contrat facturé ailleurs (NULL : saisie libre, comme avant) ;
--      nature          'saisie' | 'facture_externe' | 'releve_structure' | 'cesu_declaratif', POSÉE PAR LA BASE
--                      d'après le règlement du contrat à l'enregistrement (jamais reçue du client) ;
--      reference       n° de la facture de l'autre logiciel, facultatif ;
--      regle_le, moyen_reglement : le règlement reçu (les deux ensemble, ou aucun).
--    Une seule ligne par contrat et par mois (index unique partiel).
-- 2. Jamais deux facturations pour un même contrat et un même mois :
--      - une ligne hors Horizon est refusée si une facture Horizon émise (validée, envoyée, payée, en retard)
--        existe pour ce contrat et ce mois ;
--      - la validation d'une facture Horizon est refusée si une ligne hors Horizon existe pour son contrat et
--        son mois (un brouillon n'est pas une facturation : il peut exister, il ne compte nulle part).
--    Contrôlé par la base (triggers), pas seulement par l'écran.
-- 3. chiffre_affaires_mensuel : le CESU déclaratif est un salaire, pas du chiffre d'affaires de
--    micro-entreprise (choix par défaut annoncé à Lorenzo le 2026-12-03) : il sort de ca_externe et revient
--    dans une colonne à part, revenus_cesu. Type de retour changé : DROP puis CREATE.
-- 4. releve_facturation_mois(mois) : pour chaque contrat du praticien connecté qui a une activité ce mois-là,
--    séances réalisées, minutes, montant calculé AVEC LES RÈGLES DE generer_brouillon_facture (tarif valable à
--    la date de chaque séance, frais de déplacement par séance, bilans si le réglage le dit, forfait), anomalies
--    (séances sans tarif, séances passées non confirmées), facture Horizon du mois et ligne hors Horizon. C'est
--    la source de l'écran « Mon mois » (lot 3). L'égalité avec le brouillon est vérifiée par
--    tests/db/facturation-lot2.spec.ts.
--
-- Données existantes : les saisies libres restent telles quelles (nature 'saisie', sans contrat). Aucune table
-- créée. Idempotent.

-- ---------- 1. colonnes ----------
ALTER TABLE public.ca_externe ADD COLUMN IF NOT EXISTS contrat_id uuid REFERENCES public.contrats(id) ON DELETE SET NULL;
ALTER TABLE public.ca_externe ADD COLUMN IF NOT EXISTS nature text NOT NULL DEFAULT 'saisie';
ALTER TABLE public.ca_externe ADD COLUMN IF NOT EXISTS reference text;
ALTER TABLE public.ca_externe ADD COLUMN IF NOT EXISTS regle_le date;
ALTER TABLE public.ca_externe ADD COLUMN IF NOT EXISTS moyen_reglement text;

ALTER TABLE public.ca_externe DROP CONSTRAINT IF EXISTS ca_externe_nature_valide;
ALTER TABLE public.ca_externe ADD CONSTRAINT ca_externe_nature_valide
  CHECK (nature IN ('saisie', 'facture_externe', 'releve_structure', 'cesu_declaratif'));
-- Une saisie libre n'a pas de contrat ; une facturation hors Horizon en a toujours un.
ALTER TABLE public.ca_externe DROP CONSTRAINT IF EXISTS ca_externe_nature_contrat;
ALTER TABLE public.ca_externe ADD CONSTRAINT ca_externe_nature_contrat
  CHECK ((nature = 'saisie') = (contrat_id IS NULL));
ALTER TABLE public.ca_externe DROP CONSTRAINT IF EXISTS ca_externe_reference_courte;
ALTER TABLE public.ca_externe ADD CONSTRAINT ca_externe_reference_courte
  CHECK (reference IS NULL OR (nullif(btrim(reference), '') IS NOT NULL AND char_length(reference) <= 60));
ALTER TABLE public.ca_externe DROP CONSTRAINT IF EXISTS ca_externe_reglement_coherent;
ALTER TABLE public.ca_externe ADD CONSTRAINT ca_externe_reglement_coherent CHECK (
  (regle_le IS NULL AND moyen_reglement IS NULL)
  OR (regle_le IS NOT NULL AND moyen_reglement IS NOT NULL
      AND moyen_reglement IN ('virement', 'cheque', 'especes', 'carte', 'prelevement', 'cesu', 'avance_immediate', 'autre'))
);

CREATE UNIQUE INDEX IF NOT EXISTS ca_externe_contrat_mois_unique
  ON public.ca_externe (contrat_id, mois) WHERE contrat_id IS NOT NULL;

-- ---------- 2. RLS : le contrat aussi doit être celui du praticien, et du même bénéficiaire ----------
DROP POLICY IF EXISTS "ca_externe_praticien" ON public.ca_externe;
CREATE POLICY "ca_externe_praticien" ON public.ca_externe
  FOR ALL TO authenticated
  USING (praticien_id = auth.uid())
  WITH CHECK (
    praticien_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.participants p WHERE p.id = participant_id AND p.praticien_id = auth.uid())
    AND (contrat_id IS NULL OR EXISTS (
      SELECT 1 FROM public.contrats c
      WHERE c.id = contrat_id AND c.participant_id = ca_externe.participant_id
        AND coalesce(c.praticien_id, (SELECT p2.praticien_id FROM public.participants p2 WHERE p2.id = c.participant_id)) = auth.uid()))
  );

-- ---------- 3. ligne hors Horizon : nature posée par la base, jamais deux facturations ----------
CREATE OR REPLACE FUNCTION public.ca_externe_facturation_unique()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reglement text;
  v_participant uuid;
BEGIN
  IF NEW.contrat_id IS NULL THEN
    NEW.nature := 'saisie';
    RETURN NEW;
  END IF;
  SELECT c.reglement, c.participant_id INTO v_reglement, v_participant FROM public.contrats c WHERE c.id = NEW.contrat_id;
  IF NOT FOUND OR v_participant IS DISTINCT FROM NEW.participant_id THEN
    RAISE EXCEPTION 'Facturation hors Horizon : contrat inconnu ou d''un autre bénéficiaire';
  END IF;
  -- La nature suit le règlement du contrat au moment où la ligne est créée ; elle ne change plus ensuite
  -- (un contrat qui change de règlement ne réécrit pas l'historique).
  IF TG_OP = 'INSERT' OR NEW.contrat_id IS DISTINCT FROM OLD.contrat_id THEN
    NEW.nature := CASE v_reglement
                    WHEN 'releve_structure' THEN 'releve_structure'
                    WHEN 'cesu_declaratif' THEN 'cesu_declaratif'
                    ELSE 'facture_externe' END;
  ELSE
    NEW.nature := OLD.nature;
  END IF;
  IF nullif(btrim(NEW.libelle), '') IS NULL THEN
    NEW.libelle := CASE NEW.nature
                     WHEN 'releve_structure' THEN 'Relevé de la structure'
                     WHEN 'cesu_declaratif' THEN 'CESU déclaratif'
                     ELSE 'Facturé hors Horizon' END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.factures f
             WHERE f.contrat_id = NEW.contrat_id AND f.periode = NEW.mois AND f.type = 'facture'
               AND f.statut IN ('validee', 'envoyee', 'payee', 'en_retard')) THEN
    RAISE EXCEPTION 'Ce mois est déjà facturé par Horizon pour ce contrat : impossible de l''enregistrer aussi hors Horizon'
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ca_externe_facturation_unique() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ca_externe_facturation_unique ON public.ca_externe;
CREATE TRIGGER ca_externe_facturation_unique BEFORE INSERT OR UPDATE ON public.ca_externe
  FOR EACH ROW EXECUTE FUNCTION public.ca_externe_facturation_unique();

-- Validation d'une facture Horizon : refusée si le mois du contrat est déjà facturé hors Horizon.
CREATE OR REPLACE FUNCTION public.factures_pas_deja_facturees_ailleurs()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'facture' AND OLD.statut = 'brouillon' AND NEW.statut <> 'brouillon' AND NEW.contrat_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.ca_externe e WHERE e.contrat_id = NEW.contrat_id AND e.mois = NEW.periode) THEN
    RAISE EXCEPTION 'Ce mois est déjà facturé hors Horizon pour ce contrat : la facture Horizon ne peut pas être validée'
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.factures_pas_deja_facturees_ailleurs() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS factures_pas_deja_facturees_ailleurs ON public.factures;
CREATE TRIGGER factures_pas_deja_facturees_ailleurs BEFORE UPDATE OF statut ON public.factures
  FOR EACH ROW EXECUTE FUNCTION public.factures_pas_deja_facturees_ailleurs();

-- ---------- 4. chiffre d'affaires : le CESU à part ----------
DROP FUNCTION IF EXISTS public.chiffre_affaires_mensuel(date, date);
CREATE FUNCTION public.chiffre_affaires_mensuel(p_debut date, p_fin date)
RETURNS TABLE (mois date, participant_id uuid, ca_horizon numeric, ca_externe numeric, revenus_cesu numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH bornes AS (
    SELECT date_trunc('month', p_debut)::date AS d, date_trunc('month', p_fin)::date AS f
  ),
  lignes AS (
    -- Factures émises, au mois de la prestation, en HT.
    SELECT fa.periode AS mois, fa.participant_id, fa.total_ht AS horizon, 0::numeric AS externe, 0::numeric AS cesu
      FROM public.factures fa, bornes b
     WHERE fa.praticien_id = auth.uid()
       AND fa.type = 'facture'
       AND fa.statut IN ('validee', 'envoyee', 'payee', 'en_retard')
       AND fa.periode BETWEEN b.d AND b.f
    UNION ALL
    -- Avoirs : déduits du mois de la facture corrigée, si elle n'est pas annulée (avoir total).
    SELECT o.periode, av.participant_id, -av.total_ht, 0::numeric, 0::numeric
      FROM public.factures av
      JOIN public.factures o ON o.id = av.facture_origine_id
      CROSS JOIN bornes b
     WHERE av.praticien_id = auth.uid()
       AND av.type = 'avoir'
       AND av.statut IN ('validee', 'envoyee', 'payee', 'en_retard')
       AND o.statut <> 'annulee'
       AND o.periode BETWEEN b.d AND b.f
    UNION ALL
    -- Saisies libres et facturations hors Horizon ; le CESU déclaratif (salaire) à part (2026-12-03).
    SELECT e.mois, e.participant_id, 0::numeric,
           CASE WHEN e.nature = 'cesu_declaratif' THEN 0 ELSE e.montant END,
           CASE WHEN e.nature = 'cesu_declaratif' THEN e.montant ELSE 0 END
      FROM public.ca_externe e, bornes b
     WHERE e.praticien_id = auth.uid()
       AND e.mois BETWEEN b.d AND b.f
  )
  SELECT l.mois, l.participant_id, sum(l.horizon)::numeric(12,2), sum(l.externe)::numeric(12,2), sum(l.cesu)::numeric(12,2)
    FROM lignes l
   GROUP BY l.mois, l.participant_id
   ORDER BY l.mois, l.participant_id;
$$;

REVOKE ALL ON FUNCTION public.chiffre_affaires_mensuel(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chiffre_affaires_mensuel(date, date) TO authenticated, service_role;

-- ---------- 5. relevé du mois ----------
-- SECURITY INVOKER (RLS de l'appelant) et filtrée en plus sur auth.uid(), comme chiffre_affaires_mensuel :
-- l'admin lit tout par la RLS et ne doit pas obtenir le relevé de tous les praticiens.
CREATE OR REPLACE FUNCTION public.releve_facturation_mois(p_mois date)
RETURNS TABLE (
  contrat_id uuid,
  participant_id uuid,
  reglement text,
  mode_facturation text,
  beneficiaire_sap boolean,
  nb_seances integer,
  minutes integer,
  montant_calcule numeric,
  seances_sans_tarif integer,
  seances_a_confirmer integer,
  facture_id uuid,
  facture_numero text,
  facture_statut text,
  facture_total_ht numeric,
  externe_id uuid,
  externe_nature text,
  externe_montant numeric,
  externe_reference text,
  externe_regle_le date,
  externe_moyen text
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH b AS (
    SELECT date_trunc('month', p_mois)::date AS d, (date_trunc('month', p_mois) + interval '1 month')::date AS f
  ),
  ctr AS (
    SELECT c.*, pa.beneficiaire_sap AS sap,
           (c.facturer_bilans OR coalesce(pr.facturer_bilans, false)) AS bilans
      FROM public.contrats c
      JOIN public.participants pa ON pa.id = c.participant_id
      LEFT JOIN public.praticiens pr ON pr.id = coalesce(c.praticien_id, pa.praticien_id)
      CROSS JOIN b
     WHERE coalesce(c.praticien_id, pa.praticien_id) = auth.uid()
       AND c.date_debut < b.f AND (c.duree_indeterminee OR c.date_fin >= b.d)
  ),
  -- Séances qui entreraient dans la facture du mois : mêmes règles que generer_brouillon_facture.
  eligibles AS (
    SELECT s.contrat_id, s.id, s.date, coalesce(s.duree_minutes, 0) AS duree, t.tarif_seance, t.frais_deplacement
      FROM ctr c
      CROSS JOIN b
      JOIN public.seances s ON s.contrat_id = c.id
      LEFT JOIN LATERAL (
        SELECT tc.tarif_seance, tc.frais_deplacement FROM public.tarifs_contrats tc
         WHERE tc.contrat_id = c.id AND tc.date_debut_validite <= s.date
           AND (tc.date_fin_validite IS NULL OR tc.date_fin_validite >= s.date)
         ORDER BY tc.date_debut_validite DESC LIMIT 1
      ) t ON true
     WHERE (s.type = 'seance' OR (c.bilans AND s.type IN ('bilan', 'bilan_initial')))
       AND s.statut = 'realisee' AND s.date >= b.d AND s.date < b.f
       AND NOT EXISTS (
         SELECT 1 FROM public.lignes_facture l JOIN public.factures f2 ON f2.id = l.facture_id
          WHERE l.seance_id = s.id AND f2.type = 'facture' AND f2.statut <> 'annulee' AND f2.periode <> b.d)
  ),
  agreg AS (
    SELECT e.contrat_id,
           count(*)::integer AS nb,
           sum(e.duree)::integer AS minutes,
           count(*) FILTER (WHERE e.tarif_seance IS NULL)::integer AS sans_tarif,
           sum(e.tarif_seance + coalesce(e.frais_deplacement, 0)) AS montant
      FROM eligibles e
     GROUP BY e.contrat_id
  ),
  a_confirmer AS (
    SELECT s.contrat_id, count(*)::integer AS n
      FROM ctr c CROSS JOIN b
      JOIN public.seances s ON s.contrat_id = c.id
     WHERE s.statut = 'planifiee' AND s.date >= b.d AND s.date < b.f AND s.date < current_date
       AND (s.type = 'seance' OR (c.bilans AND s.type IN ('bilan', 'bilan_initial')))
     GROUP BY s.contrat_id
  ),
  fact AS (
    SELECT DISTINCT ON (f.contrat_id) f.contrat_id, f.id, f.numero, f.statut, f.total_ht
      FROM public.factures f CROSS JOIN b
     WHERE f.praticien_id = auth.uid() AND f.type = 'facture' AND f.periode = b.d AND f.statut <> 'annulee'
     ORDER BY f.contrat_id, (f.statut = 'brouillon'), f.created_at DESC
  ),
  ext AS (
    SELECT e.* FROM public.ca_externe e CROSS JOIN b
     WHERE e.praticien_id = auth.uid() AND e.contrat_id IS NOT NULL AND e.mois = b.d
  )
  SELECT c.id, c.participant_id, c.reglement, c.mode_facturation, c.sap,
         coalesce(a.nb, 0), coalesce(a.minutes, 0),
         CASE
           WHEN c.mode_facturation = 'forfait' THEN c.montant_forfait
           WHEN coalesce(a.sans_tarif, 0) > 0 THEN NULL
           ELSE coalesce(a.montant, 0)
         END::numeric(12,2),
         coalesce(a.sans_tarif, 0), coalesce(ac.n, 0),
         fa.id, fa.numero, fa.statut, fa.total_ht,
         x.id, x.nature, x.montant, x.reference, x.regle_le, x.moyen_reglement
    FROM ctr c
    LEFT JOIN agreg a ON a.contrat_id = c.id
    LEFT JOIN a_confirmer ac ON ac.contrat_id = c.id
    LEFT JOIN fact fa ON fa.contrat_id = c.id
    LEFT JOIN ext x ON x.contrat_id = c.id
   WHERE c.mode_facturation = 'forfait' OR a.nb > 0 OR ac.n > 0 OR fa.id IS NOT NULL OR x.id IS NOT NULL
   ORDER BY c.participant_id, c.date_debut;
$$;

REVOKE ALL ON FUNCTION public.releve_facturation_mois(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.releve_facturation_mois(date) TO authenticated, service_role;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ca_externe'
        AND column_name IN ('contrat_id', 'nature', 'reference', 'regle_le', 'moyen_reglement')) <> 5 THEN
    RAISE EXCEPTION 'Lot 2 : colonnes de ca_externe absentes';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.ca_externe'::regclass
        AND conname IN ('ca_externe_nature_valide', 'ca_externe_nature_contrat', 'ca_externe_reference_courte', 'ca_externe_reglement_coherent')) <> 4 THEN
    RAISE EXCEPTION 'Lot 2 : contraintes de ca_externe absentes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ca_externe_contrat_mois_unique') THEN
    RAISE EXCEPTION 'Lot 2 : unicité contrat et mois absente';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ca_externe') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ca_externe'
                      AND policyname = 'ca_externe_praticien' AND cmd = 'ALL' AND roles = '{authenticated}'
                      AND with_check LIKE '%contrat_id%') THEN
    RAISE EXCEPTION 'Lot 2 : policy de ca_externe incomplète';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'ca_externe_facturation_unique'
                   AND tgrelid = 'public.ca_externe'::regclass)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'factures_pas_deja_facturees_ailleurs'
                   AND tgrelid = 'public.factures'::regclass) THEN
    RAISE EXCEPTION 'Lot 2 : garde-fous contre la double facturation absents';
  END IF;
  IF has_function_privilege('authenticated', 'public.ca_externe_facturation_unique()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.factures_pas_deja_facturees_ailleurs()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Lot 2 : fonctions de trigger exécutables directement';
  END IF;
  IF to_regprocedure('public.releve_facturation_mois(date)') IS NULL
     OR has_function_privilege('anon', 'public.releve_facturation_mois(date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.releve_facturation_mois(date)', 'EXECUTE')
     OR position('auth.uid()' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.releve_facturation_mois(date)'::regprocedure)) = 0
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.releve_facturation_mois(date)'::regprocedure) THEN
    RAISE EXCEPTION 'Lot 2 : releve_facturation_mois mal définie (SECURITY INVOKER, filtrée sur auth.uid(), pas pour anon)';
  END IF;
  IF to_regprocedure('public.chiffre_affaires_mensuel(date, date)') IS NULL
     OR has_function_privilege('anon', 'public.chiffre_affaires_mensuel(date, date)', 'EXECUTE')
     OR position('cesu_declaratif' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.chiffre_affaires_mensuel(date, date)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Lot 2 : chiffre_affaires_mensuel mal définie';
  END IF;
END
$controle$;
