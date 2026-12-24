# Facturation — fondations des données (étape 1)

Migrations `20261006100000` à `20261006100400`, tests `tests/db/facturation.spec.ts`.
Aucune route `/api`, aucune interface : uniquement la base et ses garanties.

## Décisions de cadrage

- Le payeur est le bénéficiaire, un proche, ou une structure depuis le 2026-12-23 (voir « Une structure paie »).
- **Un contrat peut être réglé sans facture Horizon** (2026-12-01, voir « Règlement d'un contrat »).
- Seules les séances au statut `realisee` sont facturées. Annulées, reportées, planifiées :
  jamais. Pas de statut « absent », pas de règle d'annulation.
- **Les bilans se facturent selon le réglage du praticien ou du contrat** (voir « Bilans » plus bas) : par
  défaut non.
- **Les bénéficiaires SAP sont facturés comme les autres** (2026-12-01, voir « Bénéficiaires SAP »).
- Chaque praticien émet en son nom, avec sa propre numérotation.
- Une facture émise ne se corrige que par un avoir.

## Modèle

```mermaid
erDiagram
    PRATICIENS ||--o{ FACTURES : "émet (RESTRICT)"
    PRATICIENS ||--o{ COMPTEURS_FACTURE : "un compteur par année"
    PARTICIPANTS ||--o{ CONTRATS : ""
    CONTRATS ||--o{ TARIFS_CONTRATS : "versions datées"
    CONTRATS ||--o{ FACTURES : "contrat_id (RESTRICT)"
    PARTICIPANTS ||--o{ FACTURES : "participant_id (RESTRICT)"
    FACTURES ||--o{ LIGNES_FACTURE : "CASCADE (brouillon seulement)"
    FACTURES ||--o{ PAIEMENTS : "RESTRICT"
    FACTURES |o--o{ FACTURES : "facture_origine_id (avoir)"
    SEANCES |o--o{ LIGNES_FACTURE : "seance_id (SET NULL)"
    TARIFS_CONTRATS |o--o{ LIGNES_FACTURE : "tarif_contrat_id (SET NULL)"

    PRATICIENS {
        text facturation_adresse_rue
        text regime_tva "franchise_293B | assujetti"
        numeric taux_tva "5,5 (avec agrément) ou 10 si assujetti"
        bool agrement_sap "défaut false, requis pour 5,5"
        date date_declaration_sap "mention SAP, facultatif"
        text mode_intervention "prestataire | mandataire, facultatif"
        text adresse_intervention "mention SAP, facultatif"
        bool facturer_bilans "défaut false, voir Bilans"
        int delai_paiement_jours "défaut 30, 0 à 60"
        text penalites_retard
        text iban "normalisé"
    }
    CONTRATS {
        text mode_facturation "seance | forfait"
        bool facturer_bilans "défaut false, sans écran, voir Bilans"
        bool eligible_credit_impot "défaut false, voir Crédit d'impôt"
        numeric montant_forfait "requis si forfait"
        text payeur_type "beneficiaire | proche | structure"
        text payeur_nom "requis si proche"
        text payeur_adresse "requis si proche"
        text payeur_email "requis si proche"
        text reglement "facture | releve_structure | cesu_declaratif | facture_externe"
    }
    FACTURES {
        uuid id PK
        text numero "NULL tant que brouillon, AAAA-NNNN"
        uuid praticien_id FK
        uuid contrat_id FK
        uuid participant_id FK
        date periode "1er du mois"
        text type "facture | avoir"
        uuid facture_origine_id FK
        text statut "brouillon|validee|envoyee|payee|en_retard|annulee"
        text circuit "classique | urssaf"
        numeric total_ht "somme des lignes (HT)"
        numeric montant_tva "TVA ajoutée sur le total HT"
        numeric taux_tva "figé à la validation"
        numeric total "TTC = total_ht + montant_tva"
        numeric part_client
        numeric part_urssaf
        date date_emission
        date echeance
        jsonb snapshot_emetteur
        jsonb snapshot_destinataire
        text pdf_path
    }
    LIGNES_FACTURE {
        uuid id PK
        uuid facture_id FK
        uuid seance_id FK
        uuid tarif_contrat_id FK "ajout : version de tarif utilisée"
        text libelle
        numeric quantite
        numeric prix_unitaire "HT"
        numeric montant "HT"
    }
    PAIEMENTS {
        uuid id PK
        uuid facture_id FK
        date date
        numeric montant "non nul ; négatif = correction"
        text moyen "virement|cheque|especes|carte|prelevement|autre"
        text source "manuel | urssaf"
    }
    COMPTEURS_FACTURE {
        uuid praticien_id PK
        int annee PK
        int dernier_numero
    }
```

## Cycle de vie d'une facture

1. `generer_brouillon_facture(contrat, mois)` crée ou recalcule le brouillon.
2. `valider_facture(id)` : seul chemin hors du brouillon. Vérifie le profil du
   praticien (SIRET, nom, régime de TVA, adresse) **et l'adresse du bénéficiaire** (rue, code
   postal, ville : mention légale, exigée même quand un proche paie ; IBAN et pénalités
   restent facultatifs), fige émetteur et destinataire
   (snapshots), recalcule le total, attribue le numéro, pose date d'émission et
   échéance, statut `validee`.
3. Ensuite, seuls `statut` et `pdf_path` changent, et des paiements s'ajoutent. Un
   paiement est **immuable** : une correction est une nouvelle ligne de montant négatif.
   `pdf_path` n'est écrit que par le serveur (Edge Function `facturation-pdf`) : un
   praticien ne peut ni le poser ni le changer, sinon il pourrait faire signer le PDF
   d'un autre praticien (migration `20261220100000`, audit du 09/12/2026).
4. Correction : un avoir (`type = 'avoir'`, montants positifs, le signe est porté par
   le type), créé par `creer_avoir` (PR 9, migration `20261027100000`) et validé dans la
   même transaction : lignes de la facture cochées (quantité partielle possible pour les
   frais) et/ou « Geste commercial », motif obligatoire imprimé sur le PDF. Le cumul des
   avoirs ne dépasse jamais la facture ; dès qu'il l'atteint, la facture d'origine passe à
   `annulee` et libère ses séances et le mois (« Refaire la facture du mois » relance
   `generer_brouillon_facture`). Sinon son statut est recalculé (reste dû). Une séance
   créditée par un avoir partiel reste rattachée à sa facture : « Suivi des séances »
   l'affiche « créditée » avec le numéro de l'avoir. Facture déjà encaissée : « à
   rembourser », hors d'Horizon.

## Garanties (toutes testées)

| Garantie | Mécanisme |
|---|---|
| Numéro `AAAA-NNNN`, par praticien, remis à 1 chaque année, sans trou, sûr en concurrence | Ligne de `compteurs_facture` incrémentée par `INSERT … ON CONFLICT DO UPDATE` (verrou de ligne tenu jusqu'au commit). Pas de séquence Postgres : non transactionnelle, elle laisserait des trous. |
| Un brouillon, supprimé ou non, ne consomme aucun numéro | Le numéro n'est attribué qu'à la validation. |
| Une seule facture vivante par contrat et par mois | Index unique partiel `factures_une_vivante_par_contrat_periode` (hors `annulee`). |
| Facture validée immuable, non supprimable, sans retour au brouillon | Trigger `factures_inalterables` |
| Paiement immuable, correction par ligne négative sans dépasser l'encaissé | Triggers `paiements_immuables` et `paiements_controle` ; droits UPDATE/DELETE retirés ; policies SELECT + INSERT |
| Pas de facture créée directement validée, pas de faux numéro | Trigger `factures_controle_insertion` + variable locale posée par `valider_facture` |
| Annulation uniquement par avoir(s) couvrant tout le montant | Variable locale `horizon.annulation_facture`, trigger `factures_avoir_effets` |
| Cumul des avoirs ≤ facture, motif obligatoire, ligne jamais créditée deux fois, TVA « solde » exacte | Trigger `factures_avoir_controle` |
| Lignes figées après validation | Trigger `lignes_facture_inalterables` |
| Séance facturée verrouillée (suppression et colonnes de facturation) | Trigger `seances_facturees_inalterables` |
| Version de tarif utilisée verrouillée, sauf clôture | Trigger `tarifs_utilises_inalterables` |
| Un praticien ne voit que ses factures, l'admin lit tout (lecture seule) | RLS |
| Contrat ou bénéficiaire avec factures non supprimable | `ON DELETE RESTRICT` |
| Aucun privilège par défaut sur les nouvelles tables et fonctions | `REVOKE` explicite, puis `GRANT` ciblé |

## Calcul du brouillon

- **Mode séance** : une ligne par séance `realisee` du mois et du contrat (type `seance`, plus
  `bilan` et `bilan_initial` si les bilans sont facturés, voir « Bilans »), au tarif
  applicable **à la date de la séance**, montant = `tarif_seance + frais_deplacement`.
  Même règle que `trouverTarifApplicable()` / `totalFactureSeance()`
  (`src/lib/tarifsContrats.ts`) ; un test compare les deux. Aucun repli silencieux : une
  séance sans tarif applicable fait échouer la génération en nommant la date.
- **Mode forfait** : une ligne, `montant_forfait`, sans séance. Pas de prorata.
- **Idempotent** : relancée, elle recalcule le même brouillon (jamais un second) ; si la
  facture du mois est déjà émise, elle la renvoie intacte ; s'il n'y a plus rien à
  facturer, le brouillon disparaît et elle renvoie `NULL`.
- Circuit `classique` : `part_client = total` (TTC), `part_urssaf = 0`.

## TVA — hypothèse à confirmer avec l'expert-comptable

> Taux autorisés, agrément et sources : voir « Taux de TVA autorisés » plus bas.

**À valider avant la première facture en régime `assujetti`.** Hypothèse retenue : le prix du
contrat (tarif de séance, frais de déplacement, forfait) est **HT**, et la TVA s'ajoute dessus.

- Les lignes sont en HT. `total_ht` = somme des lignes ; `montant_tva` = `total_ht × taux / 100` ;
  `total` = TTC = `total_ht + montant_tva` ; `part_client + part_urssaf = total` (TTC).
- La TVA est calculée **une fois sur le total HT**, arrondie au centime (pas ligne par ligne :
  3 × 33,33 € HT à 10 % donnent 10,00 € de TVA, contre 9,99 € ligne par ligne).
- `franchise_293B` : taux 0, `total = total_ht`.
- Le taux est figé à la validation (`taux_tva`, et dans le snapshot de l'émetteur). Un brouillon
  annonce le TTC selon le régime du moment ; la validation recalcule avec le régime d'alors.
- Un avoir reprend le taux de sa facture d'origine, même si le régime a changé depuis.
- **À faire valider par l'expert-comptable, en une seule vérification avec le HT/TTC** : l'arrondi
  sur le total, le taux unique par facture, et le cas des services à la personne exonérés
  (art. 261-7-1° du CGI).
- **Décision du 2026-10-07 : pas de troisième régime de TVA pour l'instant.** Le modèle ne connaît
  que `franchise_293B` et `assujetti`. Si l'expert-comptable confirme qu'un praticien SAP relève de
  l'exonération 261-7-1°, il faudra un régime `exonere_sap` (migration + mention sur la facture) :
  d'ici là, ne pas émettre de facture pour un tel praticien en choisissant un des deux régimes
  existants « faute de mieux ».

## Taux de TVA autorisés en régime assujetti

**Règle (étape 2) :** un praticien `assujetti` ne peut avoir que **5,5 %** ou **10 %**, jamais un
taux libre.

| Taux | Cas | Condition dans le modèle |
|---|---|---|
| **5,5 %** | aide essentielle à la vie quotidienne, agrément requis | `praticiens.agrement_sap = true` |
| **10 %** | autres services déclarés | aucune |

- `praticiens.agrement_sap` (booléen, `false` par défaut) est la case du profil de facturation qui
  autorise le 5,5 %. Retirer l'agrément d'un praticien à 5,5 % est refusé tant que son taux n'est pas
  changé.
- `franchise_293B` reste sans taux (vide ou 0). Un `assujetti` sans taux est refusé.
- La même liste fermée (0, 5,5, 10) s'applique à `factures.taux_tva`, et l'agrément du praticien est
  figé dans le snapshot de l'émetteur (`agrement_sap`) au moment de la validation.
- Aucun praticien n'est en régime assujetti aujourd'hui (production et staging : `regime_tva` non
  renseigné) ; la migration échouerait sans rien changer si une ligne existante violait la règle.

**Sources :**
- BOFiP, TVA des services à la personne : <https://bofip.impots.gouv.fr/node/10629>. D'après cette page,
  le taux de 5,5 % vise les services liés aux gestes essentiels de la vie quotidienne de personnes
  handicapées ou âgées dépendantes, avec agrément ; le taux de 10 % vise les autres services listés,
  soumis à déclaration (ou agrément selon l'activité). La page ne mentionne pas le taux de 20 %.
- Mentions de la facture : <https://www.acces-sap.com/actualites/professionnels/facture-services-a-la-personne/>.

**À confirmer avec l'expert-comptable (détail d'application)** :
1. À quel taux relève une séance d'activité physique adaptée à domicile : l'APA relève-t-elle des
   « gestes essentiels de la vie quotidienne » (5,5 %) ou des autres services (10 %) ? Le modèle
   n'en décide pas : il autorise les deux taux, le praticien choisit le sien.
2. Le taux de TVA s'applique-t-il à toute la facture d'un praticien (taux unique par profil), ou
   dépend-il de la prestation ? Le modèle retient un taux unique par facture, celui du profil.
3. L'agrément seul suffit-il pour le 5,5 %, ou faut-il aussi un type d'agrément précis ?
   `agrement_sap` est un simple booléen, sans numéro ni date.
4. L'exonération des services à la personne (art. 261-7-1° du CGI), toujours hors modèle (voir
   « TVA — hypothèse à confirmer »).

## Crédit d'impôt : éligibilité d'un contrat

**Règle générale, pour tous les praticiens de la plateforme (pas propre à un seul) :** un contrat
n'est éligible au crédit d'impôt que si

1. `contrats.eligible_credit_impot = true` (booléen, `false` par défaut), **et**
2. le praticien du contrat a un **n° SAP actif**.

Le champ du contrat est indépendant du statut SAP du praticien : on peut le cocher avant d'obtenir le
n° SAP, il est alors sans effet tant que le n° SAP manque.

- La seule référence est la fonction `contrat_eligible_credit_impot(contrat)` : ne jamais relire
  `eligible_credit_impot` seul. Elle s'exécute avec les droits de l'appelant (la RLS fait foi) et
  renvoie `false` pour un contrat introuvable ou non visible. Le praticien du contrat est celui du
  contrat, à défaut celui du bénéficiaire.
- **« Actif » = un n° SAP renseigné** (non vide, espaces ignorés) sur le profil du praticien : le modèle
  n'a ni date de validité ni statut.
- À la **validation d'une facture**, le résultat est figé dans `snapshot_destinataire`
  (`eligible_credit_impot`). Une facture émise ne se modifie plus : changer ensuite le contrat ou le
  n° SAP ne réécrit pas ce qui a été déclaré.

**Source :** <https://www.acces-sap.com/actualites/professionnels/facture-services-a-la-personne/>.
D'après cette page, seules les prestations figurant parmi les « 26 activités de services à la
personne » ouvrent droit au crédit d'impôt de 50 %, et le numéro et la date d'enregistrement de la
déclaration de services à la personne doivent figurer sur la facture pour justifier l'avantage fiscal
du client.

### Mentions SAP du profil du praticien

La page acces-sap.com (<https://www.acces-sap.com/actualites/professionnels/facture-services-a-la-personne/>)
liste les mentions d'une facture de services à la personne, parmi lesquelles « le numéro et la date
d'enregistrement de la déclaration de services à la personne » de l'émetteur, le « mode d'intervention »
(prestataire ou mandataire) et l'adresse d'exécution. Trois colonnes simples, toutes facultatives, ont donc
été ajoutées au profil de facturation (`praticiens`), à côté de `numero_sap` :

| Colonne | Type | Valeurs |
|---|---|---|
| `date_declaration_sap` | date | date d'enregistrement de la déclaration SAP |
| `mode_intervention` | texte | `prestataire` ou `mandataire`, ou vide |
| `adresse_intervention` | texte libre | adresse d'intervention |

- **Pas de statut ni de date de fin pour l'instant** (décision du 2026-10-05) : « actif » reste « n° SAP
  non vide » et **ne dépend pas** de `date_declaration_sap`. Une date seule, sans n° SAP, ne rend pas un
  contrat éligible.
- Les trois valeurs sont figées dans `snapshot_emetteur` à la validation, comme le reste du profil.
- Rien ne les **rend obligatoires** à la validation : un profil sans ces mentions valide quand même.

**À confirmer avec l'expert-comptable (détail d'application)** :
1. L'activité physique adaptée figure-t-elle parmi les 26 activités ? L'éligibilité d'une prestation
   dépend de l'activité, pas seulement du praticien : le champ du contrat est la décision du
   praticien, rien ne la vérifie.
2. Ces trois mentions doivent-elles être **exigées** à la validation d'une facture portant sur un contrat
   éligible (n° SAP, date de déclaration, mode d'intervention) ? Aujourd'hui, non.
3. `adresse_intervention` est une valeur **du profil du praticien**. La source parle des adresses du client
   (facturation et exécution) : l'adresse où la séance a lieu est celle du bénéficiaire (déjà portée par la
   séance). À préciser si la mention attendue est celle du praticien ou celle de chaque intervention.
4. Faut-il aussi bloquer la coche du contrat quand le praticien n'a pas de n° SAP, plutôt que de la
   laisser sans effet ? Le choix actuel évite de forcer l'ordre de saisie.

## Bilans : un réglage du praticien, une exception par contrat

Décision du praticien référent (2026-10-08) : facturer ou non un bilan dépend du praticien. Première
version : `contrats.facturer_bilans` (booléen, `false` par défaut), **sans aucun écran** : les bilans
n'étaient jamais facturés (vidéos de Pierre du 2026-12-01 : 3 séances dans Horizon, 4 dans sa facture).

Depuis le 2026-12-01 (migration `20261201100000`) : case « Facturer les bilans au tarif d'une séance »
dans le profil de facturation (`praticiens.facturer_bilans`). Les bilans d'un contrat sont facturés si le
praticien **ou** le contrat le demande ; changer la case recalcule les brouillons du mois écoulé et du
mois en cours.

| Praticien ou contrat | Séances facturées par `generer_brouillon_facture()` |
|---|---|
| ni l'un ni l'autre (défaut) | type `seance` uniquement |
| l'un des deux | type `seance`, `bilan` **et** `bilan_initial` |

Un bilan facturé l'est **au même tarif que les séances** : tarif applicable à sa date dans
`tarifs_contrats`, sans tarif séparé. Sa ligne se libelle « Bilan du … » ou « Bilan initial du … ».

Dans tous les cas :

- seul le statut `realisee` compte : un bilan annulé, reporté ou planifié n'est jamais facturé ;
- un bilan posé automatiquement dans l'agenda (`bilan_auto`) reçoit le contrat qui couvre sa date
  (trigger `seances_contrat_par_defaut`) : sans contrat, il ne pouvait pas être facturé. Un choix
  explicite « Aucun contrat » n'est jamais écrasé ;
- un bilan initial sans contrat (prospect) n'est pas facturé et n'est pas une anomalie ;
- une séance sans tarif applicable fait échouer la génération, bilan compris quand il est facturé ;
- une facture déjà émise ne change plus ; un brouillon se recalcule avec le réglage du moment ;
- un bilan facturé est verrouillé comme une séance facturée.

## Bénéficiaires SAP (2026-12-01)

Décision de Lorenzo du 2026-12-01, qui remplace la décision 3 du 2026-10-20 : un bénéficiaire SAP est
**facturé comme les autres**. L'exclusion vidait la facturation de Pierre, dont presque tous les
bénéficiaires sont SAP. La garde de `generer_brouillon_facture` et le trigger `participants_sap_brouillons`
sont retirés. La demande de paiement Urssaf (avance immédiate) reste faite par le praticien hors Horizon
(API Tiers de prestation : phase 3). Les mentions SAP du PDF existaient déjà (n° SAP du profil, crédit
d'impôt du contrat).

## Règlement d'un contrat (2026-12-01)

Migration `20261201130000`. Retours de Pierre : des bénéficiaires payés par une structure sur relevé, un en
CESU. Horizon leur préparait quand même une facture chaque mois. Une seule colonne, réglée contrat par
contrat dans la section « Règlement » de l'onglet Contrats : `contrats.reglement`, NOT NULL.

| Valeur | Sens | Facture Horizon |
|---|---|---|
| `facture` (défaut) | une facture au payeur du contrat (bénéficiaire, proche ou structure) | oui |
| `releve_structure` | une structure paie l'enseignant sur relevé ou pointage | non |
| `cesu_declaratif` | le bénéficiaire emploie l'enseignant, salaire déclaré au Cesu | non |
| `facture_externe` | facturé avec un autre logiciel, en général celui de l'avance immédiate Urssaf (2026-12-03, `20261203110000`) | non |

- Sans facture : `generer_brouillon_facture` ne crée aucun brouillon et retire un brouillon existant (jamais
  une facture émise) ; les séances restent au contrôle du mois, « non facturables », motif
  `reglement_sans_facture`. Le payeur n'est alors pas demandé, et les coordonnées d'un proche sont effacées.
- Changer le règlement recalcule les brouillons du mois écoulé et du mois en cours (trigger
  `contrats_reglement_brouillons`).
- Volontairement minimal (décision de Lorenzo, avant la migration HDS) : pas de valeur héritée d'une structure
  ni du profil, pas de moyen de paiement. La facture adressée à une structure viendra comme une valeur de plus.
- `facture_externe` (2026-12-03) : depuis que les SAP sont facturés (20261201100000), un contrat en avance
  immédiate recevait un brouillon alors que la facture est émise par le logiciel qui fait la demande Urssaf.
  « Valider les N factures du mois » l'aurait validé : double facturation. Seule la contrainte change.

## Factures dans l'espace bénéficiaire (2026-12-03)

`praticiens.factures_visibles_beneficiaire` (oui par défaut), migration `20261203110000`, réglage « Mes
bénéficiaires voient leurs factures dans leur espace » du profil de facturation. Décoché, `documents_du_beneficiaire`
ne rend plus rien : aucune facture ni aucun avoir dans l'espace, aucun PDF téléchargeable par
`/api/patient/activite` (type `facture-pdf`). Rien n'est supprimé ni modifié ; recocher les fait réapparaître. Sert
tant que les vraies factures sont faites avec un autre logiciel (réponses de Pierre du 2026-12-03) : une facture
de suivi ne doit pas être prise pour une facture à régler. L'onglet « Documents » de la fiche le signale.

## Aperçu et modification à la main d'un brouillon (2026-12-05)

Demande de Pierre : « tout est automatique, mais un peu trop ». Il veut voir chaque facture avant de la valider
et pouvoir la corriger (ex. : deux heures notées, une seule faite). Migration `20261205100000_brouillon_modifiable.sql`.

- **Aperçu** (`FenetreBrouillon`, depuis « Facturation › Mon mois » et « Factures à valider ») : émetteur,
  destinataire (proche payeur s'il y en a un), lignes, totaux, « APERÇU » en filigrane, sans numéro. Dans « Mon
  mois », « Vérifier et valider » ouvre l'aperçu ; la validation se fait depuis l'aperçu.
- **Correction par la séance** (premier chemin) : « Cette séance n'a pas eu lieu ? » l'annule dans l'agenda ; le
  brouillon automatique se met à jour. La **durée** d'une séance réalisée déclenche maintenant aussi le recalcul
  (trigger `seances_recalcul_brouillon_maj`) : elle est imprimée dans le libellé.
- **Modification à la main** : `modifier_brouillon_facture(facture, lignes, total_attendu)` remplace les lignes
  (libellé, quantité au centième, prix au centime, ligne ajoutée ou retirée) ; une ligne gardée conserve sa séance
  et son tarif. Totaux et TVA comme `generer_brouillon_facture` ; le total affiché doit être exact.
- Un brouillon modifié (`factures.modifiee_le`) **n'est plus recalculé** (séances, tarifs, cron du 1er, appel
  direct). `empreinte_brouillon` garde l'empreinte des séances et tarifs du moment ; si elle change,
  `seances_changees_le` est posé : alerte dans l'aperçu, pastille « Modifiée · à revoir », et « Tout facturer » le
  laisse de côté. `retablir_brouillon_automatique` efface la modification et recalcule.
- Un règlement passé à « sans facture » retire le brouillon, modifié ou non.
- Une séance retirée d'un brouillon modifié reste « réalisée » mais n'est facturée nulle part ce mois-ci (l'écran le
  dit). Rien ne change après validation : facture figée, correction par avoir.
- Fonctions SECURITY INVOKER (RLS du praticien), retirées à `anon`. Tests : `tests/db/brouillon-modifiable.spec.ts`,
  `src/lib/brouillonModifiable.test.ts`.

### Suppression d'un brouillon et détail dans l'aperçu (2026-12-05, retour de Pierre après #265)

- **Supprimer un brouillon** (prestation déjà facturée ailleurs) : `supprimer_brouillon_facture` pose
  `factures.ecartee_le` (migration `20261205110000_brouillon_supprimable.sql`). Le brouillon n'est pas effacé
  de la table, sinon les triggers et le cron le recréeraient : il reste, marqué, et
  `generer_brouillon_facture` renvoie `NULL` pour lui (jamais recalculé, pas de second brouillon grâce à
  l'index d'unicité). Il disparaît de « Factures à valider » et des compteurs ; « Mon mois » affiche
  « Facture supprimée » avec « Rétablir la facture » (`restaurer_brouillon_facture`). Les séances ne sont pas
  touchées. Le trigger `factures_brouillon_supprime` refuse sa validation. Une facture émise ne se supprime
  toujours pas (avoir).
- **Aperçu** : toujours le détail des lignes, quelle que soit la présentation du PDF. En présentation
  « globale », l'aperçu indique la ligne regroupée imprimée et propose de passer CE contrat en « Détail des
  séances » (`contrats.presentation_facture`). « Factures à valider » montre aussi le détail.

### Appliquer une remise (2026-12-05, proposition de Pierre, premier temps sans migration)

Dans la modification d'un brouillon, « Appliquer une remise » : pourcentage (5, 10, 15, 20 % ou autre), montant
fixe, séances offertes, ou remise sur une prestation ; motif (geste commercial, fidélité, offre exceptionnelle,
dédommagement, autre). La base refuse les lignes négatives : la remise baisse le prix des lignes concernées et
s'écrit dans leur libellé (« … — remise 10 % (Fidélité) : −4,50 € », « … — offerte (Dédommagement) : −45,00 € »),
imprimé tel quel sur le PDF en présentation détaillée. Une remise globale est répartie à proportion des lignes.
Une séance offerte reste sur la facture à 0 € et réalisée dans l'agenda. L'aperçu relit ces libellés
(`remisesDeLignes`) pour afficher « Avant remise / Remise ». Logique : `src/lib/remiseFacture.ts` (testée).
Version complète (vraie ligne de remise, encadré sur le PDF) : migration et Edge Function, après la bascule HDS.

## Décisions de sécurité et d'interface

- **L'admin lit toutes les factures, lignes de facture et paiements, en lecture seule, par la RLS.**
  C'est une **exigence voulue** (décision du 2026-10-05 : « admin lecture seule sur tout »), **pas une
  faille**. Trois policies `*_admin_lecture` (`FOR SELECT TO authenticated`, conditionnées à
  `app_role_courant() = 'admin'`) la portent. L'admin n'écrit rien par ce canal.
- Le harnais de sécurité (`tests/security/rls.spec.ts`) interdisait toute policy fondée sur le rôle,
  en annonçant qu'il serait remplacé le jour où les rôles seraient branchés. Il est désormais une **liste
  blanche fermée** : seules ces 3 policies (plus, depuis l'étape 5, la lecture admin des PDF sur
  `storage.objects`, soit 4 au total) sont permises, elles doivent rester en lecture seule, réservées
  à `authenticated` et conditionnées à `admin` exactement. Toute autre policy fondée sur le rôle fait
  échouer le test.
- Les tables `factures`, `lignes_facture`, `paiements` et `compteurs_facture` sont déclarées dans la liste
  d'exclusion du harnais, avec leur raison : vides en staging (aucune interface), donc le test générique
  ferait un « skip » compté comme échec. Leur cloisonnement est testé sur une vraie base par
  `tests/db/facturation.spec.ts`. À réintégrer au test générique quand staging contiendra de vraies factures.
- **Ancienne ébauche de facturation (`factures_suivi`) masquée de l'interface le 2026-10-05**, sur la page
  Stats **et** sur la fiche structure (décision confirmée : « garde la carte masquée, comme pour Stats »).
  Le code et la table sont conservés derrière l'interrupteur `EBAUCHE_FACTURATION_VISIBLE`
  (`src/lib/featuresFacturation.ts`). Le portail structure les affichait en lecture seule
  jusqu'au 2026-12-02 ; son onglet « Facturation » est retiré et la route n'envoie plus ces lignes.
  **Retirée le 2026-12-11** (audit du jour) : code, interrupteur et table supprimés
  (`20261211110000_retrait_factures_suivi.sql`, arrêt si la table contient une ligne).
- **L'éligibilité au crédit d'impôt et l'agrément sont figés dans la facture** à la validation
  (`snapshot_destinataire.eligible_credit_impot`, `snapshot_emetteur.agrement_sap`) : décision du
  2026-10-05, à garder tel quel.

## Facture progressive (2026-10-09)

Le brouillon du mois se construit **au fil des séances réalisées** : au 1er du mois, Pierre ouvre un
brouillon déjà complet, le relit, puis le valide. Migration `20261011100000_facturation_progressive.sql`,
tests `tests/db/facturation-progressive.spec.ts`.

- **Trigger sur `seances`** (`seances_recalcul_brouillon`, 3 triggers INSERT / UPDATE / DELETE) : une séance
  qui entre dans « réalisée », en sort, change de contrat, de date, d'heure ou de type rappelle
  `generer_brouillon_facture` pour l'ancien et le nouveau (contrat, mois). Même logique que le cron :
  contrat à la séance, statut actif / terminé / suspendu, dates recouvrant le mois. Pas de brouillon pour un
  mois futur, ni pour un forfait. `SECURITY DEFINER` : le praticien, une route `service_role` ou le cron
  produisent le même résultat.
- **Trigger sur `tarifs_contrats`** (`tarifs_recalcul_brouillons`) : créer, modifier ou supprimer une version de
  tarif recalcule tous les mois où le contrat a des séances réalisées dans la plage de validité. C'est ce qui
  fait de « corriger le tarif » le bon geste, et ce qui rattrape une séance saisie avant son tarif.
- **Les erreurs sont avalées** : une séance sans tarif applicable ne doit jamais empêcher la saisie. Le
  brouillon reste alors tel quel (périmé), la séance est enregistrée, et le cron du 1er recalcule et journalise
  l'erreur (`[facturation] contrat … : Aucun tarif applicable…`).
- **Le brouillon est le reflet automatique des séances.** Un recalcul reconstruit ses lignes : il n'existe donc
  aucun champ montant libre. On corrige en éditant **la séance ou le tarif**, jamais la facture.
- **Une facture émise n'est jamais touchée** : `generer_brouillon_facture` la renvoie telle quelle. Limite
  connue, antérieure : une séance réalisée APRÈS la validation de la facture du mois n'est facturée nulle part
  (une seule facture vivante par contrat et par mois).
- **Validation à partir du 1er du mois suivant** : le trigger `factures_validation_apres_le_mois` refuse le
  passage brouillon → validée d'une facture avant le 1er du mois suivant son mois de prestation (date civile
  Paris), avec le message « Facture de MM/AAAA : validation possible à partir du JJ/MM/AAAA ». Il refuse aussi le
  `service_role` et ne consomme aucun numéro (l'exception annule la transaction). Les avoirs en sont exclus. La
  règle est un trigger et non un test dans `valider_facture` : cette fonction a été redéfinie en entier à chaque
  étape, et une garde copiée dans son corps se perdrait à la prochaine redéfinition.
- **Cron du 1er** : recalcule les brouillons du mois écoulé, puis notifie. « N factures à valider » part pour les
  brouillons créés par l'exécution, et le 1er du mois (date Paris) pour tous les brouillons du mois écoulé. Les
  autres jours, le recalcul ne renvoie pas le même push. Si le cron saute le 1er, seuls les brouillons créés sont
  notifiés : l'écran reste la source de vérité.
- **Écran « Factures à valider »** : les brouillons dont le mois est terminé restent validables, une à une ou
  mois par mois (« Valider les N factures de <mois> » ; le « Tout valider » global, qui mélangeait plusieurs
  mois, est retiré le 2026-12-01). Une section « En cours » montre, en lecture seule, le brouillon du mois courant avec son total
  « à ce jour » et la date d'ouverture de la validation. Même règle côté interface (`estValidable`,
  `src/lib/facturesAValider.ts`), mais la base reste seule juge.

## Contrôle du mois et tarif dès le début du contrat (2026-11-19)

Incident : deux factures d'octobre 2026 manquaient sans aucun signal. Cause : contrats créés sans tarif,
puis premier tarif saisi en novembre à la date du jour. Les séances d'octobre n'avaient aucun tarif
applicable et `generer_brouillon_facture` refusait le mois (28 séances d'octobre, 11 contrats). Les deux
dossiers signalés ont été corrigés en production le 2026-11-19 (premier tarif avancé au début du contrat,
séance du 30/10 rattachée à son contrat), les autres attendent la décision de Pierre.

Pour que ça ne se reproduise pas (aucun changement de base) :
- **Création de contrat** : tarif par séance obligatoire, frais de déplacement facultatifs ; la première
  version de tarif part de la date de début du contrat.
- **Onglet Contrats** : un premier tarif part par défaut du début du contrat ; un contrat sans tarif, ou dont
  le tarif commence après son début, est signalé, avec « Appliquer … depuis le début du contrat » (ajoute une
  version close sur l'écart, aux mêmes montants, sans toucher aux versions existantes).
- **« Mon mois », carte « À régler avant de facturer »** : séances passées non confirmées (réalisée ou annulée d'un
  clic), séances réalisées sans contrat (rattachées d'un clic au contrat qui couvre leur date, `contratSuggere`), séances
  réalisées que rien ne facturera (`seancesHorsFacture`, `src/lib/suiviSeances.ts`), contrats sans tarif, adresses
  incomplètes. L'écran à part `/factures/seances` a disparu le 23/12/2026 : son adresse renvoie ici.

- **« Plusieurs factures pour la même personne »** (`src/lib/facturesEnDouble.ts`, 23/12/2026) : deux contrats le même
  mois donnent deux factures. « Mon mois » le signale une fois le mois fini et regroupe les séances sur un seul contrat,
  seulement si le tarif, le payeur et les réglages sont les mêmes. Aucun montant ne change ; sinon, il dit pourquoi.

- **Cours collectifs** (`src/lib/coursDuMois.ts`, 23/12/2026) : « Mon mois » liste ceux du mois par payeur (structure, ou chaque
  participant), avec un détail à copier dans l'autre logiciel. Aucun montant : le cours ne porte pas de prix. Le texte
  destiné à une structure ne contient aucun nom de bénéficiaire.

## Une structure paie (2026-12-23)

Migration `20261228100000_structure_payeuse.sql`. Le contrat reste le seul accord : `payeur_type = 'structure'` et
`payeur_structure_id`. Une facture par contrat, par bénéficiaire et par mois, comme avant.

- **Un choix, jamais une déduction** : être rattaché à une structure ne la rend pas payeuse. Elle est seulement proposée.
- **Une seule saisie** : adresse, e-mail, SIRET, délai et rappels sont sur la fiche de la structure
  (`src/lib/facturationStructure.ts`), repris par tous ses contrats et figés dans chaque facture à la validation.
- **Moins de données personnelles** : la facture porte le nom du bénéficiaire, pas son adresse privée.
- **Le bénéficiaire ne voit pas ces factures** dans son espace, et elles n'ouvrent pas de crédit d'impôt.
- **PDF** : pénalités de retard, indemnité de 40 € et escompte (art. L. 441-9 du code de commerce).
- **Avoir** : adressé à celui qui a reçu la facture, même si le payeur du contrat a changé depuis.
- **TVA « exonere »** : régime déclaré par le praticien pour toutes ses factures, jamais déduit.
- **À déployer ensemble** : la migration d'abord, puis les Edge Functions `facturation-pdf` et `facturation-envoi`, puis
  l'application. Sans `facturation-pdf` à jour, le PDF n'aurait ni le nom du bénéficiaire ni ces mentions.

## Génération et écrans praticien (étapes 3 et 4)

- **Génération** : voir « Facture progressive » ci-dessous. La tâche `facturation` de `/api/cron/rappels`
  s'exécute chaque jour à 5h UTC, ne traite que le mois précédent, crée les brouillons qui manquent et
  recalcule ceux qui existent (une facture émise n'est jamais touchée). Un cron manqué le 1er est donc
  rattrapé le lendemain. Un brouillon supprimé ou une facture annulée est régénéré au passage suivant.
  Code : `api/_lib/facturationMensuelle.ts`.
- **« Mon mois »** (`/factures/mois`, qui a absorbé `/factures/a-valider` le 23/12/2026) puis **« Factures validées »** (`/factures`) :
  validation par `supabase.rpc('valider_facture')` sous la RLS, aucune route `/api`.
- **Profil de facturation** (`/settings/facturation`, lien depuis Paramètres) : formulaire lu et
  écrit directement sur `praticiens` sous la RLS (`id = auth.uid()`). Il n'écrit que les colonnes de
  facturation : régime de TVA et taux, agrément SAP, date de déclaration, mode et adresse
  d'intervention, adresse de facturation, IBAN, délai de paiement, pénalités. L'identité (SIRET,
  nom, n° SAP, n° TVA, adresse professionnelle) reste éditée dans Paramètres et n'est que rappelée.
  Logique pure : `src/lib/profilFacturation.ts`.

**Obligatoire pour valider une facture** (lu dans `valider_facture`, pas supposé) : SIRET, nom,
régime de TVA, et une adresse complète prise dans `facturation_*` champ par champ, à défaut dans
`adresse_*`. Tout le reste (IBAN, pénalités, agrément, mentions SAP) est facultatif. L'écran affiche
ce qui manque AVANT l'enregistrement, et un test de base réelle vérifie que ce bandeau annonce
exactement les manques que le serveur signalerait.

**Piège d'adresse** : le serveur fait `coalesce(facturation_x, adresse_x)`, donc ne retombe sur
l'adresse du profil que si la valeur de facturation est NULL, pas si elle est vide. Le formulaire
enregistre toujours NULL pour un champ vide, jamais `''`.

Contraintes de TVA reproduites par l'interface (la base reste seule juge) : assujetti = 10 %, ou
5,5 % avec agrément ; franchise = pas de taux. Retirer l'agrément alors que 5,5 % est choisi remet
le taux à choisir.

## PDF et stockage (étape 5, PR A)

Une facture validée reçoit son PDF automatiquement. L'envoi par e-mail est décrit plus bas (« Envoi par
lien »).

```
valider_facture()  ->  trigger AFTER UPDATE (brouillon -> validee)
                       -> pg_net (au COMMIT, asynchrone)
                       -> Edge Function `facturation-pdf`
                       -> bucket privé `factures` : {praticien_id}/{numero}.pdf
                       -> factures.pdf_path
```

- **Contenu figé** : le PDF est composé uniquement depuis `factures`, `lignes_facture` et les deux
  snapshots. Rien n'est relu dans le profil, rien n'est recalculé (la TVA reste arrondie une fois sur le
  total HT). Code pur et testé : `supabase/functions/facturation-pdf/composer.ts` (`pdf-lib`).
- **Reproductible** : métadonnées fixées sur la date d'émission, pas d'object streams ; le spike du
  2026-10-08 sur l'Edge runtime de staging a donné le même sha256 d'un appel à l'autre. La régénération
  « à l'identique » est donc possible, et ne se fait que si `pdf_path` est vide. Un fichier existant n'est
  **jamais écrasé** : s'il diffère de la recomposition, la fonction le journalise et garde l'existant.
- **Mentions** : identité et SIRET du praticien, n° et date de déclaration SAP, mode et adresse
  d'intervention (s'ils sont renseignés), payeur et, si c'est un proche, rappel du bénéficiaire avec
  son adresse, lignes, HT / TVA / TTC (ou « TVA non applicable, art. 293 B du CGI » en franchise),
  échéance, virement et IBAN. Un avoir est titré « Avoir » et cite la facture d'origine (structure
  seulement : la création d'avoirs n'est pas dans l'étape 5).
- **Volontairement absent** : toute répartition client / URSSAF (V1 : 100 % au payeur, circuit URSSAF
  hors périmètre) ; les pénalités de retard quand un particulier paie (elles figurent quand une structure paie) ; la
  phrase sur l'avantage fiscal, tant que l'expert-comptable n'a pas confirmé l'éligibilité des activités
  (voir « Crédit d'impôt »).
- **Stockage** : bucket `factures` privé, PDF seul, 5 Mo. Lecture par RLS sur `storage.objects` : le
  praticien lit son dossier, l'admin lit tout (décision du 2026-10-08, même principe que les factures).
  **Aucune policy d'écriture** : seul `service_role` (l'Edge Function) crée un fichier ; personne ne le
  remplace ni ne le supprime par l'API. Téléchargement depuis « Factures validées » sous la session du
  praticien, sans route `/api` ni lien durable.
- **La validation ne dépend jamais du PDF** : pg_net n'émet qu'au commit, et le trigger avale toute
  erreur. Sans PDF, la liste affiche « PDF en préparation ».

### Mise en service d'un environnement (à faire à la main, jamais dans une migration)

1. `supabase secrets set FACTURATION_WEBHOOK_SECRET=<aléatoire long> --project-ref <ref>`.
2. `supabase functions deploy facturation-pdf --project-ref <ref>` : **toujours avec `--project-ref`
   explicite**, le dépôt est lié à la production.
3. Dans Vault de la base du même projet :
   `select vault.create_secret('https://<ref>.supabase.co/functions/v1/facturation-pdf', 'facturation_pdf_url');`
   et `select vault.create_secret('<le même secret>', 'facturation_webhook_secret');`.

Tant que les deux secrets Vault manquent, le trigger ne fait rien.

## Envoi par lien (2026-12-03, décision de Lorenzo du 2026-11-18)

Le PDF ne part plus en pièce jointe : il ne sort pas de l'environnement d'hébergement (bientôt HDS), quelle
que soit la qualification juridique d'une facture. L'e-mail (Resend, « Répondre à » vers le praticien) est
une notification neutre : numéro, période, montant, échéance, et un bouton vers un **lien personnel**.

```
« Envoyer » (Factures validées)  ->  Edge Function `facturation-envoi` (jeton du praticien)
   jeton = 32 octets aléatoires (base64url, 43 caractères)
   e-mail : <origine de l'application>/facture/<jeton>, valable 30 jours
   envois_factures : jeton_hash (SHA-256) + lien_expire_le, sur la ligne de cet envoi réussi
Destinataire  ->  page publique /facture/<jeton>  ->  Edge Function `facture-lien` (sans compte)
   empreinte du jeton -> envoi réussi, non expiré -> facture émise -> document affiché
   clic « Télécharger » -> URL signée de 60 s du PDF (bucket privé `factures`)
```

- **Un lien = un envoi réussi.** « Renvoyer » crée un nouvel envoi, donc un nouveau lien ; les anciens restent
  valables jusqu'à leur date (le journal est inaltérable). Aucun lien ne se prolonge.
- **La base ne garde que l'empreinte** : lire `envois_factures` ne permet pas de reconstituer un lien. `anon`
  ne lit pas la table ; seule `facture-lien` (service_role) cherche une empreinte.
- **Réponses de `facture-lien`** : 404 identique pour un jeton inconnu, un envoi en échec ou un brouillon ;
  410 pour un lien expiré (la personne sait quoi demander) ; 409 si le PDF est en préparation. Une facture
  annulée après l'envoi reste lisible, signalée « annulée ». Pas de limite de débit : 256 bits ne se devinent
  pas.
- **Page publique** : rien n'est téléchargé à l'ouverture (un antivirus de messagerie qui « visite » le lien
  ne récupère pas le PDF), `Referrer-Policy: no-referrer` et `X-Robots-Tag: noindex` (vercel.json, repris
  par le serveur Clever Cloud).
- **Origine du lien** : celle d'où le praticien envoie, déjà contrôlée par `ORIGINES_AUTORISEES` (production
  ou Preview de staging). Aucun secret de plus.
- **Même lien pour le bénéficiaire et pour un proche payeur**, avec ou sans espace bénéficiaire : la
  décision du 2026-11-18 prévoyait un lien vers l'espace du bénéficiaire, mais beaucoup n'activent pas
  cet espace ; le document y reste par ailleurs visible (« Vos factures »).

### Mise en service

1. Migration `20261203100000_facture_envoi_lien.sql` (staging, puis production).
2. `supabase functions deploy facture-lien --no-verify-jwt --project-ref <ref>` et
   `supabase functions deploy facturation-envoi --project-ref <ref>` : **toujours `--project-ref`**.
   `facture-lien` lit `ORIGINES_AUTORISEES`, déjà posé pour `facturation-envoi`.
3. Déployer le front (route `/facture/:jeton`) **avant** `facturation-envoi` : un e-mail ne doit pas
   pointer vers une page qui n'existe pas encore.

## Lancer les tests

```bash
supabase start && supabase db reset
npm run test:db
```

Base **locale uniquement** (le fichier refuse tout autre hôte), hors CI. Les tests
commitent des factures validées pour vérifier la concurrence ; elles sont
inaltérables, donc elles restent jusqu'au prochain `supabase db reset`.

## Visible côté praticien (à traiter à l'étape suivante)

Une séance déjà facturée ne peut plus changer de date, d'heure, de durée, de
contrat ni de statut, ni être supprimée. L'agenda affichera une erreur tant que
l'interface n'explique pas ce verrou. Les autres colonnes (notes, adresse…) restent
modifiables.

## Écran unique « Facturation » (2026-12-03)

Page `/factures/mois` (`src/pages/FacturationPage.tsx`, `src/pages/facturation/`), entrée « Factures » de la barre
latérale et de « Plus » sur téléphone. Il remplace le parcours en cinq écrans (à valider, émises, chiffre
d'affaires, contrôle des séances, mon mois), qui restent accessibles par leur adresse. Principe : **la séance est
la seule saisie ; Horizon prépare, le professionnel valide.** Trois onglets, trois questions :

- **Mon mois** (« qu'est-ce qu'il me reste à faire ? ») : repère en trois étapes (vérifier, facturer,
  encaisser ; l'étape en cours mise en avant) ; totaux ; **ce qui bloque, réglé sur place** (séance
  passée « Réalisée » / « Annulée » d'un clic, tarif manquant) ; **« Votre mois est prêt » → « Tout facturer »**
  (brouillons Horizon validés, lignes d'un autre logiciel marquées facturées, avec confirmation) ; une ligne par
  contrat avec **un seul bouton, le geste suivant** (`actionPrincipale` : valider, marquer facturé, envoyer par
  lien, marquer réglé) ; le reste se déplie (copier les lignes pour l'autre logiciel, corriger, annuler) ;
  « J'ai reçu un virement » avec rapprochement automatique. Un mois se facture une fois terminé.
- **Mes obligations** (« que dois-je déclarer, et quand ? ») : prochaines échéances (déclaration du trimestre,
  attestations fiscales avant le 31 mars) ; **plafond de 30 % hors SAP** (30 % du CA total de l'année
  précédente ; inconnu sans cette année dans Horizon) ; par trimestre et par mois, **heures SAP arrondies à
  l'heure supérieure, clients SAP, CA encaissé** à recopier sur NOVA et à l'Urssaf (bouton copier). Aides, pas
  avis : à confirmer par l'expert-comptable, l'écran le dit.
- **Mon année** (« combien ai-je gagné ? ») : **prévision du mois** (séances encore planifiées × tarif),
  facturé, encaissé, hors SAP, CESU, graphique par mois SAP / hors SAP ; liens vers les factures émises et le
  détail par bénéficiaire.

Données : `releve_facturation_mois` (lot 2), `recapitulatif_activite(annee)` et `prevision_mois(mois)` (migration
`20261203130000`, SECURITY INVOKER filtrées sur `auth.uid()`, testées dans `tests/db/facturation-obligations.spec.ts`). Logique pure : `src/lib/releveMois.ts`,
`src/lib/obligations.ts` (testées). Attestations fiscales annuelles : à venir (mentions à faire valider).

## « Mon mois » (lot 3, 2026-12-03, intégré à l'écran unique)

Première version de l'onglet « Mon mois » ; logique pure `src/lib/releveMois.ts`,
accès `src/lib/acces/releveMois.ts`, données `releve_facturation_mois` (lot 2). Entrée « Factures » de la barre
latérale et de l'écran « Plus » sur téléphone. L'écran de fin de mois, pour tous les enseignants, que leurs factures
soient faites dans Horizon ou ailleurs :

- **Une ligne par contrat** : séances, durée, montant (enregistré s'il existe, sinon calculé), état : tarif manquant,
  séances à confirmer, à valider dans Horizon (contrat « Facture »), à facturer (autre logiciel, structure, CESU),
  facturé · en attente, réglé. Gestes d'une ligne : ajouter le tarif, confirmer les séances, valider dans Horizon,
  **copier pour mon logiciel** (intitulé et lignes de la facture du mois, mêmes règles que le brouillon ; l'écran
  avertit si le total diffère du relevé), modifier le montant et le n°, annuler.
- **Totaux** : réalisé (part SAP), facturé, encaissé, en attente ; CESU déclaratif à part.
- **Gestes groupés** : « Marquer facturé hors Horizon » (au montant calculé) ; « J'ai reçu un règlement » : date,
  moyen proposé d'après le contrat, et **rapprochement d'un virement groupé** : on saisit le montant reçu, l'écran
  coche la combinaison de lignes en attente qui fait exactement ce montant (`rapprocher`).
- **Mois à l'ouverture** : jusqu'au 15, le mois écoulé ; ensuite, le mois en cours.
- Une facture Horizon émise se règle aussi ici (`marquer_facture_payee`, avance immédiate → virement, CESU → autre).
