-- Facturation, « Mes obligations » (2026-12-03) : les chiffres que le professionnel doit déclarer, calculés
-- depuis ce qu'Horizon sait déjà, mois par mois, pour l'écran unique « Facturation ».
--
-- Contexte : un organisme de services à la personne (SAP) déclare sur NOVA ses heures d'intervention et
-- son nombre de clients ; un micro-entrepreneur déclare à l'Urssaf son chiffre d'affaires encaissé ; depuis
-- 2025, l'activité hors SAP d'un micro-entrepreneur déclaré SAP est plafonnée à 30 % du chiffre d'affaires
-- de l'année civile précédente, avec une comptabilité séparée. Horizon les calcule ; le professionnel les
-- recopie. Les règles exactes (arrondi des heures, mois ou trimestre) sont affichées comme des aides, pas
-- comme un avis : à confirmer par l'expert-comptable.
--
-- recapitulatif_activite(annee) : une ligne par mois de l'année, pour le praticien connecté.
--   minutes_sap      durée des séances RÉALISÉES chez les bénéficiaires SAP (participants.beneficiaire_sap),
--                    sur un contrat facturé (Horizon ou autre logiciel ; ni relevé de structure ni CESU),
--                    séances et bilans comptés selon les règles de la facture (bilans si le réglage le dit) ;
--   clients_sap      nombre de ces bénéficiaires distincts dans le mois ;
--   ca_sap, ca_hors_sap  chiffre d'affaires FACTURÉ (chiffre_affaires_mensuel : factures Horizon émises,
--                    avoirs déduits, facturations hors Horizon ; CESU exclu), réparti selon le bénéficiaire ;
--   encaisse         règlements REÇUS dans le mois (date du règlement) : paiements des factures Horizon et
--                    règlements des facturations hors Horizon, CESU exclu ;
--   revenus_cesu     CESU déclaratif du mois (un salaire, suivi à part).
--
-- prevision_mois(mois) : séances encore PLANIFIÉES du mois, à partir d'aujourd'hui, valorisées au tarif
-- valable à leur date (mêmes règles que la facture) : « ce mois-ci, encore N séances, environ X € ».
--
-- SECURITY INVOKER, filtrées sur auth.uid() comme chiffre_affaires_mensuel. Aucune table, aucune donnée
-- modifiée. Idempotent.

CREATE OR REPLACE FUNCTION public.recapitulatif_activite(p_annee integer)
RETURNS TABLE (
  mois date,
  minutes_sap integer,
  clients_sap integer,
  ca_sap numeric,
  ca_hors_sap numeric,
  encaisse numeric,
  revenus_cesu numeric
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH bornes AS (
    SELECT make_date(p_annee, 1, 1) AS d, make_date(p_annee + 1, 1, 1) AS f
  ),
  mois AS (
    SELECT generate_series(b.d, b.f - 1, interval '1 month')::date AS m FROM bornes b
  ),
  seances_sap AS (
    SELECT date_trunc('month', s.date)::date AS m, s.participant_id, coalesce(s.duree_minutes, 0) AS duree
      FROM public.seances s
      JOIN public.contrats c ON c.id = s.contrat_id
      JOIN public.participants pa ON pa.id = s.participant_id
      LEFT JOIN public.praticiens pr ON pr.id = coalesce(c.praticien_id, pa.praticien_id)
      CROSS JOIN bornes b
     WHERE coalesce(c.praticien_id, pa.praticien_id) = auth.uid()
       AND pa.beneficiaire_sap
       AND c.reglement IN ('facture', 'facture_externe')
       AND s.statut = 'realisee'
       AND s.date >= b.d AND s.date < b.f
       AND (s.type = 'seance' OR ((c.facturer_bilans OR coalesce(pr.facturer_bilans, false)) AND s.type IN ('bilan', 'bilan_initial')))
  ),
  heures AS (
    SELECT m, sum(duree)::integer AS minutes, count(DISTINCT participant_id)::integer AS clients
      FROM seances_sap GROUP BY m
  ),
  ca AS (
    SELECT c.mois AS m,
           sum(CASE WHEN pa.beneficiaire_sap THEN c.ca_horizon + c.ca_externe ELSE 0 END) AS sap,
           sum(CASE WHEN pa.beneficiaire_sap THEN 0 ELSE c.ca_horizon + c.ca_externe END) AS hors_sap,
           sum(c.revenus_cesu) AS cesu
      FROM bornes b
      CROSS JOIN LATERAL public.chiffre_affaires_mensuel(b.d, b.f - 1) c
      JOIN public.participants pa ON pa.id = c.participant_id
     GROUP BY c.mois
  ),
  regles AS (
    SELECT date_trunc('month', p.date)::date AS m, p.montant
      FROM public.paiements p
      JOIN public.factures fa ON fa.id = p.facture_id
      CROSS JOIN bornes b
     WHERE fa.praticien_id = auth.uid() AND p.date >= b.d AND p.date < b.f
    UNION ALL
    SELECT date_trunc('month', e.regle_le)::date, e.montant
      FROM public.ca_externe e
      CROSS JOIN bornes b
     WHERE e.praticien_id = auth.uid() AND e.regle_le >= b.d AND e.regle_le < b.f AND e.nature <> 'cesu_declaratif'
  ),
  encaissements AS (
    SELECT m, sum(montant) AS total FROM regles GROUP BY m
  )
  SELECT mo.m,
         coalesce(h.minutes, 0), coalesce(h.clients, 0),
         coalesce(ca.sap, 0)::numeric(12,2), coalesce(ca.hors_sap, 0)::numeric(12,2),
         coalesce(en.total, 0)::numeric(12,2), coalesce(ca.cesu, 0)::numeric(12,2)
    FROM mois mo
    LEFT JOIN heures h ON h.m = mo.m
    LEFT JOIN ca ON ca.m = mo.m
    LEFT JOIN encaissements en ON en.m = mo.m
   ORDER BY mo.m;
$$;

REVOKE ALL ON FUNCTION public.recapitulatif_activite(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recapitulatif_activite(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prevision_mois(p_mois date)
RETURNS TABLE (nb_seances integer, montant_prevu numeric, seances_sans_tarif integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH b AS (
    SELECT date_trunc('month', p_mois)::date AS d, (date_trunc('month', p_mois) + interval '1 month')::date AS f
  ),
  prevues AS (
    SELECT t.tarif_seance, t.frais_deplacement
      FROM public.seances s
      JOIN public.contrats c ON c.id = s.contrat_id
      JOIN public.participants pa ON pa.id = s.participant_id
      LEFT JOIN public.praticiens pr ON pr.id = coalesce(c.praticien_id, pa.praticien_id)
      CROSS JOIN b
      LEFT JOIN LATERAL (
        SELECT tc.tarif_seance, tc.frais_deplacement FROM public.tarifs_contrats tc
         WHERE tc.contrat_id = c.id AND tc.date_debut_validite <= s.date
           AND (tc.date_fin_validite IS NULL OR tc.date_fin_validite >= s.date)
         ORDER BY tc.date_debut_validite DESC LIMIT 1
      ) t ON true
     WHERE coalesce(c.praticien_id, pa.praticien_id) = auth.uid()
       AND c.mode_facturation <> 'forfait'
       AND s.statut = 'planifiee' AND s.date >= greatest(b.d, current_date) AND s.date < b.f
       AND (s.type = 'seance' OR ((c.facturer_bilans OR coalesce(pr.facturer_bilans, false)) AND s.type IN ('bilan', 'bilan_initial')))
  )
  SELECT count(*)::integer,
         coalesce(sum(tarif_seance + coalesce(frais_deplacement, 0)), 0)::numeric(12,2),
         count(*) FILTER (WHERE tarif_seance IS NULL)::integer
    FROM prevues;
$$;

REVOKE ALL ON FUNCTION public.prevision_mois(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prevision_mois(date) TO authenticated, service_role;

-- ---------- contrôle final ----------
DO $controle$
DECLARE
  v_src text;
BEGIN
  IF to_regprocedure('public.recapitulatif_activite(integer)') IS NULL THEN
    RAISE EXCEPTION 'Obligations : recapitulatif_activite absente';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.recapitulatif_activite(integer)'::regprocedure;
  IF position('auth.uid()' IN v_src) = 0 OR position('chiffre_affaires_mensuel' IN v_src) = 0
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.recapitulatif_activite(integer)'::regprocedure) THEN
    RAISE EXCEPTION 'Obligations : recapitulatif_activite doit être SECURITY INVOKER et filtrée sur auth.uid()';
  END IF;
  IF has_function_privilege('anon', 'public.recapitulatif_activite(integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.recapitulatif_activite(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Obligations : privilèges de recapitulatif_activite incorrects';
  END IF;
  IF to_regprocedure('public.prevision_mois(date)') IS NULL
     OR has_function_privilege('anon', 'public.prevision_mois(date)', 'EXECUTE')
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.prevision_mois(date)'::regprocedure)
     OR position('auth.uid()' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.prevision_mois(date)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Obligations : prevision_mois mal définie';
  END IF;
END
$controle$;
