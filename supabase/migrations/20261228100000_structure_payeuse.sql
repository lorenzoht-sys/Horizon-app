-- Une structure peut payer les séances d'une personne (2026-12-23).
--
-- Pourquoi : Pierre suit une personne pour une association qui le paie et reçoit la facture chaque mois. Le
-- payeur d'un contrat était le bénéficiaire ou un proche. Une structure s'ajoute, choisie contrat par contrat :
-- être rattaché à une structure ne la rend jamais payeuse. Plan : le contrat reste le seul accord de facturation.
--
--   1. structures : ce qui figure sur ses factures (raison sociale, SIRET, adresse, e-mail, délai, mentions) ;
--   2. contrats : payeur_type 'structure' et payeur_structure_id, une structure du même praticien ;
--   3. valider_facture : la facture est adressée à la structure, sans l'adresse privée du bénéficiaire ; un avoir
--      reprend le destinataire de sa facture (avant, celui du contrat du jour) ;
--   4. pas de crédit d'impôt, ni de facture visible dans l'espace du bénéficiaire, quand une structure paie ;
--   5. régime de TVA « exonere », déclaré par le praticien, jamais déduit d'un diplôme ou d'une prescription.
--
-- Colonnes ajoutées seulement, aucune donnée modifiée. Idempotente.

-- ---------- 1. fiche de facturation d'une structure ----------
ALTER TABLE public.structures
  ADD COLUMN IF NOT EXISTS raison_sociale text,
  ADD COLUMN IF NOT EXISTS siret text,
  ADD COLUMN IF NOT EXISTS facturation_rue text,
  ADD COLUMN IF NOT EXISTS facturation_code_postal text,
  ADD COLUMN IF NOT EXISTS facturation_ville text,
  ADD COLUMN IF NOT EXISTS facturation_email text,
  ADD COLUMN IF NOT EXISTS facturation_delai_jours integer,
  ADD COLUMN IF NOT EXISTS facturation_mentions text;

COMMENT ON COLUMN public.structures.facturation_mentions IS
  'Texte imprimé sur ses factures : bon de commande, convention, service. Aucune donnée de santé.';

ALTER TABLE public.structures DROP CONSTRAINT IF EXISTS structures_siret_forme;
ALTER TABLE public.structures ADD CONSTRAINT structures_siret_forme CHECK (siret IS NULL OR siret ~ '^[0-9]{14}$');
ALTER TABLE public.structures DROP CONSTRAINT IF EXISTS structures_facturation_email_format;
ALTER TABLE public.structures ADD CONSTRAINT structures_facturation_email_format
  CHECK (facturation_email IS NULL OR facturation_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');
ALTER TABLE public.structures DROP CONSTRAINT IF EXISTS structures_facturation_delai_valide;
ALTER TABLE public.structures ADD CONSTRAINT structures_facturation_delai_valide
  CHECK (facturation_delai_jours IS NULL OR facturation_delai_jours BETWEEN 0 AND 60);
ALTER TABLE public.structures DROP CONSTRAINT IF EXISTS structures_facturation_mentions_taille;
ALTER TABLE public.structures ADD CONSTRAINT structures_facturation_mentions_taille
  CHECK (facturation_mentions IS NULL OR char_length(facturation_mentions) <= 300);

-- ---------- 2. la structure payeuse du contrat ----------
-- Pas de ON DELETE : une structure qui paie un contrat ne se supprime pas (l'écran le dit).
ALTER TABLE public.contrats ADD COLUMN IF NOT EXISTS payeur_structure_id uuid;
ALTER TABLE public.contrats DROP CONSTRAINT IF EXISTS contrats_payeur_structure_id_fkey;
ALTER TABLE public.contrats ADD CONSTRAINT contrats_payeur_structure_id_fkey
  FOREIGN KEY (payeur_structure_id) REFERENCES public.structures(id);
CREATE INDEX IF NOT EXISTS contrats_payeur_structure_idx ON public.contrats (payeur_structure_id)
  WHERE payeur_structure_id IS NOT NULL;

ALTER TABLE public.contrats DROP CONSTRAINT IF EXISTS contrats_payeur_type_valide;
ALTER TABLE public.contrats ADD CONSTRAINT contrats_payeur_type_valide
  CHECK (payeur_type = ANY (ARRAY['beneficiaire'::text, 'proche'::text, 'structure'::text]));
ALTER TABLE public.contrats DROP CONSTRAINT IF EXISTS contrats_structure_payeuse_coherente;
ALTER TABLE public.contrats ADD CONSTRAINT contrats_structure_payeuse_coherente
  CHECK ((payeur_type = 'structure') = (payeur_structure_id IS NOT NULL));

-- La clé étrangère ne vérifie pas à qui est la structure. SECURITY DEFINER : la réponse ne dépend pas de ce que
-- l'appelant a le droit de lire. Nom après contrats_set_praticien : praticien_id est déjà posé à l'insertion.
CREATE OR REPLACE FUNCTION public.contrats_structure_payeuse()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $payeuse$
BEGIN
  IF NEW.payeur_structure_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.structures s
     WHERE s.id = NEW.payeur_structure_id
       AND s.praticien_id = coalesce(NEW.praticien_id,
             (SELECT pa.praticien_id FROM public.participants pa WHERE pa.id = NEW.participant_id))
  ) THEN
    RAISE EXCEPTION 'Structure payeuse introuvable';
  END IF;
  RETURN NEW;
END;
$payeuse$;
REVOKE ALL ON FUNCTION public.contrats_structure_payeuse() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS contrats_structure_payeuse ON public.contrats;
CREATE TRIGGER contrats_structure_payeuse
  BEFORE INSERT OR UPDATE OF payeur_structure_id, praticien_id, participant_id ON public.contrats
  FOR EACH ROW EXECUTE FUNCTION public.contrats_structure_payeuse();

-- ---------- 5. régime de TVA « exonéré » ----------
ALTER TABLE public.praticiens DROP CONSTRAINT IF EXISTS praticiens_regime_tva_valide;
ALTER TABLE public.praticiens ADD CONSTRAINT praticiens_regime_tva_valide
  CHECK (regime_tva IS NULL OR regime_tva = ANY (ARRAY['franchise_293B'::text, 'exonere'::text, 'assujetti'::text]));
ALTER TABLE public.praticiens DROP CONSTRAINT IF EXISTS praticiens_taux_tva_coherent;
ALTER TABLE public.praticiens ADD CONSTRAINT praticiens_taux_tva_coherent CHECK (
  (regime_tva = 'assujetti' AND taux_tva IS NOT NULL AND (taux_tva = 10 OR (taux_tva = 5.5 AND agrement_sap)))
  OR (regime_tva IN ('franchise_293B', 'exonere') AND (taux_tva IS NULL OR taux_tva = 0))
  OR (regime_tva IS NULL AND taux_tva IS NULL));

-- ---------- 3 et 4. fonctions (droits inchangés : CREATE OR REPLACE les garde) ----------
CREATE OR REPLACE FUNCTION public.contrat_eligible_credit_impot(p_contrat_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $eligible$
  SELECT coalesce(bool_or(
           c.eligible_credit_impot AND c.payeur_type <> 'structure' AND nullif(btrim(p.numero_sap), '') IS NOT NULL
         ), false)
  FROM public.contrats c
  LEFT JOIN public.participants pa ON pa.id = c.participant_id
  LEFT JOIN public.praticiens   p  ON p.id = coalesce(c.praticien_id, pa.praticien_id)
  WHERE c.id = p_contrat_id;
$eligible$;

CREATE OR REPLACE FUNCTION public.documents_du_beneficiaire(p_participant_id uuid)
 RETURNS TABLE(id uuid, type text, numero text, periode date, date_emission date, total numeric, statut text, pdf_path text, payeur_proche boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $documents$
  SELECT f.id, f.type, f.numero, f.periode, f.date_emission, f.total, f.statut, f.pdf_path,
         coalesce(f.snapshot_destinataire->>'role', '') = 'proche' AS payeur_proche
    FROM public.factures f
    JOIN public.praticiens p ON p.id = f.praticien_id
   WHERE f.participant_id = p_participant_id
     AND p.factures_visibles_beneficiaire
     AND f.statut <> 'brouillon'
     AND f.numero IS NOT NULL
     -- Facture d'une structure : un tarif convenu avec elle, jamais montré au bénéficiaire.
     AND coalesce(f.snapshot_destinataire->>'role', '') <> 'structure'
     AND (coalesce(f.snapshot_destinataire->>'role', '') <> 'proche' OR p.factures_proche_visibles)
   ORDER BY f.date_emission DESC, f.numero DESC;
$documents$;

CREATE OR REPLACE FUNCTION public.valider_facture(p_facture_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $valider$
DECLARE
  f          public.factures%ROWTYPE;
  p          public.praticiens%ROWTYPE;
  c          public.contrats%ROWTYPE;
  pa         public.participants%ROWTYPE;
  o          public.factures%ROWTYPE;
  st         public.structures%ROWTYPE;
  v_delai    integer;
  v_nb       integer;
  v_ht       numeric(12,2);
  v_taux     numeric(5,2);
  v_tva      numeric(12,2);
  v_total    numeric(12,2);
  v_date     date;
  v_numero   text;
  v_manque   text[] := ARRAY[]::text[];
  v_dest     jsonb;
  v_adresse_benef jsonb;
  v_eligible boolean;
  v_part_client numeric(12,2);
  v_part_urssaf numeric(12,2);
BEGIN
  SELECT * INTO f FROM public.factures WHERE id = p_facture_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Facture introuvable';
  END IF;

  IF auth.uid() IS DISTINCT FROM f.praticien_id
     AND coalesce(current_setting('role', true), 'none') NOT IN ('none', 'service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Accès refusé à cette facture';
  END IF;

  IF f.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'Facture % déjà validée (statut %)', f.numero, f.statut;
  END IF;

  SELECT count(*), coalesce(sum(montant), 0) INTO v_nb, v_ht
  FROM public.lignes_facture WHERE facture_id = f.id;
  IF v_nb = 0 THEN
    RAISE EXCEPTION 'Validation impossible : la facture n''a aucune ligne';
  END IF;

  SELECT * INTO p FROM public.praticiens WHERE id = f.praticien_id;
  SELECT * INTO c FROM public.contrats WHERE id = f.contrat_id;
  SELECT * INTO pa FROM public.participants WHERE id = f.participant_id;

  -- Profil d'émetteur complet ? (IBAN et pénalités restent facultatifs.)
  IF nullif(btrim(p.siret), '') IS NULL THEN v_manque := array_append(v_manque, 'siret'); END IF;
  IF nullif(btrim(p.nom), '') IS NULL THEN v_manque := array_append(v_manque, 'nom'); END IF;
  IF p.regime_tva IS NULL THEN v_manque := array_append(v_manque, 'regime_tva'); END IF;
  IF nullif(btrim(coalesce(p.facturation_adresse_rue, p.adresse_rue)), '') IS NULL
     OR nullif(btrim(coalesce(p.facturation_code_postal, p.adresse_code_postal)), '') IS NULL
     OR nullif(btrim(coalesce(p.facturation_ville, p.adresse_ville)), '') IS NULL THEN
    v_manque := array_append(v_manque, 'adresse');
  END IF;
  IF array_length(v_manque, 1) > 0 THEN
    RAISE EXCEPTION 'Profil de facturation incomplet : %', array_to_string(v_manque, ', ');
  END IF;

  v_delai := p.delai_paiement_jours;

  IF f.type = 'avoir' THEN
    -- Un avoir part chez celui qui a reçu la facture, même si le payeur du contrat a changé depuis.
    SELECT snapshot_destinataire INTO v_dest FROM public.factures WHERE id = f.facture_origine_id;
  ELSIF c.payeur_type = 'structure' THEN
    SELECT * INTO st FROM public.structures WHERE id = c.payeur_structure_id AND praticien_id = f.praticien_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Structure payeuse introuvable';
    END IF;
    IF nullif(btrim(st.facturation_rue), '') IS NULL OR nullif(btrim(st.facturation_code_postal), '') IS NULL
       OR nullif(btrim(st.facturation_ville), '') IS NULL THEN
      RAISE EXCEPTION 'Adresse de facturation de la structure incomplète : complétez sa fiche';
    END IF;
    v_delai := coalesce(st.facturation_delai_jours, v_delai);
    v_dest := jsonb_build_object(
      'role', 'structure',
      'nom', coalesce(nullif(btrim(st.raison_sociale), ''), st.nom),
      'siret', st.siret,
      'adresse', jsonb_build_object('rue', st.facturation_rue, 'code_postal', st.facturation_code_postal, 'ville', st.facturation_ville),
      'email', coalesce(st.facturation_email, st.contact_email),
      'mentions', nullif(btrim(st.facturation_mentions), ''),
      'eligible_credit_impot', false,
      'beneficiaire', jsonb_build_object('nom', pa.nom, 'prenom', pa.prenom));
  ELSE
    -- Adresse du bénéficiaire : mention légale, exigée même si un proche paie. Pas quand une
    -- structure paie : elle reçoit la facture, l'adresse privée du bénéficiaire ne la regarde pas.
    IF nullif(btrim(pa.adresse_rue), '') IS NULL THEN v_manque := array_append(v_manque, 'rue'); END IF;
    IF nullif(btrim(pa.adresse_code_postal), '') IS NULL THEN v_manque := array_append(v_manque, 'code postal'); END IF;
    IF nullif(btrim(pa.adresse_ville), '') IS NULL THEN v_manque := array_append(v_manque, 'ville'); END IF;
    IF array_length(v_manque, 1) > 0 THEN
      RAISE EXCEPTION 'Adresse du bénéficiaire incomplète (mention obligatoire) : %', array_to_string(v_manque, ', ');
    END IF;
    v_adresse_benef := jsonb_build_object('rue', pa.adresse_rue, 'code_postal', pa.adresse_code_postal, 'ville', pa.adresse_ville);

    -- Destinataire : le proche payeur s'il y en a un, sinon le bénéficiaire.
    IF c.payeur_type = 'proche' THEN
      v_dest := jsonb_build_object('role', 'proche', 'nom', c.payeur_nom,
                                   'adresse', c.payeur_adresse, 'email', c.payeur_email);
    ELSE
      v_dest := jsonb_build_object('role', 'beneficiaire', 'nom', pa.nom, 'prenom', pa.prenom,
                                   'adresse', v_adresse_benef, 'email', pa.email);
    END IF;
    v_dest := v_dest || jsonb_build_object('beneficiaire',
                jsonb_build_object('nom', pa.nom, 'prenom', pa.prenom, 'adresse', v_adresse_benef));

    -- Éligibilité au crédit d'impôt figée à l'émission : contrat coché ET n° SAP du praticien actif.
    v_eligible := public.contrat_eligible_credit_impot(c.id);
    v_dest := v_dest || jsonb_build_object('eligible_credit_impot', v_eligible);
  END IF;

  -- TVA : lignes en HT, TVA ajoutée sur le total HT (arrondie une fois). Un avoir reprend
  -- le taux de sa facture d'origine.
  IF f.type = 'avoir' THEN
    SELECT * INTO o FROM public.factures WHERE id = f.facture_origine_id FOR UPDATE;
    IF o.statut IN ('brouillon', 'annulee') THEN
      RAISE EXCEPTION 'L''avoir porte sur une facture % (statut %)', coalesce(o.numero, 'brouillon'), o.statut;
    END IF;
    v_taux := coalesce(o.taux_tva, 0);
  ELSE
    v_taux := CASE WHEN p.regime_tva = 'assujetti' THEN coalesce(p.taux_tva, 0) ELSE 0 END;
  END IF;
  v_tva := round(v_ht * v_taux / 100, 2);
  v_total := v_ht + v_tva;

  IF f.type = 'avoir' AND v_total > o.total THEN
    RAISE EXCEPTION 'L''avoir (% € TTC) dépasse la facture d''origine (% € TTC)', v_total, o.total;
  END IF;

  -- Répartition : classique = tout à la charge du client ; urssaf = la répartition posée sur
  -- le brouillon doit déjà être cohérente avec le total TTC recalculé.
  IF f.circuit = 'classique' THEN
    v_part_client := v_total; v_part_urssaf := 0;
  ELSE
    v_part_client := f.part_client; v_part_urssaf := f.part_urssaf;
    IF v_part_client + v_part_urssaf <> v_total THEN
      RAISE EXCEPTION 'Répartition client/URSSAF (% + %) différente du total (%)', v_part_client, v_part_urssaf, v_total;
    END IF;
  END IF;

  v_date := (now() AT TIME ZONE 'Europe/Paris')::date;
  PERFORM set_config('horizon.validation_facture', f.id::text, true);
  v_numero := public.attribuer_numero_facture(f.praticien_id, extract(year FROM v_date)::integer);

  UPDATE public.factures SET
    numero = v_numero,
    statut = 'validee',
    date_emission = v_date,
    echeance = v_date + v_delai,
    total_ht = v_ht, montant_tva = v_tva, taux_tva = v_taux, total = v_total,
    part_client = v_part_client, part_urssaf = v_part_urssaf,
    snapshot_emetteur = jsonb_build_object(
      'prenom', p.prenom, 'nom', p.nom, 'societe', p.societe, 'titre', p.titre,
      'siret', p.siret, 'numero_sap', p.numero_sap, 'numero_tva', p.numero_tva,
      'adresse', jsonb_build_object(
        'rue', coalesce(p.facturation_adresse_rue, p.adresse_rue),
        'code_postal', coalesce(p.facturation_code_postal, p.adresse_code_postal),
        'ville', coalesce(p.facturation_ville, p.adresse_ville)),
      'email', p.email, 'telephone', p.telephone,
      'regime_tva', p.regime_tva, 'taux_tva', v_taux,
      'delai_paiement_jours', v_delai, 'penalites_retard', p.penalites_retard,
      'iban', p.iban, 'agrement_sap', p.agrement_sap,
      'date_declaration_sap', p.date_declaration_sap, 'mode_intervention', p.mode_intervention,
      'adresse_intervention', p.adresse_intervention),
    snapshot_destinataire = v_dest
  WHERE id = f.id;
  PERFORM set_config('horizon.validation_facture', '', true);

  IF f.type = 'avoir' AND v_total = o.total THEN
    PERFORM set_config('horizon.annulation_facture', o.id::text, true);
    UPDATE public.factures SET statut = 'annulee' WHERE id = o.id;
    PERFORM set_config('horizon.annulation_facture', '', true);
  END IF;

  RETURN v_numero;
END;
$valider$;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'structures'
       AND column_name IN ('raison_sociale', 'siret', 'facturation_rue', 'facturation_code_postal', 'facturation_ville',
                           'facturation_email', 'facturation_delai_jours', 'facturation_mentions')) <> 8 THEN
    RAISE EXCEPTION 'Structure payeuse : colonnes de structures manquantes';
  END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conname IN ('contrats_payeur_structure_id_fkey',
       'contrats_structure_payeuse_coherente', 'contrats_payeur_type_valide', 'praticiens_taux_tva_coherent')) <> 4 THEN
    RAISE EXCEPTION 'Structure payeuse : contraintes manquantes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'contrats_structure_payeuse' AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'Structure payeuse : contrôle d''appartenance absent';
  END IF;
  IF has_function_privilege('anon', 'public.valider_facture(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.contrats_structure_payeuse()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Structure payeuse : fonction ouverte à anon';
  END IF;
  IF (SELECT prosrc FROM pg_proc WHERE oid = 'public.valider_facture(uuid)'::regprocedure) NOT LIKE '%''role'', ''structure''%'
     OR (SELECT prosrc FROM pg_proc WHERE oid = 'public.documents_du_beneficiaire(uuid)'::regprocedure) NOT LIKE '%<> ''structure''%' THEN
    RAISE EXCEPTION 'Structure payeuse : fonctions de facturation non à jour';
  END IF;
END
$controle$;
