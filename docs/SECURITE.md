# Sécurité d'Horizon : état des mesures

État au 12/11/2026, établi par relecture du code et des migrations. Ce
document décrit ce qui est en place et ce qui reste ouvert ; il ne remplace
pas un audit externe ni un test d'intrusion.

## Mesures en place

### Base de données
- RLS activée sur toutes les tables du schéma `public` : 46 tables et 51
  politiques fin décembre 2026 (53 et 57 au 16/12/2026, 62 tables et 138 politiques au 12/11/2026 ; le
  nettoyage de décembre a retiré des tables inutilisées et regroupé les
  politiques, sans élargir aucun droit). Trois tables n'ont aucune politique :
  elles ne sont accessibles qu'au serveur (compteurs de facture, limites de
  débit, logos).
- Privilèges par défaut retirés au rôle `anon` sur les tables ; toute nouvelle
  table reçoit un `REVOKE` puis un `GRANT` ciblé (règle du 2026-08-29).
- Toutes les fonctions `SECURITY DEFINER` fixent leur `search_path`.
- Règles métier sensibles en base : factures inaltérables et numérotées par
  trigger, consentement RGPD exigé à la création d'un bénéficiaire,
  suppression bloquée s'il existe un historique financier, journal d'audit.
- Écritures cloisonnées entre praticiens (12/11/2026, #192 et #193) : une
  ligne ne peut référencer qu'un bénéficiaire, un contrat, une séance, un
  cours, une structure, un modèle ou un dossier auquel son auteur a accès, et
  une facture ne peut porter que le bénéficiaire de son propre contrat
  (trigger `factures_coherence_beneficiaire`). Cinq migrations
  (`20261102100000` à `20261106100000`), appliquées au staging et à la
  production le 12/11/2026. Contrôle préalable en production : aucune
  écriture croisée n'avait eu lieu.
- Harnais RLS : 225 cas exécutés contre le staging à chaque PR
  (`tests/security/`), dont les écritures croisées par clé étrangère. Un
  harnais ignoré fait échouer la CI.

### Accès
| Espace | Mécanisme | Protections |
| --- | --- | --- |
| Praticien | Supabase Auth, e-mail et mot de passe | RLS par `auth.uid()` ; page d'inscription retirée de l'application, comptes créés sur invitation ; déconnexion après 60 minutes d'inactivité, préavis de 2 minutes |
| Patient | code de 8 caractères tiré par `crypto` (alphabet de 31, tirage sans biais, 39,7 bits), puis jeton signé HS256 valable 30 jours | 5 tentatives par 15 minutes et par IP, comptées et enregistrées en une seule opération en base (`consommer_limite_debit`, tenue face aux requêtes simultanées ; compteur en panne = connexion refusée), connexions journalisées ; chaque route patient tire l'identité du jeton, jamais du corps de la requête |
| Structure | jeton de 256 bits en en-tête, avec date d'expiration | accès journalisés, 60 requêtes par minute et par structure, données limitées aux bénéficiaires de la structure |
| Administration | rôle `admin` dans `user_roles`, vérifié côté serveur | |
| Tâches planifiées | secret partagé, comparaison à temps constant | |

### Application
- En-têtes : HSTS (2 ans), `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy` (`no-referrer` sur les espaces patient et structure),
  `Permissions-Policy`, `Cache-Control: no-store` sur les routes `api/`.
- CSP appliquée (#184, 11/11/2026), et non plus seulement déclarée : l'export
  Excel, la lecture d'un fichier importé et les PDF sont vérifiés sous cette
  politique par les tests e2e (`e2e/37-exports-sous-csp.spec.ts`).
- Aucun `dangerouslySetInnerHTML`, `eval` ni `innerHTML` dans `src/` et `api/`.
- Cache de la PWA limité aux fichiers statiques et aux polices : aucune
  réponse d'API n'est mise en cache.
- Aucun service d'intelligence artificielle extérieur depuis le 30/12/2026 : ni Anthropic,
  ni reconnaissance vocale du navigateur. La dictée passe par notre propre moteur
  (`clevercloud/dictee`), qui ne conserve et ne journalise ni le son ni le texte.
- Sentry en production seulement, sans donnée personnelle
  (`sendDefaultPii: false`, nettoyage avant envoi).
- Secrets serveur jamais préfixés `VITE_` ; recherche de secrets dans le
  bundle à chaque build.

### Chaîne de développement
- CI sur chaque PR : build, typecheck, tests unitaires, harnais RLS, e2e.
- `gitleaks` sur chaque push et sur l'historique complet chaque semaine ;
  `npm audit` sur les dépendances de production.
- Deux tests d'architecture : aucune requête dans les écrans ; identité du
  praticien lue à un seul endroit (`docs/ARCHITECTURE.md`).
- Aucune écriture en production par script : migrations versionnées,
  appliquées à la main (`CHECKLIST_RELEASE.md`).

## Revue du 12/11/2026

Relecture complète des routes qui contournent la RLS (`api/patient/*`, `api/structure/data`, `api/cron/rappels`, `api/planning/ics`, `api/organisation`, `api/claude`, `api/seances/supprimer-planifiees`) et contrôles automatiques du schéma rejoué en local.

- Routes : l'identité vient toujours du jeton, jamais du corps ; les identifiants reçus sont revérifiés contre le bénéficiaire du jeton ; les secrets sont comparés à temps constant. Aucune écriture ni lecture croisée trouvée.
- Schéma : RLS active sur les 62 tables, aucune fonction `SECURITY DEFINER` sans `search_path` figé ni exécutable par `anon`, aucune politique ouverte en écriture.
- Front : aucun `dangerouslySetInnerHTML`, le markdown est rendu sans HTML brut, CSP appliquée.
- Corrigé le jour même : colonnes internes retirées de la réponse au bénéficiaire (point 11), saisies du bénéficiaire bornées (texte 5 000 caractères, dates civiles valides, 200 exercices par séance), algorithme du jeton patient épinglé à HS256, détail des erreurs de configuration retiré des réponses 500.
- Laissé en décision : points 11 et 12 ci-dessous.

## Points ouverts

| # | Sujet | Constat | Piste |
| --- | --- | --- | --- |
| 1 | Hébergement | Supabase et Vercel ne sont pas certifiés HDS | migration Clever Cloud (`clevercloud/README.md`) |
| 2 | Sous-traitants | Resend (envoi des factures) reçoit des données personnelles ; Anthropic retiré le 30/12/2026 | pour Resend, envoyer un lien plutôt que le PDF |
| 3 | CSP | traité le 11/11/2026 (#184) : la politique est appliquée, voir « Application » | rejouer `e2e/37` après tout changement de la politique |
| 4 | Praticiens | pas de double authentification (la déconnexion après 60 minutes d'inactivité est en place, #188) | MFA (TOTP), à prévoir avec le fournisseur d'identité de la cible HDS |
| 5 | Patients | le code d'accès est le seul facteur, n'expire pas, et la session dure 30 jours | durée de session plus courte ou renouvellement du code, à décider |
| 6 | Ressources tierces | traité le 27/11/2026 : icônes Tabler (CDN en `@latest`), polices Google Fonts et marqueurs Leaflet (unpkg) servis par l'application ; la CSP n'autorise plus ces origines | rejouer `e2e/37` après tout changement de la politique |
| 7 | Dépôt GitHub | public ; depuis le 27/11/2026, jeton des workflows en lecture par défaut et `.github/dependabot.yml` (mises à jour de sécurité) ; alertes Dependabot et protection de la branche `main` ne se règlent pas depuis le code | rendre le dépôt privé (vérifier d'abord le quota de minutes Actions), activer les alertes et mises à jour de sécurité Dependabot, protéger `main` |
| 8 | ESLint | partiel depuis le 27/11/2026 : `npm run lint:hooks` (règle rules-of-hooks seule) est bloquant en CI ; `npm run lint` complet a encore des erreurs | corriger les erreurs existantes puis l'ajouter |
| 9 | Inscription | la page est retirée, mais le réglage « inscriptions ouvertes » du projet Supabase n'est pas visible depuis le code | vérifier dans le tableau de bord que les inscriptions sont fermées |
| 10 | Portail structure | traité le 12/11/2026 : 60 requêtes par minute et par structure sur `api/structure/data`, comptées dans le journal des accès | — |
| 11 | Ce que reçoit le bénéficiaire | `api/patient/me` lit `participants` et `bilans` en entier. Depuis le 12/11/2026, les colonnes qu'aucun écran ni PDF du bénéficiaire ne lit sont retirées (coordonnées bancaires, trace du consentement, étiquettes, code de porte). Depuis le 21/12/2026 (#335), chaque résultat de bilan suit sa case de partage (14 tests, décochés par défaut), les notes cliniques de l'Apley et du Tinetti ne partent jamais, `interpretation_ia`, `notes_professionnelles` et les notes de pauses du TM6 sont retirées, et la carte santé du bénéficiaire imprime le message qui lui est destiné. Depuis le 24/12/2026, la fiche bilan et le rapport d'évolution partagés se composent sur son appareil, à partir de ces seules données (aucun PDF de santé stocké) ; `?partie=entete` donne ce que le praticien imprime en tête de ses documents (nom, titre, société, contact, logo), liste fermée. Reste envoyé en entier : `bilan_initial_data` (le formulaire initial complet) | liste fermée des colonnes envoyées ; décider ce que `bilan_initial_data` doit garder |
| 12 | Bénéficiaire archivé, session | un bénéficiaire archivé garde l'accès à son espace, et un jeton patient émis reste valide 30 jours sans révocation possible (ni à l'archivage, ni si le code est compromis) | à décider avec le point 5 ; une révocation demande une lecture en base par requête |
| 13 | Compte démo | traité le 17/12/2026 : le fichier de démo publiait 10 codes d'accès patient et le lien du portail structure du compte démo, présents en production. Codes et lien remplacés en production par des valeurs aléatoires (hors dépôt), fichier retiré du dépôt. L'ancien fichier lisait une table supprimée le 01/12/2026 et ne tournait plus | ne jamais publier de code ni de lien d'accès dans un fichier du dépôt, même pour un compte fictif |

## Fichiers et journaux (30/12/2026, exigences du contrat HDS)

- **Factures dans Cellar : chiffrées par l'application avant le dépôt** (AES-256-GCM, `clevercloud/serveur/chiffrementFichiers.mjs`),
  clés dans `STOCKAGE_CLES`. Un fichier altéré ou déplacé est refusé. Le lien de téléchargement passe par notre
  serveur, qui déchiffre. Sans effet tant que la production est sur Supabase.
- **Journaux du serveur : aucune valeur de bénéficiaire.** Postgres recopie la ligne refusée dans `details` : toute
  erreur journalisée dans `api/` passe par `resumeErreur()` (`api/_lib/journal.ts`), un test le vérifie.
