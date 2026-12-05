-- Brouillon de facture modifiable à la main (demande de Pierre du 2026-12-05, transmise par Lorenzo).
--
-- Constat de Pierre : « tout est automatique, mais un peu trop ». Il veut VOIR chaque facture avant de la
-- valider, et pouvoir la CORRIGER (exemple : deux heures notées, une seule réellement faite). Jusqu'ici le
-- brouillon était le reflet automatique des séances (décision du 2026-10-09, 20261011100000) : on ne le
-- corrigeait qu'en éditant la séance ou le tarif. Ce chemin reste le premier ; on y ajoute la modification
-- directe des lignes d'un BROUILLON. Aucune règle de facture émise ne change : un brouillon n'a ni numéro ni
-- valeur légale ; dès la validation il est figé, et seul un avoir le corrige.
--
-- 1. factures.modifiee_le (NULL = brouillon automatique) : posé par modifier_brouillon_facture.
--    factures.empreinte_auto : empreinte des séances et tarifs qui auraient fait le brouillon automatique au
--    moment de la modification. factures.seances_changees_le : posé quand cette empreinte change ensuite
--    (séance ajoutée, annulée, déplacée, tarif corrigé…), pour l'alerte « des séances ont changé depuis votre
--    modification ». Les trois colonnes restent telles quelles après la validation (trace).
--
-- 2. empreinte_brouillon(contrat, mois, facture) : mêmes séances que generer_brouillon_facture (statut
--    réalisée, type séance ou bilan selon le réglage, hors séances déjà dans une autre facture vivante), avec
--    date, heure, durée, type et tarif appliqué ; pour un forfait, le montant du forfait.
--
-- 3. generer_brouillon_facture : corps repris À L'IDENTIQUE de 20261201130000 (dernière définition), plus un
--    seul bloc, placé après le règlement : un brouillon modifié à la main n'est PLUS recalculé (ni par les
--    triggers de séance et de tarif, ni par le cron du 1er, ni par un appel direct) ; seule l'alerte est
--    mise à jour. Un changement de règlement vers « sans facture » retire toujours le brouillon, modifié ou
--    non : il n'y a plus de facture Horizon pour ce contrat.
--
-- 4. modifier_brouillon_facture(facture, lignes, total attendu) : remplace les lignes du brouillon en une
--    transaction. Une ligne existante garde sa séance et son tarif (verrous de tarif et lien séance-facture
--    inchangés) ; une ligne nouvelle n'a pas de séance ; une ligne absente est supprimée (sa séance n'est
--    alors facturée nulle part ce mois-ci, comme le dit l'écran). Totaux HT, TVA et TTC recalculés comme
--    dans generer_brouillon_facture ; le total attendu (celui affiché) doit être exact, sinon refus.
--    SECURITY INVOKER : la RLS du praticien borne tout (policies factures_praticien, lignes_facture_praticien).
--
-- 5. retablir_brouillon_automatique(facture) : efface la modification et recalcule depuis les séances.
--
-- 6. Trigger seances_recalcul_brouillon_maj : la DURÉE déclenche aussi le recalcul (elle est imprimée dans le
--    libellé de la ligne depuis la PR 4 du 2026-10-21, mais une durée corrigée ne mettait pas le brouillon à
--    jour). C'est la correction « par la séance » de l'exemple de Pierre.
--
-- Aucune table créée (règle du 2026-08-29 : rien à révoquer côté tables). Fonctions retirées à PUBLIC et anon,
-- accordées à authenticated et service_role. Idempotent. Contrôle final en fin de fichier.

-- ---------- 1. colonnes ----------
ALTER TABLE public.factures ADD COLUMN IF NOT EXISTS modifiee_le timestamptz;
ALTER TABLE public.factures ADD COLUMN IF NOT EXISTS empreinte_auto text;
ALTER TABLE public.factures ADD COLUMN IF NOT EXISTS seances_changees_le timestamptz;

-- ---------- 2. empreinte des séances d'un brouillon ----------
CREATE OR REPLACE FUNCTION public.empreinte_brouillon(p_contrat_id uuid, p_periode date, p_facture_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH b AS (
    SELECT date_trunc('month', p_periode)::date AS d, (date_trunc('month', p_periode) + interval '1 month')::date AS f
  ),
  ctr AS (
    SELECT c.id, c.mode_facturation, c.montant_forfait,
           (c.facturer_bilans OR coalesce(pr.facturer_bilans, false)) AS bilans
      FROM public.contrats c
      JOIN public.participants pa ON pa.id = c.participant_id
      LEFT JOIN public.praticiens pr ON pr.id = coalesce(c.praticien_id, pa.praticien_id)
     WHERE c.id = p_contrat_id
  )
  SELECT md5(
    coalesce((SELECT mode_facturation || '|' || coalesce(montant_forfait::text, '') FROM ctr), '') || '#' ||
    coalesce((
      SELECT string_agg(concat_ws('|', s.id, s.date, s.heure_debut, s.duree_minutes, s.type, t.id, t.tarif_seance, t.frais_deplacement),
                        ';' ORDER BY s.date, s.heure_debut, s.id)
        FROM ctr c CROSS JOIN b
        JOIN public.seances s ON s.contrat_id = c.id
        LEFT JOIN LATERAL (
          SELECT tc.id, tc.tarif_seance, tc.frais_deplacement FROM public.tarifs_contrats tc
           WHERE tc.contrat_id = c.id AND tc.date_debut_validite <= s.date
             AND (tc.date_fin_validite IS NULL OR tc.date_fin_validite >= s.date)
           ORDER BY tc.date_debut_validite DESC LIMIT 1
        ) t ON true
       WHERE c.mode_facturation <> 'forfait'
         AND (s.type = 'seance' OR (c.bilans AND s.type IN ('bilan', 'bilan_initial')))
         AND s.statut = 'realisee' AND s.date >= b.d AND s.date < b.f
         AND NOT EXISTS (
           SELECT 1 FROM public.lignes_facture l JOIN public.factures f2 ON f2.id = l.facture_id
            WHERE l.seance_id = s.id AND f2.type = 'facture' AND f2.statut <> 'annulee'
              AND f2.id IS DISTINCT FROM p_facture_id)
    ), ''))
$$;

REVOKE ALL ON FUNCTION public.empreinte_brouillon(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.empreinte_brouillon(uuid, date, uuid) TO authenticated, service_role;

-- ---------- 3. entonnoir des brouillons ----------
-- Corps repris À L'IDENTIQUE de 20261201130000 (dernière définition), plus le bloc « modifié à la main ».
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

-- ---------- 4. modification des lignes d'un brouillon ----------
CREATE OR REPLACE FUNCTION public.modifier_brouillon_facture(p_facture_id uuid, p_lignes jsonb, p_total_attendu numeric)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  f       public.factures%ROWTYPE;
  l       jsonb;
  v_ids   uuid[] := '{}';
  v_id    uuid;
  v_lib   text;
  v_q     numeric;
  v_p     numeric;
  v_rang  integer := 0;
  v_ht    numeric(12,2);
  v_taux  numeric(5,2);
  v_tva   numeric(12,2);
BEGIN
  SELECT * INTO f FROM public.factures WHERE id = p_facture_id FOR UPDATE;
  -- Même message pour « absente » et « d'un autre praticien » : rien à apprendre en essayant des identifiants.
  IF NOT FOUND OR f.praticien_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Facture introuvable';
  END IF;
  IF f.type <> 'facture' OR f.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'Cette facture est déjà validée : elle ne se modifie plus, un avoir permet de la corriger';
  END IF;
  IF p_lignes IS NULL OR jsonb_typeof(p_lignes) <> 'array' OR jsonb_array_length(p_lignes) = 0 THEN
    RAISE EXCEPTION 'La facture doit garder au moins une ligne';
  END IF;
  IF jsonb_array_length(p_lignes) > 200 THEN
    RAISE EXCEPTION 'Trop de lignes (200 au plus)';
  END IF;

  FOR l IN SELECT value FROM jsonb_array_elements(p_lignes) LOOP
    v_rang := v_rang + 1;
    IF jsonb_typeof(l) <> 'object' THEN
      RAISE EXCEPTION 'Ligne % illisible', v_rang;
    END IF;
    v_lib := btrim(coalesce(l->>'libelle', ''));
    IF v_lib = '' THEN
      RAISE EXCEPTION 'Ligne % : le libellé est obligatoire', v_rang;
    END IF;
    IF length(v_lib) > 300 THEN
      RAISE EXCEPTION 'Ligne % : libellé trop long (300 caractères au plus)', v_rang;
    END IF;
    BEGIN
      v_q := (l->>'quantite')::numeric;
      v_p := (l->>'prix_unitaire')::numeric;
      v_id := nullif(l->>'id', '')::uuid;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Ligne % : quantité, prix ou identifiant illisible', v_rang;
    END;
    IF v_q IS NULL OR v_q <= 0 OR v_q > 9999 OR v_q <> round(v_q, 2) THEN
      RAISE EXCEPTION 'Ligne % : quantité invalide (supérieure à 0, deux décimales au plus)', v_rang;
    END IF;
    IF v_p IS NULL OR v_p < 0 OR v_p > 99999 OR v_p <> round(v_p, 2) THEN
      RAISE EXCEPTION 'Ligne % : prix unitaire invalide (positif, au centime)', v_rang;
    END IF;

    IF v_id IS NOT NULL THEN
      IF v_id = ANY (v_ids) THEN
        RAISE EXCEPTION 'Ligne % en double', v_rang;
      END IF;
      -- Une ligne existante garde sa séance et son tarif : seuls libellé, quantité et prix changent.
      UPDATE public.lignes_facture
         SET libelle = v_lib, quantite = v_q, prix_unitaire = v_p, montant = round(v_q * v_p, 2)
       WHERE id = v_id AND facture_id = f.id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Ligne % inconnue : rechargez la facture', v_rang;
      END IF;
    ELSE
      INSERT INTO public.lignes_facture (facture_id, libelle, quantite, prix_unitaire, montant)
      VALUES (f.id, v_lib, v_q, v_p, round(v_q * v_p, 2))
      RETURNING id INTO v_id;
    END IF;
    v_ids := v_ids || v_id;
  END LOOP;

  DELETE FROM public.lignes_facture WHERE facture_id = f.id AND NOT (id = ANY (v_ids));

  -- Mêmes totaux que generer_brouillon_facture : lignes en HT, TVA du régime courant sur le total HT
  -- (recalculée à la validation avec le régime d'alors).
  SELECT coalesce(sum(montant), 0) INTO v_ht FROM public.lignes_facture WHERE facture_id = f.id;
  SELECT CASE WHEN regime_tva = 'assujetti' THEN coalesce(taux_tva, 0) ELSE 0 END INTO v_taux
    FROM public.praticiens WHERE id = f.praticien_id;
  v_tva := round(v_ht * coalesce(v_taux, 0) / 100, 2);
  IF p_total_attendu IS NULL OR round(p_total_attendu, 2) <> v_ht + v_tva THEN
    RAISE EXCEPTION 'Le total recalculé (% €) diffère du total affiché (% €) : rechargez la facture', v_ht + v_tva, p_total_attendu;
  END IF;

  UPDATE public.factures
     SET total_ht = v_ht, montant_tva = v_tva, total = v_ht + v_tva, part_client = v_ht + v_tva, part_urssaf = 0,
         modifiee_le = now(), seances_changees_le = NULL,
         empreinte_auto = public.empreinte_brouillon(f.contrat_id, f.periode, f.id)
   WHERE id = f.id;

  RETURN jsonb_build_object('total_ht', v_ht, 'montant_tva', v_tva, 'total', v_ht + v_tva);
END;
$$;

REVOKE ALL ON FUNCTION public.modifier_brouillon_facture(uuid, jsonb, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.modifier_brouillon_facture(uuid, jsonb, numeric) TO authenticated, service_role;

-- ---------- 5. retour au calcul automatique ----------
CREATE OR REPLACE FUNCTION public.retablir_brouillon_automatique(p_facture_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  f public.factures%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.factures WHERE id = p_facture_id FOR UPDATE;
  IF NOT FOUND OR f.praticien_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Facture introuvable';
  END IF;
  IF f.type <> 'facture' OR f.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'Cette facture est déjà validée : elle ne se modifie plus, un avoir permet de la corriger';
  END IF;
  UPDATE public.factures SET modifiee_le = NULL, empreinte_auto = NULL, seances_changees_le = NULL WHERE id = f.id;
  -- Une erreur (séance sans tarif…) annule toute la fonction : la modification est alors conservée.
  -- NULL si plus aucune séance n'est à facturer : le brouillon a été retiré.
  RETURN public.generer_brouillon_facture(f.contrat_id, f.periode);
END;
$$;

REVOKE ALL ON FUNCTION public.retablir_brouillon_automatique(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retablir_brouillon_automatique(uuid) TO authenticated, service_role;

-- ---------- 6. la durée d'une séance réalisée met aussi le brouillon à jour ----------
-- Définition de 20261011100000 (seule définition), plus duree_minutes.
DROP TRIGGER IF EXISTS seances_recalcul_brouillon_maj ON public.seances;
CREATE TRIGGER seances_recalcul_brouillon_maj
  AFTER UPDATE OF statut, date, heure_debut, contrat_id, type, duree_minutes ON public.seances
  FOR EACH ROW
  WHEN ((OLD.statut = 'realisee' OR NEW.statut = 'realisee')
        AND (OLD.statut IS DISTINCT FROM NEW.statut OR OLD.date IS DISTINCT FROM NEW.date
             OR OLD.heure_debut IS DISTINCT FROM NEW.heure_debut
             OR OLD.contrat_id IS DISTINCT FROM NEW.contrat_id OR OLD.type IS DISTINCT FROM NEW.type
             OR OLD.duree_minutes IS DISTINCT FROM NEW.duree_minutes))
  EXECUTE FUNCTION public.seances_recalcul_brouillon();

-- ---------- contrôle final ----------
DO $controle$
DECLARE v_src text;
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'factures'
        AND column_name IN ('modifiee_le', 'empreinte_auto', 'seances_changees_le')) <> 3 THEN
    RAISE EXCEPTION 'Brouillon modifiable : colonnes de factures absentes';
  END IF;

  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public.generer_brouillon_facture(uuid, date)'::regprocedure;
  IF position('v_existant.modifiee_le IS NOT NULL' IN v_src) = 0 OR position('empreinte_brouillon' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Brouillon modifiable : generer_brouillon_facture recalculerait un brouillon modifié à la main';
  END IF;
  -- Règles des définitions précédentes toujours là (20261201100000 et 20261201130000).
  IF position('c.reglement <> ''facture''' IN v_src) = 0
     OR position('v_bilans AND s.type IN (''bilan'', ''bilan_initial'')' IN v_src) = 0
     OR position('beneficiaire_sap' IN v_src) > 0
     OR position('Frais de déplacement : ' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Brouillon modifiable : generer_brouillon_facture a perdu une règle précédente';
  END IF;
  -- Le règlement passe AVANT la garde : un contrat devenu « sans facture » perd aussi un brouillon modifié.
  IF position('c.reglement <> ''facture''' IN v_src) > position('v_existant.modifiee_le IS NOT NULL' IN v_src) THEN
    RAISE EXCEPTION 'Brouillon modifiable : la garde doit suivre le contrôle du règlement';
  END IF;

  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.modifier_brouillon_facture(uuid, jsonb, numeric)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.retablir_brouillon_automatique(uuid)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.empreinte_brouillon(uuid, date, uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'Brouillon modifiable : les fonctions doivent rester SECURITY INVOKER (RLS du praticien)';
  END IF;
  IF has_function_privilege('anon', 'public.modifier_brouillon_facture(uuid, jsonb, numeric)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.retablir_brouillon_automatique(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.empreinte_brouillon(uuid, date, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.modifier_brouillon_facture(uuid, jsonb, numeric)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.retablir_brouillon_automatique(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Brouillon modifiable : privilèges des fonctions incorrects';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'seances_recalcul_brouillon_maj'
       AND tgrelid = 'public.seances'::regclass AND pg_get_triggerdef(oid) LIKE '%duree_minutes%') THEN
    RAISE EXCEPTION 'Brouillon modifiable : la durée d''une séance ne met pas le brouillon à jour';
  END IF;
  -- Données existantes intactes : aucun brouillon n'est « modifié à la main » au déploiement.
  IF EXISTS (SELECT 1 FROM public.factures WHERE modifiee_le IS NOT NULL) THEN
    RAISE NOTICE 'Brouillon modifiable : des brouillons sont déjà modifiés à la main (rejeu après usage)';
  END IF;
END
$controle$;
