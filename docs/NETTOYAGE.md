# Nettoyage d'Horizon : état des lieux et plan

Ouvert le 2026-11-17, à la suite du rendez-vous avec le prestataire, qui
jugeait la plateforme « lourde » et encombrée. Ce document part de
**mesures** prises sur `main` (#201), pas d'impressions. À tenir à jour à
chaque lot.

## Outils

| Commande | Ce qu'elle mesure |
| --- | --- |
| `npm run build && npm run poids` | poids du front : paquet chargé au démarrage et total précaché par la PWA |
| `npm run nettoyage:inventaire` | knip : fichiers jamais importés, exports et dépendances inutilisés (`knip.json`) |

La CI affiche les deux dans le résumé du job `build`, sans bloquer pour
l'instant.

## Mesures du 2026-11-17

### Ce qui est sain

- **Code mort : quasi nul.** knip trouve un seul fichier jamais importé
  (`src/pages/RegisterPage.tsx`, conservé volontairement, voir `App.tsx`) et une
  dépendance inutile (`@types/uuid`, `uuid` 14 fournit ses types). Les
  « exports inutilisés » (≈ 240) sont presque tous des fonctions et des types
  exportés mais utilisés dans leur propre fichier : c'est cosmétique.
- **Base de données : aucune table orpheline.** Les 62 tables créées par
  `supabase/migrations/` sont toutes lues par le code ou par des fonctions SQL
  (`compteurs_facture`, `organisation_membres`). Rien à supprimer avant la
  bascule HDS.
- **Mémoire du serveur.** Mesurée en local : ≈ 60 Mo au repos, ≈ 190 Mo une fois
  les 12 routes chargées. L'instance Clever Cloud XS (1 Go) a de la marge, même
  avec PostgREST dans la même instance.
- **Commentaires.** 11 % des lignes (src, api, functions, clevercloud), dans la
  norme. Ils n'ont aucun coût à l'exécution.

### Ce qui est lourd

1. **Le paquet chargé au démarrage : 3,5 Mo bruts, 1,07 Mo compressés**, pour
   tout le monde, patients sur mobile compris, avant le premier affichage. Il
   contient des outils dont la plupart des écrans n'ont pas besoin :
   - génération de PDF `@react-pdf` (pdfkit, reconciler, fontkit, yoga, brotli,
     hyphen) : ≈ 1,1 Mo bruts ;
   - import Excel `xlsx` : ≈ 410 Ko ;
   - carte `leaflet` : ≈ 150 Ko (importée dans `src/main.tsx`) ;
   - `framer-motion` (≈ 90 Ko), animations.

   Cause : `App.tsx` importe directement `Dashboard`, `ParticipantProfile`,
   `EspacePatient`… qui tirent les exports PDF et l'import Excel.
2. **Cinq bibliothèques PDF** pour des usages voisins : `@react-pdf/renderer`
   (exports), `jspdf` + `html2canvas` (rapport d'évolution ; retirées le
   24/12/2026, le rapport passe par `@react-pdf/renderer`),
   `pdfmake` (assistant : 1,8 Mo à lui seul), `pdf-lib` (formulaires, serveur),
   `pdfjs-dist` + `mammoth` (lecture de modèles, retirées le 27/11/2026 : leur
   seul appelant n'était plus utilisé).
3. **L'image Docker de Clever Cloud embarque 545 Mo de bibliothèques**, dont le
   serveur n'utilise que 8 (Supabase, pdf-lib, fontkit, date-fns, Sentry,
   web-push, jose, ical-generator) : ≈ 136 Mo. Déploiements plus lents, sans
   effet sur la mémoire.
4. **Un seul format de programme** depuis le 22/12/2026 : le dernier ancien programme
   actif a été converti en production, et le code de l'ancien format retiré. Restent les
   colonnes `programmes.exercices` et `suivi_semaines`, à retirer dans une étape à part.
5. **Documents de travail.** `docs/PLAN-BETA.md` (1 948 lignes, en partie sur
   l'historique de son propre suivi), `docs/archive/` (≈ 2 000 lignes), une
   dizaine de scripts ponctuels déjà appliqués. Sans effet sur l'application,
   mais ils alourdissent la prise en main du dépôt.

### Deux remarques du prestataire, vérifiées

- **« La plupart des commentaires ne veulent rien dire. »** Non vérifié.
  2 626 blocs de commentaires dans `src/` et `api/`. Sur un échantillon tiré au
  hasard, environ 7 sur 10 expliquent une raison (sécurité, données de santé,
  incident daté) ; le reste sont des intitulés de section dans le JSX
  (`{/* Header */}`, `{/* Actions */}` : 463 lignes de ce type). Ces intitulés
  signalent surtout des composants trop longs (6 fichiers de plus de 1 000
  lignes) : c'est le découpage de ces fichiers qui améliorera la lisibilité,
  pas la suppression des intitulés.
- **« Beaucoup trop de tables. »** Non vérifié. 62 tables, toutes utilisées par le
  code ou par des fonctions SQL. Elles couvrent sept domaines (bénéficiaires et
  bilans, programmes et modèles, agenda et séances, facturation, espace patient,
  structures et organisations, journaux et limites de débit). Fusions
  possibles mais mineures : quatre tables de limite de débit
  (`claude_rate_limit`, `patient_activite_rate_limit`, `patient_login_attempts`,
  `organisation_demande_attempts`) — les trois premières fusionnées en
  `limites_debit` par le lot Q-8C2 (2026-12-11) — et deux d'abonnements push
  (`push_subscriptions`, `praticien_push_subscriptions`). Changements de schéma :
  après la bascule HDS seulement.

## Plan, par lots

Chaque lot = une PR, CI verte (build, unitaires, e2e, harnais RLS), merge sur
accord de Lorenzo. Aucun lot ne touche au schéma de la base.

| Lot | Contenu | Visible ? | Gain attendu | Risque |
| --- | --- | --- | --- | --- |
| 0 | Outillage (cette PR) : `knip.json`, `npm run poids`, résumé en CI, retrait de `@types/uuid` | non | mesure continue | nul |
| 1 | Chargement à la demande : PDF, Excel, carte et pages lourdes chargés seulement quand on les ouvre | non (sauf un bref « Chargement… » à la première ouverture) | démarrage ≈ divisé par deux (estimation à confirmer avec `npm run poids`) | faible, couvert par l'e2e |
| 2 | Image Docker : bibliothèques du serveur seules | non | 545 → ≈ 136 Mo | moyen tant que l'image n'a jamais été construite : à valider en recette Clever Cloud |
| 3 | Documents et scripts : archiver `PLAN-BETA`, `docs/archive/`, scripts ponctuels (l'historique reste dans git) | non | lisibilité du dépôt | nul |
| 4 | Programmes V1 : retrait du repli si le comptage en production donne zéro | non | code plus simple | fait le 22/12/2026 |
| 5 | PDF : converger vers une ou deux bibliothèques | **oui** (rendu des PDF) | ≈ 2 Mo de moins au total | à valider document par document par Pierre |

Ordre proposé : 0 → 1 → 3 avant l'arrivée du prestataire ; 2 pendant la
recette Clever Cloud ; 4 et 5 après la bascule HDS.

## Journal

- 2026-11-17 : mesures initiales, lot 0 (#202, mergé).
- 2026-11-17 : lot 1 (#203) : démarrage 1 089 → 407 Ko compressés.
- 2026-11-17 : lot 2 (#204) : image serveur 545 → 151 Mo.
- 2026-11-17 : lot 3 : `PLAN-BETA.md` archivé, ses règles durables reprises
  dans `docs/REGLES.md` ; neuf scripts ponctuels retirés.
- 2026-12-01 : inventaire du schéma (document d'audit, onglet « Inventaire
  nettoyage ») ; base de données, lot 1 (#251) : lien client mort et trois
  colonnes inutilisées retirés.
- 2026-12-01 : base de données, lot 2 : mode organisation retiré (4 tables,
  `participants.organisation_id`, 2 fonctions, branche organisation de
  `acces_participant` ; 62 → 58 tables, 135 → 127 règles d'accès). Les 24
  règles `orga_*` sont en réalité les règles d'accès par le bénéficiaire :
  gardées, renommées `acces_beneficiaire_*` / `lecture_beneficiaire_*` (sur
  staging, des lignes sans `praticien_id` n'étaient visibles que par elles ;
  le garde-fou de la première version l'a montré le 2026-12-02). `api/organisation.ts` devient
  `api/admin.ts` (administration des comptes seule). Conception archivée dans
  `docs/archive/CONCEPTION_MODE_ORGANISATION.md`, pour une reconstruction
  après la bascule HDS. `scripts/cartographie.mjs` tient désormais compte des
  suppressions et des noms de règles avec espaces.
- 2026-12-02 : base de données, lot 3 (migration `20261202100000`) : journal
  de séance (`notes_seances`, bouton « Note » de l'agenda, pastille « Douleur
  signalée aujourd'hui » de l'accueil, notes manuelles du contexte de
  l'assistant) et modèles de compte rendu des structures
  (`templates_structure`) retirés, 0 ligne en production pour les deux
  (58 → 56 tables, 127 → 121 règles d'accès). Gardés sur décision de Lorenzo :
  `tm6_variantes` et `documents_partages` (partage avec le portail structure).
- 2026-12-11 : base de données, lot Q-87 (migration `20261211110000`) :
  ancienne ébauche de facturation retirée (`factures_suivi`, masquée depuis le
  2026-10-05 ; hook `useFactures`, interrupteur `EBAUCHE_FACTURATION_VISIBLE`,
  section « Factures à envoyer » des stats et carte « Facturation » de la fiche
  structure, jamais affichées). La facturation réelle (`factures`…) n'est pas
  touchée. La migration s'arrête si la table contient une ligne (56 → 55
  tables). Nouveau test `src/lib/tablesRetirees.test.ts` : plus aucun
  `.from()` vers une table supprimée.
- 2026-12-12 : base de données, lot Q-88a (migration `20261212100000`) :
  colonnes mortes `praticiens.adresse` (remplacée par `adresse_rue`,
  `adresse_code_postal`, `adresse_ville`) et `exercices_personnalises.dossier_id`
  (remplacée par `dossier_exercice_membres`) retirées. La règle
  `praticien_gere_exercices_personnalises` est recréée avec sa portée d'origine,
  sans la clause sur `dossier_id` ; le cas correspondant du harnais
  `rls-ecriture-cles` est retiré. La migration refuse de s'appliquer si
  `praticiens.adresse` contient une valeur. `exercices_personnalises.ordre`
  gardée (tri de la bibliothèque).
- 2026-12-16 : règles d'accès, migration `20261216110000` (#304) : retrait de
  `praticien_gere_programme_seances`, `_exercices` et `_planning`, doublons
  exacts des règles `acces_beneficiaire_*` des mêmes tables (aucun accès changé).
- 2026-12-16 : règles d'accès, migration `20261217100000` : une seule règle par
  table pour `bilans`, `contrats`, `comptes_rendus_seances`, `programmes`,
  `seances`, `participants` et les séances, exercices et planning des
  programmes (36 → 9 règles). Lecture, modification et suppression inchangées ;
  sont désormais refusés l'écriture d'une ligne au nom d'un autre praticien et
  le don d'un bénéficiaire à un autre praticien (aucun écran ne le fait). La
  migration refuse de s'appliquer si une ligne porte un praticien différent de
  celui de son bénéficiaire.
- 2026-12-16 : règles d'accès, migration `20261218100000` : une règle FOR ALL
  `proprietaire_<table>` remplace les 4 règles par commande de
  `evenements_agenda`, `indisponibilites`, `praticien_push_subscriptions`,
  `praticiens`, `zones_geographiques` et les 3 règles d'écriture de
  `tm6_variantes` (24 → 7 règles, droits identiques ; la lecture ouverte du
  catalogue `tm6_variantes` reste à part). `paiements` n'est pas touchée : ses
  règles séparées et le retrait de UPDATE/DELETE rendent un paiement immuable.
- 2026-12-16 : règles d'accès, migration `20261219100000` : une seule règle,
  celle du bénéficiaire, sur `audit_logs`, `documents_patient`,
  `exercices_libres_validations`, `push_subscriptions`, `rappels_envoyes`,
  `tests_etalons_resultats`, `tarifs_contrats` (doublons exacts),
  `exercices_libres_activations`, `tests_etalons_activations` et
  `retours_seance` (20 → 10 règles). Seul refus nouveau : écrire une activation
  au nom d'un autre praticien. La migration refuse de s'appliquer si une ligne
  de ces trois dernières tables porte un praticien différent de celui de son
  bénéficiaire. `cours_collectifs` et `participations_cours_collectifs` gardent
  leurs deux règles : elles ne disent pas la même chose.

## État au 14/12/2026

Les PR #269 à #274 touchent au schéma ou aux dépendances et ont été vérifiées
ensemble sur la branche d'intégration (#275) : 56 → 53 tables, 121 → 120
règles d'accès (relevé de la CI, voir
[`clevercloud/README.md`](../clevercloud/README.md)). Le 14/12, #273 puis #269,
#270 et #274 ont été fusionnées ; les migrations de #269, #270, #274 et la
première étape de #272 ont été appliquées en production par Lorenzo, avant les
fusions. Restaient alors en production : la seconde étape de #272 (au moins une heure
après son déploiement) et le retrait de `factures_suivi` (#271), qui attendait
l'export puis la suppression de ses dernières lignes. Mise à jour du 15/12 :
les deux sont appliqués en production par Lorenzo.

- #269 `perf(schema)` : retire 3 index redondants et indexe les clés étrangères et les colonnes filtrées par les règles d'accès.
- #270 `fix(schema)` : retire aux rôles client des privilèges dont aucun code n'a besoin (TRUNCATE, REFERENCES, TRIGGER).
- #271 `refactor(facturation)` : retire l'ébauche `factures_suivi` (masquée depuis octobre) et sa table, environ 600 lignes en moins.
- #272 `refactor(securite)` : une seule table de limites de débit, `limites_debit`, purgée chaque heure, au lieu de trois tables jamais purgées ; seuils inchangés.
- #273 `fix(deps)` : corrige les 6 vulnérabilités signalées par `npm audit`.
- #274 `refactor(schema)` : retire deux colonnes mortes, `praticiens.adresse` et `exercices_personnalises.dossier_id`.
- #275 `chore` : vérification d'intégration des PR #269 à #274 ensemble ; **à ne pas fusionner**.
- #276 `fix(programmes)` : la modification d'un programme n'efface plus l'historique du bénéficiaire (bug constaté en production).
- #277 `chore(claude)` : outillage des agents (garde-fou, `verifier.sh`, backlog) utilisable depuis un worktree (Q-06).
- #278 `test(couches)` : le test de couches repère aussi l'authentification, le stockage, les fonctions et les appels `fetch('/api/…')` dans les pages et composants (Q-01).
- #279 `test(dates)` : test en cliquet contre toute nouvelle date du jour calculée en UTC (Q-02).
- #280 `chore(typescript)` : mode strict déclaré dans la configuration du front, donc imposé par le build (Q-03).
- #281 `ci(lint)` : la CI bloque toute nouvelle erreur ESLint par rapport à la référence (Q-04) ; à fusionner après #277.
- #282 `test(e2e)` : plus de reprise pour les tests qui consomment une connexion patient (Q-05).
- #283 `refactor(beneficiaire)` : validation IBAN et complétion du formulaire déplacées vers `src/lib`, comportement figé par des tests (Q-20).
- #284 `fix(beneficiaire)` : longueur IBAN contrôlée par pays, champs faits d'espaces ignorés (Q-25) ; repose sur #283.
- #285 `refactor(bilan)` : interprétation des tests physiques déplacée vers `src/lib`, seuils inchangés et figés par des tests (Q-21).

État de la migration HDS : [`ETAT-HDS.md`](ETAT-HDS.md).
