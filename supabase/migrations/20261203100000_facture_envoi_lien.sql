-- Envoi des factures par lien plutôt qu'en pièce jointe (décision de Lorenzo du 2026-11-18).
--
-- Pourquoi : le PDF d'une facture ne doit plus sortir de l'environnement d'hébergement (bientôt HDS), quelle
-- que soit la qualification juridique d'une facture. L'e-mail devient une notification neutre (numéro,
-- période, montant, échéance) avec un lien personnel vers une page d'Horizon qui sert le PDF.
--
-- Le lien porte un jeton aléatoire de 256 bits ; la base n'en garde que l'empreinte SHA-256 (un accès en
-- lecture à la table ne permet pas de reconstituer un lien). Il vaut pour UN envoi réussi, jusqu'à
-- lien_expire_le (30 jours, fixé par facturation-envoi) ; « Renvoyer » crée un nouvel envoi, donc un nouveau
-- lien. Le journal reste inaltérable (trigger envois_factures_inalterables) : un lien ne se prolonge pas.
--
-- Choix minimal (décision du 2026-12-01 : n'ajouter que l'essentiel avant la migration HDS) : deux colonnes
-- sur le journal qui existe déjà, ni table, ni fonction, ni secret de plus. La lecture du lien se fait par
-- l'Edge Function facture-lien avec service_role ; aucun droit n'est ouvert à anon.
--
-- Données existantes : aucune n'est réécrite (envois antérieurs : pas de lien, colonnes NULL). Idempotent.

ALTER TABLE public.envois_factures ADD COLUMN IF NOT EXISTS jeton_hash text;
ALTER TABLE public.envois_factures ADD COLUMN IF NOT EXISTS lien_expire_le timestamptz;

ALTER TABLE public.envois_factures DROP CONSTRAINT IF EXISTS envois_factures_lien_coherent;
-- Chaque terme est écrit pour ne jamais valoir NULL : un CHECK qui vaut NULL est accepté (première version,
-- appliquée sur staging le 2026-12-03, attrapée par la CI : une date sans empreinte passait).
ALTER TABLE public.envois_factures ADD CONSTRAINT envois_factures_lien_coherent CHECK (
  (jeton_hash IS NULL AND lien_expire_le IS NULL)
  OR (jeton_hash IS NOT NULL AND jeton_hash ~ '^[0-9a-f]{64}$' AND lien_expire_le IS NOT NULL AND resultat = 'envoye')
);

CREATE UNIQUE INDEX IF NOT EXISTS envois_factures_jeton_hash_idx
  ON public.envois_factures (jeton_hash) WHERE jeton_hash IS NOT NULL;

-- ---------- contrôle final ----------
DO $controle$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'envois_factures'
        AND column_name IN ('jeton_hash', 'lien_expire_le')) <> 2 THEN
    RAISE EXCEPTION 'Envoi par lien : colonnes jeton_hash / lien_expire_le absentes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'envois_factures_lien_coherent'
                 AND conrelid = 'public.envois_factures'::regclass
                 AND pg_get_constraintdef(oid) LIKE '%jeton_hash IS NOT NULL%') THEN
    RAISE EXCEPTION 'Envoi par lien : contrainte envois_factures_lien_coherent absente ou dans sa première version';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'envois_factures_jeton_hash_idx') THEN
    RAISE EXCEPTION 'Envoi par lien : index unique des empreintes absent';
  END IF;
  -- Le lien ne doit être lisible que par service_role (Edge Function facture-lien) : jamais par anon.
  IF has_table_privilege('anon', 'public.envois_factures', 'SELECT') THEN
    RAISE EXCEPTION 'Envoi par lien : anon ne doit pas lire envois_factures';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O'
                 AND tgname = 'envois_factures_inalterables' AND tgrelid = 'public.envois_factures'::regclass) THEN
    RAISE EXCEPTION 'Envoi par lien : journal des envois plus inaltérable';
  END IF;
END
$controle$;
