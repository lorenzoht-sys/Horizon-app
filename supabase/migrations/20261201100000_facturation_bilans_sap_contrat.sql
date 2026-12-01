-- Retours vidéo de Pierre du 2026-12-01 (« Factures à valider », comparaison avec son logiciel de
-- facturation) : bilans non facturés, bénéficiaires SAP sans facture, séances sans contrat.
--
-- 1. FACTURER LES BILANS : réglage du praticien. Avant, un bilan n'était facturé que si
--    contrats.facturer_bilans valait true (20261008100000) ; la colonne n'avait AUCUN écran : les bilans
--    de Pierre (« les bilans, il faut les compter, ce n'est pas gratuit ») n'entraient dans aucune
--    facture, sans alerte (le suivi les classait « non facturable — voulu »). Nouveau :
--    praticiens.facturer_bilans (défaut false : aucun autre praticien ne change), modifiable dans
--    « Profil de facturation ». Un bilan est facturé si le contrat OU le praticien le demande, au tarif
--    d'une séance (inchangé). Le bilan initial suit la même règle (Pierre : tous les bilans se paient) ;
--    libellé « Bilan initial du … ». Changer le réglage recalcule les brouillons du mois écoulé et du
--    mois en cours (trigger praticiens_bilans_brouillons), comme l'ancien trigger SAP.
--
-- 2. BÉNÉFICIAIRES SAP : facturés comme les autres (décision de Lorenzo du 2026-12-01, qui remplace la
--    décision 3 du 2026-10-20). Tous les bénéficiaires de Pierre sont SAP sauf deux : avec l'exclusion,
--    cocher « SAP » vidait sa facturation. La garde est retirée de generer_brouillon_facture, le trigger
--    participants_sap_brouillons (qui supprimait les brouillons au passage en SAP) aussi. Circuit
--    inchangé (« classique », montant total au bénéficiaire) : la demande de paiement Urssaf (avance
--    immédiate) reste faite par le praticien hors Horizon (phase 3). Les mentions SAP du PDF existent déjà
--    (n° SAP du profil, crédit d'impôt du contrat). Production au 30/11 : 0 bénéficiaire SAP, donc aucun
--    brouillon ne change au déploiement.
--
-- 3. CONTRAT DES BILANS AUTOMATIQUES : les bilans posés par « Bilans automatiques » (SectionBilansAuto,
--    seances.bilan_auto = true) étaient insérés sans contrat_id, donc hors de toute facture, même réalisés
--    (cause du bilan non compté de Pierre). Trigger BEFORE INSERT seances_contrat_par_defaut, limité à
--    bilan_auto = true : si contrat_id est vide, il prend le contrat qui couvre la date (actif d'abord, puis
--    suspendu, puis terminé, le plus récent), sinon le contrat actif du bénéficiaire ; contrats du même
--    praticien seulement. Même règle que contratSuggere (src/lib/contratSeance.ts). Une séance ordinaire
--    n'est PAS concernée : « Nouvelle séance » propose « Aucun contrat (séance non facturée) », ce choix
--    explicite doit rester vide.
--
-- 4. REPRISE (écriture de données) : bilans automatiques existants sans contrat, rattachés seulement quand
--    UN SEUL contrat actif, suspendu ou terminé du bénéficiaire (même praticien) couvre leur date. Les
--    autres séances sans contrat restent signalées dans « Contrôle de la facturation » (lien Corriger).
--    Le trigger de recalcul (20261011100000) met à jour les brouillons concernés ; un mois déjà validé
--    n'est pas touché. Comptes affichés (NOTICE) et contrôlés.
--
-- 5. Suivi des séances (suivi_facturation_seances, dernière définition : 20261027100000, état « creditee »
--    conservé) : mêmes règles que ci-dessus. Plus de motif
--    « bénéficiaire SAP » ; bilan et bilan initial suivent le réglage ; un bilan initial sans contrat
--    (prospect) reste « non facturable ».
--
-- 6. GABARIT 3 du PDF (même charte que le 2) : en présentation détaillée, l'intitulé « Accompagnement en
--    activité physique adaptée — novembre 2026 : 4 séances » est imprimé au-dessus des lignes (modèle
--    de facture de Pierre). Les factures déjà émises gardent leur gabarit et se recomposent à l'octet.
--
-- Aucune table créée : pas de privilège de table à poser (règle du 2026-08-29). Fonctions des triggers
-- retirées à PUBLIC, anon et authenticated.

-- ---------- 1. réglage du praticien ----------
ALTER TABLE public.praticiens ADD COLUMN IF NOT EXISTS facturer_bilans boolean NOT NULL DEFAULT false;

-- ---------- 1 et 2. entonnoir des brouillons ----------
-- Corps repris À L'IDENTIQUE de 20261022100000 (dernière définition), sauf : garde SAP retirée,
-- v_bilans (contrat OU praticien), bilan initial facturable, libellé « Bilan initial du ».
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

-- ---------- 2. plus d'effet du passage en SAP ----------
DROP TRIGGER IF EXISTS participants_sap_brouillons ON public.participants;
DROP FUNCTION IF EXISTS public.participants_sap_brouillons();

-- ---------- 1. effet immédiat du réglage « Facturer les bilans » ----------
CREATE OR REPLACE FUNCTION public.praticiens_bilans_brouillons()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_courant date := date_trunc('month', (now() AT TIME ZONE 'Europe/Paris')::date)::date;
  v_contrat uuid;
BEGIN
  FOR v_contrat IN
    SELECT c.id FROM public.contrats c JOIN public.participants pa ON pa.id = c.participant_id
     WHERE coalesce(c.praticien_id, pa.praticien_id) = NEW.id
  LOOP
    PERFORM public.recalculer_brouillon_mois(v_contrat, (v_courant - interval '1 month')::date);
    PERFORM public.recalculer_brouillon_mois(v_contrat, v_courant);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.praticiens_bilans_brouillons() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS praticiens_bilans_brouillons ON public.praticiens;
CREATE TRIGGER praticiens_bilans_brouillons
  AFTER UPDATE OF facturer_bilans ON public.praticiens
  FOR EACH ROW WHEN (OLD.facturer_bilans IS DISTINCT FROM NEW.facturer_bilans)
  EXECUTE FUNCTION public.praticiens_bilans_brouillons();

-- ---------- 3. contrat d'un bilan automatique ----------
CREATE OR REPLACE FUNCTION public.seances_contrat_par_defaut()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.contrat_id IS NULL AND NEW.participant_id IS NOT NULL AND NEW.date IS NOT NULL THEN
    SELECT c.id INTO NEW.contrat_id
      FROM public.contrats c
     WHERE c.participant_id = NEW.participant_id
       AND (c.praticien_id IS NULL OR NEW.praticien_id IS NULL OR c.praticien_id = NEW.praticien_id)
       AND c.date_debut <= NEW.date
       AND (c.duree_indeterminee OR c.date_fin IS NULL OR c.date_fin >= NEW.date)
     ORDER BY CASE c.statut WHEN 'actif' THEN 0 WHEN 'suspendu' THEN 1 WHEN 'termine' THEN 2 ELSE 3 END,
              c.date_debut DESC, c.id
     LIMIT 1;
    IF NEW.contrat_id IS NULL THEN
      SELECT c.id INTO NEW.contrat_id
        FROM public.contrats c
       WHERE c.participant_id = NEW.participant_id AND c.statut = 'actif'
         AND (c.praticien_id IS NULL OR NEW.praticien_id IS NULL OR c.praticien_id = NEW.praticien_id)
       ORDER BY c.date_debut DESC, c.id
       LIMIT 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.seances_contrat_par_defaut() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS seances_contrat_par_defaut ON public.seances;
CREATE TRIGGER seances_contrat_par_defaut
  BEFORE INSERT ON public.seances
  FOR EACH ROW WHEN (NEW.contrat_id IS NULL AND NEW.bilan_auto)
  EXECUTE FUNCTION public.seances_contrat_par_defaut();

-- ---------- 4. reprise : bilans automatiques sans contrat, cas non ambigus seulement ----------
DO $reprise$
DECLARE
  v_avant integer;
  v_rattachees integer;
  v_apres integer;
BEGIN
  SELECT count(*) INTO v_avant FROM public.seances WHERE contrat_id IS NULL AND bilan_auto;

  WITH candidats AS (
    SELECT s.id AS seance_id, min(c.id::text)::uuid AS contrat_id
      FROM public.seances s
      JOIN public.contrats c
        ON c.participant_id = s.participant_id
       AND (c.praticien_id IS NULL OR s.praticien_id IS NULL OR c.praticien_id = s.praticien_id)
       AND c.statut IN ('actif', 'suspendu', 'termine')
       AND c.date_debut <= s.date
       AND (c.duree_indeterminee OR c.date_fin IS NULL OR c.date_fin >= s.date)
     WHERE s.contrat_id IS NULL AND s.bilan_auto
     GROUP BY s.id
    HAVING count(*) = 1
  )
  UPDATE public.seances s
     SET contrat_id = k.contrat_id
    FROM candidats k
   WHERE s.id = k.seance_id AND s.contrat_id IS NULL AND s.bilan_auto;
  GET DIAGNOSTICS v_rattachees = ROW_COUNT;

  SELECT count(*) INTO v_apres FROM public.seances WHERE contrat_id IS NULL AND bilan_auto;
  IF v_apres <> v_avant - v_rattachees THEN
    RAISE EXCEPTION 'Reprise des bilans automatiques sans contrat : compte incohérent (avant %, rattachées %, après %)',
      v_avant, v_rattachees, v_apres;
  END IF;
  RAISE NOTICE 'Bilans automatiques sans contrat : % avant, % rattachés, % restants (ambigus ou sans contrat couvrant)',
    v_avant, v_rattachees, v_apres;
END
$reprise$;

-- ---------- 5. suivi des séances ----------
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
           WHEN c.mode_facturation = 'forfait' OR (s.type = 'bilan_initial' AND c.id IS NULL)
                OR (s.type IN ('bilan', 'bilan_initial') AND NOT (coalesce(c.facturer_bilans, false) OR pr.bilans)) THEN 'non_facturable'
           ELSE 'a_facturer'
         END,
         CASE
           WHEN li.statut IS NOT NULL THEN NULL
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

-- ---------- 6. gabarit 3 ----------
ALTER TABLE public.factures DROP CONSTRAINT IF EXISTS factures_gabarit_valide;
ALTER TABLE public.factures ADD CONSTRAINT factures_gabarit_valide
  CHECK (gabarit IS NULL OR gabarit IN (1, 2, 3));

CREATE OR REPLACE FUNCTION public.factures_gabarit_fige()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.gabarit := 3;  -- 20261201100000 : intitulé au-dessus des lignes en présentation détaillée
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.factures_gabarit_fige() FROM PUBLIC, anon, authenticated;

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'praticiens' AND column_name = 'facturer_bilans'
                   AND is_nullable = 'NO' AND column_default = 'false') THEN
    RAISE EXCEPTION 'Bilans : colonne praticiens.facturer_bilans absente ou mal définie';
  END IF;

  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.generer_brouillon_facture(uuid, date)'::regprocedure;
  IF position('beneficiaire_sap' IN v_src) > 0 THEN
    RAISE EXCEPTION 'SAP : generer_brouillon_facture exclut encore les bénéficiaires SAP';
  END IF;
  IF position('v_bilans AND s.type IN (''bilan'', ''bilan_initial'')' IN v_src) = 0
     OR position('pr.facturer_bilans' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Bilans : generer_brouillon_facture n''a pas la règle contrat OU praticien';
  END IF;
  IF position('Frais de déplacement : ' IN v_src) = 0 OR position('1, t.tarif_seance, t.tarif_seance' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Bilans : generer_brouillon_facture a perdu la présentation de 20261022100000';
  END IF;
  IF has_function_privilege('anon', 'public.generer_brouillon_facture(uuid, date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.generer_brouillon_facture(uuid, date)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.generer_brouillon_facture(uuid, date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Bilans : privilèges de generer_brouillon_facture modifiés';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'participants_sap_brouillons') THEN
    RAISE EXCEPTION 'SAP : le trigger participants_sap_brouillons existe encore';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'praticiens_bilans_brouillons'
                   AND tgrelid = 'public.praticiens'::regclass AND tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'seances_contrat_par_defaut'
                   AND tgrelid = 'public.seances'::regclass AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'Triggers praticiens_bilans_brouillons ou seances_contrat_par_defaut absents ou désactivés';
  END IF;
  IF has_function_privilege('authenticated', 'public.praticiens_bilans_brouillons()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.praticiens_bilans_brouillons()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.seances_contrat_par_defaut()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.seances_contrat_par_defaut()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.factures_gabarit_fige()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Fonctions de trigger exécutables par anon ou authenticated';
  END IF;

  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.suivi_facturation_seances(date)'::regprocedure;
  IF position('beneficiaire_sap' IN v_src) > 0 OR position('auth.uid()' IN v_src) = 0 OR position('creditee' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Suivi des séances : règle SAP encore présente, filtre auth.uid() ou état creditee (20261027100000) absent';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.suivi_facturation_seances(date)'::regprocedure)
     OR has_function_privilege('anon', 'public.suivi_facturation_seances(date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.suivi_facturation_seances(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Suivi des séances : SECURITY INVOKER ou privilèges incorrects';
  END IF;

  IF position('NEW.gabarit := 3' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.factures_gabarit_fige()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Gabarit : factures_gabarit_fige ne pose pas le gabarit 3';
  END IF;
  IF EXISTS (SELECT 1 FROM public.factures WHERE statut = 'brouillon' AND gabarit IS NOT NULL) THEN
    RAISE EXCEPTION 'Gabarit : un brouillon porte un gabarit';
  END IF;
END
$controle$;
