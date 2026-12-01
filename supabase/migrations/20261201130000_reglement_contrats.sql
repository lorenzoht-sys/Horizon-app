-- Règlement des contrats : y a-t-il une facture Horizon ? (2026-12-01).
--
-- Point de départ : les retours de Pierre (des bénéficiaires payés par une structure sur relevé, un en CESU,
-- tous les autres en SAP). Décision de Lorenzo : raisonner pour TOUS les enseignants APA. Le payeur du
-- contrat (bénéficiaire ou proche, 20261006100000) ne disait que QUI reçoit la facture, pas s'il y en a une :
-- une structure qui paie sur relevé ou un CESU déclaratif recevaient quand même un brouillon chaque mois.
--
-- Une seule colonne, réglée contrat par contrat : contrats.reglement
--   'facture'          (défaut) une facture au payeur du contrat ;
--   'releve_structure' une structure paie sur relevé ou pointage : pas de facture ;
--   'cesu_declaratif'  le bénéficiaire emploie l'enseignant (salaire) : pas de facture.
-- Volontairement sans valeur héritée (structure, profil) ni moyen de paiement : décision de Lorenzo du
-- 2026-12-01, n'ajouter au schéma que l'essentiel avant la migration HDS (chaque colonne est à reprendre
-- dans le transfert de la base). La facture adressée à une structure (E2) viendra comme une quatrième valeur.
--
-- Effets : un contrat sans facture n'a aucun brouillon (generer_brouillon_facture, corps repris de
-- 20261201100000, plus ce seul bloc) ; ses séances sont « non facturables », motif reglement_sans_facture
-- (suivi_facturation_seances, repris de 20261201100000). Changer le règlement recalcule les brouillons du
-- mois écoulé et du mois en cours.
--
-- Données existantes : aucune n'est réécrite ; la colonne vaut 'facture' partout (défaut constant, sans
-- réécriture de la table) : la facturation de chaque contrat est identique avant et après.
-- Aucune table créée : pas de privilège de table à poser (règle du 2026-08-29). Idempotent.

-- ---------- 1. colonne ----------
ALTER TABLE public.contrats ADD COLUMN IF NOT EXISTS reglement text NOT NULL DEFAULT 'facture';
ALTER TABLE public.contrats DROP CONSTRAINT IF EXISTS contrats_reglement_valide;
ALTER TABLE public.contrats ADD CONSTRAINT contrats_reglement_valide
  CHECK (reglement IN ('facture', 'releve_structure', 'cesu_declaratif'));

-- ---------- 2. entonnoir des brouillons ----------
CREATE OR REPLACE FUNCTION public.generer_brouillon_facture(p_contrat_id uuid, p_periode date)
RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  c          public.contrats%ROWTYPE;
  pa         public.participants%ROWTYPE;
  v_debut    date := date_trunc('month', p_periode)::date;
  v_fin      date := (date_trunc('month', p_periode) + interval '1 month')::date;  -- exclusive
  v_praticien uuid;
  v_existant public.factures%ROWTYPE;
  v_id       uuid;
  v_eligibles integer;
  v_sans_tarif text;
  v_total    numeric(12,2);
  v_taux     numeric(5,2);
  v_tva      numeric(12,2);
  v_bilans   boolean;  -- bilans facturés : contrat OU réglage du praticien (20261201100000)
  v_mois     text[] := ARRAY['janvier','février','mars','avril','mai','juin','juillet',
                             'août','septembre','octobre','novembre','décembre'];
BEGIN
  IF p_contrat_id IS NULL OR p_periode IS NULL THEN
    RAISE EXCEPTION 'Contrat et période obligatoires';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_contrat_id::text || v_debut::text, 0));

  SELECT * INTO c FROM public.contrats WHERE id = p_contrat_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrat introuvable';
  END IF;
  SELECT * INTO pa FROM public.participants WHERE id = c.participant_id;
  v_praticien := coalesce(c.praticien_id, pa.praticien_id);
  IF v_praticien IS NULL THEN
    RAISE EXCEPTION 'Contrat sans praticien';
  END IF;
  SELECT c.facturer_bilans OR coalesce(pr.facturer_bilans, false) INTO v_bilans
  FROM public.praticiens pr WHERE pr.id = v_praticien;
  v_bilans := coalesce(v_bilans, c.facturer_bilans);

  SELECT * INTO v_existant FROM public.factures
  WHERE contrat_id = c.id AND periode = v_debut AND type = 'facture' AND statut <> 'annulee';
  IF FOUND AND v_existant.statut <> 'brouillon' THEN
    RETURN v_existant.id;  -- déjà émise : rien à recalculer
  END IF;
  v_id := v_existant.id;   -- NULL si pas de brouillon

  -- Règlement sans facture (20261201130000) : relevé de la structure ou CESU déclaratif. Rien à facturer ;
  -- un brouillon existant est retiré (il n'a pas de numéro). Une facture déjà émise a été renvoyée plus haut.
  IF c.reglement <> 'facture' THEN
    IF v_id IS NOT NULL THEN
      DELETE FROM public.factures WHERE id = v_id;  -- brouillon : lignes supprimées en cascade
    END IF;
    RETURN NULL;
  END IF;

  -- Bénéficiaire SAP : plus d'exclusion (décision du 2026-12-01, qui remplace la décision 3 du 2026-10-20).
  -- La facture se prépare comme pour tout bénéficiaire ; la demande de paiement Urssaf reste hors Horizon.

  IF c.mode_facturation = 'forfait' THEN
    IF NOT (c.date_debut < v_fin AND (c.duree_indeterminee OR c.date_fin >= v_debut)) THEN
      RAISE EXCEPTION 'Le contrat ne couvre pas la période %', to_char(v_debut, 'MM/YYYY');
    END IF;
    v_eligibles := 1;
  ELSE
    SELECT count(*) INTO v_eligibles
    FROM public.seances s
    WHERE s.contrat_id = c.id AND (s.type = 'seance' OR (v_bilans AND s.type IN ('bilan', 'bilan_initial'))) AND s.statut = 'realisee' AND s.date >= v_debut AND s.date < v_fin
      AND NOT EXISTS (
        SELECT 1 FROM public.lignes_facture l JOIN public.factures f2 ON f2.id = l.facture_id
        WHERE l.seance_id = s.id AND f2.type = 'facture' AND f2.statut <> 'annulee'
          AND f2.id IS DISTINCT FROM v_id);

    SELECT string_agg(to_char(s.date, 'DD/MM/YYYY'), ', ' ORDER BY s.date) INTO v_sans_tarif
    FROM public.seances s
    WHERE s.contrat_id = c.id AND (s.type = 'seance' OR (v_bilans AND s.type IN ('bilan', 'bilan_initial'))) AND s.statut = 'realisee' AND s.date >= v_debut AND s.date < v_fin
      AND NOT EXISTS (
        SELECT 1 FROM public.lignes_facture l JOIN public.factures f2 ON f2.id = l.facture_id
        WHERE l.seance_id = s.id AND f2.type = 'facture' AND f2.statut <> 'annulee'
          AND f2.id IS DISTINCT FROM v_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.tarifs_contrats t
        WHERE t.contrat_id = c.id AND t.date_debut_validite <= s.date
          AND (t.date_fin_validite IS NULL OR t.date_fin_validite >= s.date));
    IF v_sans_tarif IS NOT NULL THEN
      RAISE EXCEPTION 'Aucun tarif applicable pour la ou les séances du % : créer une version de tarif', v_sans_tarif;
    END IF;
  END IF;

  IF v_eligibles = 0 THEN
    IF v_id IS NOT NULL THEN
      DELETE FROM public.factures WHERE id = v_id;  -- brouillon : lignes supprimées en cascade
    END IF;
    RETURN NULL;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.factures (praticien_id, contrat_id, participant_id, periode, circuit)
    VALUES (v_praticien, c.id, c.participant_id, v_debut, 'classique')
    RETURNING id INTO v_id;
  ELSE
    DELETE FROM public.lignes_facture WHERE facture_id = v_id;
  END IF;

  IF c.mode_facturation = 'forfait' THEN
    INSERT INTO public.lignes_facture (facture_id, libelle, quantite, prix_unitaire, montant)
    VALUES (v_id,
            'Forfait mensuel — ' || v_mois[extract(month FROM v_debut)::integer] || ' ' || extract(year FROM v_debut)::integer,
            1, c.montant_forfait, c.montant_forfait);
  ELSE
    -- Une ligne par séance, au tarif de la séance seul, avec sa durée (PR 4, 2026-10-21).
    INSERT INTO public.lignes_facture (facture_id, seance_id, tarif_contrat_id, libelle, quantite, prix_unitaire, montant)
    SELECT v_id, s.id, t.id,
           CASE s.type WHEN 'bilan' THEN 'Bilan du ' WHEN 'bilan_initial' THEN 'Bilan initial du ' ELSE 'Séance du ' END || to_char(s.date, 'DD/MM/YYYY') || ' à ' || s.heure_debut
             || CASE
                  WHEN coalesce(s.duree_minutes, 0) <= 0 THEN ''
                  WHEN s.duree_minutes < 60 THEN ' (' || s.duree_minutes || ' min)'
                  WHEN s.duree_minutes % 60 = 0 THEN ' (' || s.duree_minutes / 60 || ' h)'
                  ELSE ' (' || s.duree_minutes / 60 || ' h ' || lpad((s.duree_minutes % 60)::text, 2, '0') || ')'
                END,
           1, t.tarif_seance, t.tarif_seance
    FROM public.seances s
    JOIN LATERAL (
      SELECT * FROM public.tarifs_contrats tc
      WHERE tc.contrat_id = c.id AND tc.date_debut_validite <= s.date
        AND (tc.date_fin_validite IS NULL OR tc.date_fin_validite >= s.date)
      ORDER BY tc.date_debut_validite DESC LIMIT 1
    ) t ON true
    WHERE s.contrat_id = c.id AND (s.type = 'seance' OR (v_bilans AND s.type IN ('bilan', 'bilan_initial'))) AND s.statut = 'realisee' AND s.date >= v_debut AND s.date < v_fin
      AND NOT EXISTS (
        SELECT 1 FROM public.lignes_facture l JOIN public.factures f2 ON f2.id = l.facture_id
        WHERE l.seance_id = s.id AND f2.type = 'facture' AND f2.statut <> 'annulee' AND f2.id <> v_id)
    ORDER BY s.date, s.heure_debut;

    -- Frais de déplacement en ligne distincte (décision 2 du 2026-10-20), calculés depuis les lignes de
    -- séance ci-dessus : une ligne par montant de frais. « 5 € » pour un montant rond, « 7,50 € » sinon.
    INSERT INTO public.lignes_facture (facture_id, libelle, quantite, prix_unitaire, montant)
    SELECT v_id,
           'Frais de déplacement : ' || count(*) || ' × '
             || CASE WHEN t.frais_deplacement = trunc(t.frais_deplacement)
                     THEN to_char(t.frais_deplacement, 'FM999999990')
                     ELSE replace(to_char(t.frais_deplacement, 'FM999999990.00'), '.', ',') END || ' €',
           count(*), t.frais_deplacement, count(*) * t.frais_deplacement
    FROM public.lignes_facture l
    JOIN public.tarifs_contrats t ON t.id = l.tarif_contrat_id
    WHERE l.facture_id = v_id AND l.seance_id IS NOT NULL AND t.frais_deplacement > 0
    GROUP BY t.frais_deplacement
    ORDER BY t.frais_deplacement;
  END IF;

  -- Lignes en HT. La TVA du régime courant du praticien s'ajoute sur le total HT (arrondie
  -- au centime, une seule fois) ; elle est recalculée à la validation avec le régime d'alors.
  SELECT coalesce(sum(montant), 0) INTO v_total FROM public.lignes_facture WHERE facture_id = v_id;
  SELECT CASE WHEN regime_tva = 'assujetti' THEN coalesce(taux_tva, 0) ELSE 0 END INTO v_taux
  FROM public.praticiens WHERE id = v_praticien;
  v_tva := round(v_total * coalesce(v_taux, 0) / 100, 2);
  UPDATE public.factures
  SET total_ht = v_total, montant_tva = v_tva, total = v_total + v_tva,
      part_client = v_total + v_tva, part_urssaf = 0
  WHERE id = v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.generer_brouillon_facture(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generer_brouillon_facture(uuid, date) TO authenticated, service_role;

-- ---------- 3. suivi des séances ----------
DROP FUNCTION IF EXISTS public.suivi_facturation_seances(date);
CREATE FUNCTION public.suivi_facturation_seances(p_mois date)
RETURNS TABLE (
  seance_id uuid, date date, heure_debut text, type text, participant_id uuid, contrat_id uuid,
  etat text, motif text, facture_id uuid, numero text, avant_debut_contrat boolean,
  avoir_id uuid, numero_avoir text
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH bornes AS (
    SELECT date_trunc('month', p_mois)::date AS d, (date_trunc('month', p_mois) + interval '1 month')::date AS f
  ),
  s AS (
    SELECT se.*
      FROM public.seances se, bornes b
     WHERE se.praticien_id = auth.uid() AND se.statut = 'realisee' AND se.date >= b.d AND se.date < b.f
  ),
  liee AS (
    -- Facture vivante (non annulée) qui porte la séance, s'il y en a une.
    SELECT DISTINCT ON (l.seance_id) l.seance_id, f.id AS facture_id, f.numero, f.statut
      FROM public.lignes_facture l JOIN public.factures f ON f.id = l.facture_id
     WHERE l.seance_id IN (SELECT id FROM s) AND f.type = 'facture' AND f.statut <> 'annulee'
     ORDER BY l.seance_id, (f.statut = 'brouillon')
  ),
  creditee AS (
    -- Avoir émis qui crédite la ligne de la séance sur sa facture vivante (PR 9).
    SELECT DISTINCT ON (li.seance_id) li.seance_id, a.id AS avoir_id, a.numero AS numero_avoir
      FROM liee li
      JOIN public.lignes_facture lo ON lo.facture_id = li.facture_id AND lo.seance_id = li.seance_id
      JOIN public.lignes_facture la ON la.ligne_origine_id = lo.id
      JOIN public.factures a ON a.id = la.facture_id AND a.type = 'avoir' AND a.statut <> 'brouillon'
     ORDER BY li.seance_id, a.date_emission, a.numero
  )
  SELECT s.id, s.date, s.heure_debut, s.type, s.participant_id, s.contrat_id,
         CASE
           WHEN cr.avoir_id IS NOT NULL THEN 'creditee'
           WHEN li.statut IS NOT NULL AND li.statut <> 'brouillon' THEN 'facturee'
           WHEN li.statut = 'brouillon' THEN 'en_preparation'
           WHEN c.reglement <> 'facture'
                OR c.mode_facturation = 'forfait' OR (s.type = 'bilan_initial' AND c.id IS NULL)
                OR (s.type IN ('bilan', 'bilan_initial') AND NOT (coalesce(c.facturer_bilans, false) OR pr.bilans)) THEN 'non_facturable'
           ELSE 'a_facturer'
         END,
         CASE
           WHEN li.statut IS NOT NULL THEN NULL
           WHEN c.id IS NOT NULL AND c.reglement <> 'facture' THEN 'reglement_sans_facture'
           WHEN c.mode_facturation = 'forfait' THEN 'forfait'
           -- Bilan initial d'un prospect, avant tout contrat : rien à facturer, pas une anomalie.
           WHEN s.type = 'bilan_initial' AND c.id IS NULL THEN 'bilan_initial'
           WHEN s.type IN ('bilan', 'bilan_initial') AND NOT (coalesce(c.facturer_bilans, false) OR pr.bilans) THEN 'bilan_non_facture'
           WHEN c.id IS NULL THEN 'sans_contrat'
           WHEN c.statut NOT IN ('actif', 'termine', 'suspendu') THEN 'contrat_a_venir'
           -- Même règle que recalculer_brouillon_mois et la tâche du 1er : le contrat doit couvrir le MOIS
           -- (generer_brouillon_facture facture alors toutes les séances du mois, même avant son début).
           WHEN NOT EXISTS (SELECT 1 FROM bornes b
                             WHERE c.date_debut < b.f AND (c.duree_indeterminee OR (c.date_fin IS NOT NULL AND c.date_fin >= b.d)))
             THEN 'hors_periode_contrat'
           WHEN NOT EXISTS (SELECT 1 FROM public.tarifs_contrats t
                             WHERE t.contrat_id = c.id AND t.date_debut_validite <= s.date
                               AND (t.date_fin_validite IS NULL OR t.date_fin_validite >= s.date)) THEN 'sans_tarif'
           WHEN EXISTS (SELECT 1 FROM public.factures fm, bornes b
                         WHERE fm.contrat_id = c.id AND fm.periode = b.d AND fm.type = 'facture'
                           AND fm.statut NOT IN ('brouillon', 'annulee')) THEN 'mois_deja_facture'
           ELSE 'en_attente'
         END,
         li.facture_id, li.numero,
         coalesce(s.date < c.date_debut, false),
         cr.avoir_id, cr.numero_avoir
    FROM s
    LEFT JOIN liee li ON li.seance_id = s.id
    LEFT JOIN creditee cr ON cr.seance_id = s.id
    LEFT JOIN public.contrats c ON c.id = s.contrat_id
    -- Réglage « Facturer les bilans » du praticien connecté (20261201100000).
    CROSS JOIN (SELECT coalesce((SELECT facturer_bilans FROM public.praticiens WHERE id = auth.uid()), false) AS bilans) pr
   ORDER BY s.date, s.heure_debut, s.id;
$$;

REVOKE ALL ON FUNCTION public.suivi_facturation_seances(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suivi_facturation_seances(date) TO authenticated, service_role;

-- ---------- 4. effet immédiat d'un changement ----------
-- Brouillons du mois écoulé et du mois en cours du contrat (recalculer_brouillon_mois avale ses erreurs).
CREATE OR REPLACE FUNCTION public.reglement_change_brouillons()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_courant date := date_trunc('month', (now() AT TIME ZONE 'Europe/Paris')::date)::date;
BEGIN
  PERFORM public.recalculer_brouillon_mois(NEW.id, (v_courant - interval '1 month')::date);
  PERFORM public.recalculer_brouillon_mois(NEW.id, v_courant);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.reglement_change_brouillons() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS contrats_reglement_brouillons ON public.contrats;
CREATE TRIGGER contrats_reglement_brouillons
  AFTER UPDATE OF reglement ON public.contrats
  FOR EACH ROW WHEN (OLD.reglement IS DISTINCT FROM NEW.reglement)
  EXECUTE FUNCTION public.reglement_change_brouillons();

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contrats'
                   AND column_name = 'reglement' AND is_nullable = 'NO') THEN
    RAISE EXCEPTION 'Règlement : colonne contrats.reglement absente ou nullable';
  END IF;
  -- Données existantes intactes : rien n'est hors facture tant que personne ne l'a choisi.
  IF EXISTS (SELECT 1 FROM public.contrats WHERE reglement <> 'facture') THEN
    RAISE NOTICE 'Règlement : des contrats sont déjà sans facture (rejeu après usage)';
  END IF;

  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.generer_brouillon_facture(uuid, date)'::regprocedure;
  IF position('c.reglement <> ''facture''' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Règlement : generer_brouillon_facture ne tient pas compte du règlement';
  END IF;
  IF position('v_bilans AND s.type IN (''bilan'', ''bilan_initial'')' IN v_src) = 0
     OR position('beneficiaire_sap' IN v_src) > 0
     OR position('Frais de déplacement : ' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Règlement : generer_brouillon_facture a perdu une règle de 20261201100000';
  END IF;

  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.suivi_facturation_seances(date)'::regprocedure;
  IF position('reglement_sans_facture' IN v_src) = 0 OR position('creditee' IN v_src) = 0 OR position('auth.uid()' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Règlement : suivi_facturation_seances incomplet';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.suivi_facturation_seances(date)'::regprocedure) THEN
    RAISE EXCEPTION 'Règlement : suivi_facturation_seances doit rester SECURITY INVOKER (RLS de l''appelant)';
  END IF;
  IF has_function_privilege('anon', 'public.generer_brouillon_facture(uuid, date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.reglement_change_brouillons()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.reglement_change_brouillons()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Règlement : privilèges des fonctions incorrects';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'contrats_reglement_brouillons'
                   AND tgrelid = 'public.contrats'::regclass) THEN
    RAISE EXCEPTION 'Règlement : trigger de recalcul absent ou désactivé';
  END IF;
END
$controle$;
