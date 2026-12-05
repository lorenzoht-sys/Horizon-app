-- Brouillon de facture supprimable (retour de Pierre du 2026-12-05, après la PR #265).
--
-- Cas réel : un brouillon de novembre est apparu alors que la prestation avait déjà été facturée le mois
-- précédent dans son autre logiciel. Il pouvait retirer les lignes une à une (#265), pas le brouillon.
--
-- Pourquoi pas un simple DELETE : le brouillon se reconstruit tout seul (triggers de séance et de tarif,
-- cron du 1er, réglages « Facturer les bilans » et règlement) tant que des séances réalisées du mois ne sont
-- dans aucune facture. Supprimé, il reviendrait à la première séance touchée. On le garde donc, marqué :
--
-- 1. factures.ecartee_le (NULL = brouillon actif) : posé par supprimer_brouillon_facture. La ligne reste,
--    avec ses lignes : ses séances sont donc « dans une facture vivante » et aucune autre facture ne les
--    reprend ; l'index d'unicité (contrat, mois) empêche qu'un second brouillon se crée.
-- 2. generer_brouillon_facture : corps repris À L'IDENTIQUE de 20261205100000, plus un bloc après le
--    règlement : un brouillon supprimé n'est jamais recalculé et la fonction renvoie NULL (« pas de facture
--    ce mois-ci » pour le cron, la notification et « Refaire la facture »). Un règlement passé « sans
--    facture » retire toujours la ligne.
-- 3. Trigger factures_brouillon_supprime : un brouillon supprimé ne se valide pas (garde portée par la
--    donnée, comme factures_validation_apres_le_mois : valider_facture n'est pas redéfinie).
-- 4. restaurer_brouillon_facture : efface la suppression puis recalcule (ou garde la modification à la
--    main de #265 si elle existe).
-- Les factures ÉMISES ne changent pas : toujours ni suppression ni modification, correction par avoir
-- (factures_inalterables, 20261006100300).
--
-- Une colonne nullable, aucune table : migration additive, rejouée telle quelle par la répétition du
-- transfert HDS. Fonctions SECURITY INVOKER (RLS du praticien), retirées à PUBLIC et anon. Idempotent.

-- ---------- 1. colonne ----------
ALTER TABLE public.factures ADD COLUMN IF NOT EXISTS ecartee_le timestamptz;

-- ---------- 2. entonnoir des brouillons ----------
-- Corps repris À L'IDENTIQUE de 20261205100000 (dernière définition), plus le bloc « supprimé ».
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

  -- Brouillon supprimé par le praticien (20261205110000) : il ne revient pas, n'est pas recalculé.
  IF v_id IS NOT NULL AND v_existant.ecartee_le IS NOT NULL THEN
    RETURN NULL;
  END IF;

  -- Brouillon modifié à la main (20261205100000) : la modification du praticien prime ; on ne recalcule plus.
  -- Seule l'alerte suit : si les séances ou tarifs du mois ne sont plus ceux du moment de la modification,
  -- seances_changees_le est posé (et retiré s'ils redeviennent identiques).
  IF v_id IS NOT NULL AND v_existant.modifiee_le IS NOT NULL THEN
    IF public.empreinte_brouillon(c.id, v_debut, v_id) IS DISTINCT FROM v_existant.empreinte_auto THEN
      IF v_existant.seances_changees_le IS NULL THEN
        UPDATE public.factures SET seances_changees_le = now() WHERE id = v_id;
      END IF;
    ELSIF v_existant.seances_changees_le IS NOT NULL THEN
      UPDATE public.factures SET seances_changees_le = NULL WHERE id = v_id;
    END IF;
    RETURN v_id;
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

-- ---------- 3. un brouillon supprimé ne se valide pas ----------
CREATE OR REPLACE FUNCTION public.factures_brouillon_supprime()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.ecartee_le IS NOT NULL AND NEW.ecartee_le IS NOT NULL AND NEW.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'Ce brouillon a été supprimé : rétablissez-le avant de le valider';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.factures_brouillon_supprime() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS factures_brouillon_supprime ON public.factures;
CREATE TRIGGER factures_brouillon_supprime BEFORE UPDATE ON public.factures
  FOR EACH ROW WHEN (OLD.ecartee_le IS NOT NULL)
  EXECUTE FUNCTION public.factures_brouillon_supprime();

-- ---------- 4. supprimer, rétablir ----------
CREATE OR REPLACE FUNCTION public.supprimer_brouillon_facture(p_facture_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  f public.factures%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.factures WHERE id = p_facture_id FOR UPDATE;
  IF NOT FOUND OR f.praticien_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Facture introuvable';
  END IF;
  IF f.type <> 'facture' OR f.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'Cette facture est déjà émise : elle ne se supprime pas, un avoir permet de l''annuler';
  END IF;
  UPDATE public.factures SET ecartee_le = coalesce(ecartee_le, now()) WHERE id = f.id;
END;
$$;
REVOKE ALL ON FUNCTION public.supprimer_brouillon_facture(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supprimer_brouillon_facture(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.restaurer_brouillon_facture(p_facture_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  f public.factures%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.factures WHERE id = p_facture_id FOR UPDATE;
  IF NOT FOUND OR f.praticien_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Facture introuvable';
  END IF;
  IF f.type <> 'facture' OR f.statut <> 'brouillon' OR f.ecartee_le IS NULL THEN
    RAISE EXCEPTION 'Ce brouillon n''est pas supprimé';
  END IF;
  UPDATE public.factures SET ecartee_le = NULL WHERE id = f.id;
  -- Recalcul depuis les séances du moment (ou alerte seulement, si le brouillon avait été modifié à la
  -- main). NULL si plus aucune séance n'est à facturer : le brouillon est alors retiré.
  RETURN public.generer_brouillon_facture(f.contrat_id, f.periode);
END;
$$;
REVOKE ALL ON FUNCTION public.restaurer_brouillon_facture(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restaurer_brouillon_facture(uuid) TO authenticated, service_role;

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'factures'
                   AND column_name = 'ecartee_le') THEN
    RAISE EXCEPTION 'Brouillon supprimable : colonne factures.ecartee_le absente';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.generer_brouillon_facture(uuid, date)'::regprocedure;
  IF position('v_existant.ecartee_le IS NOT NULL' IN v_src) = 0
     OR position('v_existant.modifiee_le IS NOT NULL' IN v_src) = 0
     OR position('c.reglement <> ''facture''' IN v_src) = 0
     OR position('v_bilans AND s.type IN (''bilan'', ''bilan_initial'')' IN v_src) = 0
     OR position('Frais de déplacement : ' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Brouillon supprimable : generer_brouillon_facture a perdu une règle';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'factures_brouillon_supprime'
                   AND tgrelid = 'public.factures'::regclass) THEN
    RAISE EXCEPTION 'Brouillon supprimable : garde de validation absente';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.supprimer_brouillon_facture(uuid)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.restaurer_brouillon_facture(uuid)'::regprocedure)
     OR has_function_privilege('anon', 'public.supprimer_brouillon_facture(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.restaurer_brouillon_facture(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.factures_brouillon_supprime()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.supprimer_brouillon_facture(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Brouillon supprimable : privilèges des fonctions incorrects';
  END IF;
END
$controle$;
