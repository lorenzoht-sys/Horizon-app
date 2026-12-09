# Revue de code complète : Horizon (Mouv'APA)

- **Cible** : dépôt `/home/user/Horizon-app`, commit `ac14828` (copie de travail propre, non modifiée)
- **Date** : 2026-12-09
- **Méthode** : skill `comprehensive-review:full-review`, phases 1 à 5, conduites par lecture du code et contrôles scriptés en lecture seule (aucun accès réseau à Supabase/Vercel, aucune installation). Aucun outil de délégation à des agents n'était disponible : toutes les phases ont été menées directement. Points de validation entre phases : option la plus complète retenue, sans interruption.
- **Rapports intermédiaires** : `00-scope.md`, `01-quality-architecture.md`, `02-security-performance.md`, `03-testing-documentation.md`, `04-best-practices.md`, `05-final-report.md` (copie de ce rapport), dans ce même dossier.
- **Confiance** : chaque constat porte un niveau. **Élevée** : vérifié dans le code. **Moyenne** : vérifié dans le code, mais l'effet dépend d'une configuration ou d'un comportement externe non observable ici. **Faible** : hypothèse plausible à confirmer.

---

## 1. Résumé exécutif

Le code est d'une maturité nettement supérieure à la moyenne pour un projet de cette taille. La sécurité est pensée en profondeur : identité patient tirée du jeton, colonnes exposées filtrées côté serveur, RLS sur les 62 tables, `REVOKE` explicite sur les 46 fonctions `SECURITY DEFINER`, CSP appliquée, secrets comparés à temps constant, harnais RLS en CI qui échoue si un test est ignoré. La documentation est abondante et honnête, avec une liste de points ouverts tenue à jour.

Aucun constat **critique** n'a été vérifié. Les risques principaux sont les suivants :

1. **Correction des données** : `useAgenda` et d'autres hooks lisent des tables entières sans pagination, alors que PostgREST plafonne à 1 000 lignes. Passé ce seuil, les séances **à venir** disparaissent sans erreur de l'agenda, de la tournée et des statistiques.
2. **Révocation des accès** : le jeton patient de 30 jours ne peut pas être révoqué (point connu). Désactiver un praticien ne coupe pas ses sessions en cours, et pendant cette fenêtre il peut encore émettre des jetons patient de 30 jours.
3. **Fuites de données hors du périmètre maîtrisé** : le flux ICS exporte l'adresse, le **code portail** et la personne à contacter vers des calendriers tiers, par un jeton permanent passé dans l'URL. Les IP sont conservées sans purge visible.
4. **Tests et exploitation** : plusieurs routes qui contournent la RLS n'ont aucun test, dont une suppression en masse. La production se déploie sur un push `main` sans que le dépôt l'oblige à attendre la CI.

**Décompte** : 0 critique, 4 élevés, 22 moyens, 17 faibles.

---

## 2. Constats par gravité

### Critique (P0)

Aucun constat critique vérifié. Les deux points qui s'en approchent le plus sont E-2 et E-3 (accès à des données de santé non révocable). Ils restent en « Élevée » parce qu'ils supposent d'abord la fuite d'un code ou la compromission d'un compte.

### Élevée (P1)

#### E-1 : Troncature silencieuse des listes à 1 000 lignes : les séances futures disparaissent en premier
- **Où** : `src/hooks/useAgenda.ts:39-42` (`from('seances').select('*').order('date', { ascending: true })`, sans `range`/`limit` ni fenêtre de dates). Même schéma dans `src/hooks/useCoursCollectifs.ts:36-37` (`participations_cours_collectifs` en entier) et `src/hooks/useParticipants.ts:38-41`. Le plafond figure dans `supabase/config.toml:18` (`max_rows = 1000`) et dans `.github/workflows/ci.yml` (`PGRST_DB_MAX_ROWS=1000`, configuration de la cible Clever Cloud).
- **Explication** : PostgREST coupe toute réponse à `max_rows` sans renvoyer d'erreur. Le tri est ascendant, donc ce sont les 1 000 séances **les plus anciennes** qui sont gardées. Les séances récentes et planifiées manquent, alors que le renouvellement automatique des contrats en génère beaucoup. `useAgenda` est consommé par 12 fichiers (agenda, tournée, statistiques, tableau de bord, détection des bilans à planifier). Aucun test ne couvre plus de 1 000 lignes (T-1).
- **Impact** : agenda et tournée incomplets, statistiques fausses, décisions prises sur une liste partielle, comme le cas déjà rencontré où l'écran répondait « planifiez un premier bilan » (`useAgenda.ts:31-34`). Tout cela sans le moindre message d'erreur.
- **Recommandation** : charger les séances par fenêtre de dates (par exemple −3 mois / +6 mois, en filtrant avec `gte`/`lte`) et paginer explicitement avec `.range()` quand une lecture complète est nécessaire. Pour les statistiques, utiliser une agrégation SQL (RPC). Ajouter un garde-fou qui journalise ou signale quand une réponse fait exactement `max_rows` lignes, et un test `tests/db` avec 1 001 séances.
- **Confiance** : élevée sur le code. Moyenne sur la valeur effective de `max_rows` en production (défaut Supabase hébergé : 1 000, non lisible depuis le dépôt).

#### E-2 : Jeton patient de 30 jours, sans aucune révocation (point connu 5/12, confirmé)
- **Où** : `api/_lib/patientAuth.ts:10` (`SESSION_DURATION = '30d'`) et `verifyPatientToken`. `api/patient/me.ts:146-189` ne vérifie que l'existence du participant, ni l'archivage ni un changement de code.
- **Explication** : le jeton HS256 est sans état. Changer le code d'accès, archiver le bénéficiaire ou perdre l'appareil n'invalide pas les jetons déjà émis.
- **Impact** : 30 jours d'accès en lecture (bilans, programme, factures) et en écriture (séances, retours, absences) à un dossier de santé après la fuite d'un code ou la perte d'un téléphone.
- **Recommandation** : ajouter un `participants.session_version` (ou `sessions_revoquees_avant timestamptz`), le mettre dans le jeton (`ver`/`iat`) et le comparer à la base dans `verifyPatientToken`. Une lecture indexée par requête suffit, et `me.ts` lit déjà la ligne participant. Incrémenter cette version à l'archivage et à chaque régénération du code. Réduire la durée (7 jours glissants avec renouvellement).
- **Confiance** : élevée.

#### E-3 : Désactiver un praticien ne coupe ni ses sessions ni sa capacité à émettre des jetons patient
- **Où** : `api/admin.ts:199-203` (`updateUserById(..., { ban_duration })` seul) et `api/_lib/patientSession.ts:70-98` (`accesViaPraticien`).
- **Explication** : le bannissement empêche le rafraîchissement de la session, mais le JWT d'accès déjà émis reste accepté par PostgREST (RLS `auth.uid()`) jusqu'à son expiration (1 h par défaut). Pendant cette fenêtre, le compte peut appeler `/api/patient/session` avec son JWT et obtenir, pour chacun de ses bénéficiaires, un jeton patient valable **30 jours** (E-2). La désactivation se prolonge donc jusqu'à 30 jours sur l'espace patient.
- **Impact** : un compte compromis ou un départ conflictuel garde un accès aux dossiers après sa désactivation.
- **Recommandation** : à la désactivation, appeler aussi `auth.admin.signOut(userId, 'global')`, ou supprimer les sessions et refresh tokens. Dans `accesViaPraticien` et les routes qui authentifient un praticien (`claude.ts`, `supprimer-planifiees.ts`, Edge Functions), vérifier `banned_until` après `getUser` ou lire un indicateur `praticiens.actif`. Avec E-2, incrémenter la version de session des bénéficiaires du praticien désactivé.
- **Confiance** : élevée sur l'absence de révocation. Moyenne sur le comportement exact de `auth.getUser` pour un compte banni (à confirmer sur staging).

#### E-4 : Routes qui contournent la RLS sans aucun test, dont une suppression en masse
- **Où** : `api/seances/supprimer-planifiees.ts` (DELETE par `contrat_id` et `date >= dateMin`), `api/patient/push-subscribe.ts`, `api/patient/retour-seance.ts` : aucune référence dans `api/**/*.test.ts`, `tests/` ni `e2e/`. Les handlers `activite.ts`, `claude.ts` et `structure/data.ts` ne sont couverts que par des e2e sur les chemins nominaux.
- **Explication** : ces fonctions utilisent la clé `service_role`, donc l'autorisation repose entièrement sur leur propre code. La logique de `supprimer-planifiees` n'est pas extraite en `_lib/`, contrairement aux autres routes.
- **Impact** : une régression d'autorisation ou de filtre (par exemple `dateMin` vide, qui vaut « toutes les séances planifiées du contrat ») ne serait détectée par aucun test.
- **Recommandation** : extraire la logique en `api/_lib/suppressionSeancesPlanifiees.ts` et la tester : contrat d'un autre praticien → 403, `dateMin` invalide → 400, doublons dans `contratIds`, seules les séances `planifiee` sont supprimées. Valider `dateMin` avec `dateCivileValide`. Ajouter des tests `_push-subscribe.test.ts` et `_retour-seance.test.ts` sur le modèle de `api/patient/_seance.test.ts`.
- **Confiance** : élevée.

### Moyenne (P2)

| # | Constat | Fichier:ligne | Impact | Recommandation | Confiance |
|---|---|---|---|---|---|
| M-1 | **Flux ICS** : prénom + initiale, **adresse du domicile, code portail, personne à contacter** exportés vers un calendrier tiers. Jeton permanent passé en `?token=`, sans expiration, sans journal d'accès ni rate limit. Absent de `docs/SECURITE.md` | `api/_lib/planningIcs.ts:288-292`, `api/planning/ics.ts` | Données de domicile et d'accès physique chez Google/Apple et dans les journaux d'URL. Une fuite du lien vaut accès permanent | Retirer le code portail et la personne à contacter du flux (les laisser dans l'application), ou les rendre optionnels avec consentement. Ajouter une expiration et une rotation du jeton, journaliser les accès et mettre un rate limit. Documenter le flux dans SECURITE.md | Élevée |
| M-2 | **Rate limits non atomiques et ouverts en cas d'erreur** : vérification puis insertion séparées, `count ?? 0` laisse passer quand le comptage échoue, et `/api/claude` ne compte qu'après la réponse d'Anthropic | `api/_lib/patientAuth.ts:64-71`, `api/_lib/rateLimit.ts`, `api/claude.ts:39,131` | Rafale parallèle au-delà du plafond. Une panne de la base désactive la protection contre la force brute | Fonction SQL atomique (`INSERT ... RETURNING` + comptage dans la même transaction, ou compteur `ON CONFLICT DO UPDATE`). Fermer sur erreur pour la connexion patient. Compter `/api/claude` avant l'appel | Élevée |
| M-3 | **Limite de connexion par IP seule** : un bloc IPv6 donne des adresses quasi illimitées | `api/_lib/patientAuth.ts:55-71` | Force brute distribuée sur l'espace de 31^8 codes, lente mais réelle face à des codes qui n'expirent pas | Regrouper les IPv6 par /64, ajouter un plafond global (par exemple N échecs/minute toutes IP confondues avec alerte Sentry) et un plafond par code tenté | Moyenne |
| M-4 | **Routes patient sans rate limit** : `seance`, `retour-seance`, `push-subscribe`, `me`. Chaque appel à `me` ajoute une ligne à `audit_logs`, qui est append-only | `api/patient/*.ts` (seul `activite.ts` importe un rate limit) | Remplissage illimité de `retours_seance`, `push_subscriptions` et `audit_logs` par un seul jeton | Étendre `checkActiviteRateLimit` à ces routes (budget par participant et par route) | Élevée |
| M-5 | **`analyser-seance` sans plafond par praticien** (connu) | `supabase/functions/analyser-seance/index.ts:17-19` | Épuisement du crédit Anthropic par un compte compromis | Réutiliser `claude_rate_limit` dans l'Edge Function (insertion `service_role`) | Élevée |
| M-6 | **`endpoint` Web Push arbitraire**, sans plafond du nombre d'abonnements | `api/patient/push-subscribe.ts:43-48` | Le cron envoie des POST vers une URL choisie par le détenteur d'un jeton (SSRF restreint), et la table grossit sans borne | Liste d'hôtes de services push admis (FCM, Mozilla, Apple, WNS), `https:` obligatoire, au plus 5 abonnements par participant | Élevée (impact faible) |
| M-7 | **IP et journaux conservés sans purge** visible : `patient_login_attempts`, `structure_access_logs`, `claude_rate_limit`, `patient_activite_rate_limit`, `audit_logs.ip` | migrations (aucune purge), `api/cron/rappels.ts` (aucune tâche de purge) | Non-conformité RGPD sur la durée de conservation, croissance continue | Tâche de purge dans le cron (par exemple tables de rate limit > 24 h, IP d'audit pseudonymisées après 12 mois), documentée | Moyenne (un pg_cron hors dépôt peut exister) |
| M-8 | **Rechargements complets répétés** : `useParticipants()` (participants + `bilans(*)` + `programmes(*)`) appelé dans 27 fichiers, y compris dans `useAgenda` | `src/hooks/useParticipants.ts:38-41`, `src/hooks/useAgenda.ts:35` | Trafic et latence sur mobile, états divergents entre écrans | Contexte partagé ou TanStack Query (cache et dédoublonnage), sélection de colonnes par écran | Élevée |
| M-9 | **`/api/patient/me` séquentiel** : environ 6 allers-retours après le `Promise.all`. `allSpRes` lit toutes les `seances_patient` pour les compter | `api/patient/me.ts:198,202,240-300` | Latence perçue par le patient, croissance en O(n) | Regrouper en `Promise.all`, comptage agrégé (RPC `group by programme_id`) | Élevée |
| M-10 | **Cron des rappels** : N+1 par séance, envoi **avant** l'insertion de dédoublonnage (deux exécutions concurrentes envoient deux fois), dates « aujourd'hui/demain » en UTC | `api/cron/rappels.ts:255-256,288-305,317-318` | Doublons de notifications, rappels manqués autour de minuit (heure de Paris) | Insérer d'abord dans `rappels_envoyes` avec `ON CONFLICT DO NOTHING RETURNING`, et n'envoyer que si une ligne est créée. Utiliser `dateParisCivile`. Lire `rappels_envoyes` en lot | Moyenne |
| M-11 | **Précache PWA de tous les chunks**, dont trois bibliothèques PDF front | `vite.config.ts:51`, `package.json` (`@react-pdf/renderer`, `jspdf`, `html2canvas`, `pdfmake`) | Téléchargement lourd pour les patients sur mobile | Exclure les chunks PDF et praticien du précache (`globIgnores` ou cache à l'exécution), converger vers une seule bibliothèque PDF | Moyenne |
| M-12 | **Handlers non typés, pas de validation par schéma** (`req: any`) | tous les fichiers `api/*.ts`, 36 `any` hors tests | Validations incomplètes ou incohérentes d'une route à l'autre | Schémas zod par route ou par type d'action, partagés avec `src/lib/patientApi.ts` | Élevée |
| M-13 | **Code répété** : bloc `getServiceClient` + 500, `enTetesCors` (3 Edge Functions), `VISIBILITE_DEFAULT` (3 copies) | `api/patient/me.ts:36`, `src/components/participant/ModalEspacePatient.tsx:9`, `src/lib/mappers.ts:107` | Divergence lors d'une correction | Helper `avecClientService(handler)`, module CORS partagé, constante unique | Élevée |
| M-14 | **Composants de plus de 1 000 lignes** : `ParticipantProfile` 1 506, `ParticipantForm` 1 381, `StatsPage` 1 371, `ProgrammeWizard` 1 032, `AgendaV2Page` 1 029 | `src/pages`, `src/components` | Maintenance difficile, non testés (T-3) | Découper par onglet ou étape (le modèle `fiche-beneficiaire/` existe déjà), extraire la logique en `src/lib` | Élevée |
| M-15 | **Le backend importe le front** | `api/structure/data.ts:13` (`../../src/lib/profilPortail.js`) | Une modification front peut casser une route serveur et son empaquetage | Déplacer le module partagé dans un dossier `shared/` explicite et outiller la règle | Élevée |
| M-16 | **Plafond de 12 fonctions atteint** : routes à dispatch (`activite`, `admin`, `session`) | `api/` (12/12) | Surface d'autorisation mutualisée, tests plus difficiles | Passer au plan Pro, ou utiliser un routeur unique `api/[...route].ts` avec des modules par action | Élevée |
| M-17 | **Aucun test de composant ou de hook React** | `vitest.config.ts` (`environment: 'node'`) | La logique des hooks (E-1) n'est vérifiée que par l'e2e | Testing Library + jsdom pour les hooks critiques (`useAgenda`, `useParticipants`) | Élevée |
| M-18 | **Aucune mesure de couverture** | `vitest.config.ts`, `package.json` | Les angles morts (E-4) passent inaperçus | `@vitest/coverage-v8`, seuil sur `api/` et `src/lib` | Élevée |
| M-19 | **Règle `retries: 0` non respectée** : e2e 06, 07, 11 (connexion patient par l'interface) et 09, sans `describe.configure({ retries: 0 })` alors que la CI fixe `retries: 1` | `e2e/06-connexion-patient.spec.ts`, `e2e/07-seance-coche-exercice.spec.ts`, `e2e/11-rappels-patient.spec.ts`, `playwright.config.ts:45` | Consommation du quota de 5 connexions/15 min, risque de 429 en cascade, contraire à `CLAUDE.md` | Ajouter `test.describe.configure({ retries: 0 })` dans ces fichiers | Élevée |
| M-20 | **Scénarios de sécurité négatifs non testés** : bénéficiaire archivé, praticien banni, rafale sur le rate limit | `tests/security/`, `api/**/_*.test.ts` | Régressions sur E-2, E-3 et M-2 non détectées | Cas dédiés dans le harnais RLS et en unitaires | Élevée |
| M-21 | **Documentation inexacte** : `README.md:47` (« prénom + année » au lieu de 8 caractères aléatoires), `README.md:58` (route `login` disparue). Flux ICS et durées de conservation non documentés | `README.md`, `docs/SECURITE.md` | Mauvaise compréhension du modèle de sécurité par un nouvel arrivant ou un auditeur | Corriger le README, ajouter le flux ICS et la politique de conservation à SECURITE.md | Élevée |
| M-22 | **Production non conditionnée à la CI dans le dépôt** : push `main` → déploiement de production Vercel immédiat, l'e2e tourne ensuite sur staging. **Migrations appliquées à la main**, sans contrôle de dérive | `CLAUDE.md` (Déploiement), `.github/workflows/ci.yml`, `CHECKLIST_RELEASE.md` | Une régression atteint la production avant tout test e2e. Dérive possible entre le schéma du dépôt et la production | Protection de branche avec checks requis (à vérifier dans GitHub), ou « Ignored Build Step » Vercel conditionné à la CI. Job planifié qui compare `pg_dump --schema-only` de la production avec la baseline + migrations | Moyenne (la protection de branche n'est pas visible depuis le code) |

### Faible (P3)

| # | Constat | Fichier:ligne | Recommandation | Confiance |
|---|---|---|---|---|
| F-1 | Journal d'audit alimenté par un `participantId` du corps de la requête, non vérifié | `api/seances/supprimer-planifiees.ts:35,72` | Vérifier que le participant appartient au praticien, ou le déduire des contrats | Élevée |
| F-2 | `dateMin` non validé (une chaîne vide supprime toutes les séances planifiées des contrats), doublons dans `contratIds` → 403 | `api/seances/supprimer-planifiees.ts:37,51` | `dateCivileValide(dateMin)`, dédoublonner `contratIds` | Élevée |
| F-3 | `insErr.details` journalisé : il peut contenir la ligne refusée, donc des valeurs de santé | `api/patient/retour-seance.ts:104` | Journaliser `code` et `message` seulement | Élevée |
| F-4 | Nettoyage Sentry par liste noire (`authorization`, `cookie`) : `x-structure-token` et `x-cron-secret` ne sont pas retirés | `api/_lib/sentry.ts:39` | Liste blanche d'en-têtes, ou suppression de `event.request.headers` | Faible (dépend de ce que le SDK attache) |
| F-5 | `resoudreOrigineApp` retombe sur `x-forwarded-host` si `APP_URL` est absent | `api/admin.ts:310-318` | Rendre `APP_URL` obligatoire en production | Élevée (impact faible : réservé aux admins, liste de redirections Supabase) |
| F-6 | `code_acces`, `token_acces` et `token_planning_ics` tirés côté client, sans CHECK de forme ou de longueur en base | `src/hooks/useParticipants.ts:70`, `src/hooks/useStructures.ts:74`, migrations | CHECK SQL (`code_acces ~ '^[2-9A-HJKMNP-Z]{8}$'`, longueur minimale des jetons), ou génération côté base | Élevée |
| F-7 | Envoi de facture vers une adresse libre, sans plafond d'envois | `supabase/functions/facturation-envoi/index.ts:96` | Plafond quotidien par praticien | Élevée |
| F-8 | `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS TO anon, authenticated` hérité. Atténué : 46/46 fonctions `SECURITY DEFINER` ont un `REVOKE` | `supabase/migrations/20260528000000_baseline_schema_prod.sql:3849-3850` | Migration `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, public` | Élevée |
| F-9 | Erreurs d'insertion ignorées (`logAuditEvent`, `recordLoginAttempt`, DELETE de `push-subscribe`) | `api/_lib/patientAuth.ts`, `api/patient/push-subscribe.ts` | Journaliser l'échec (Sentry), au minimum pour l'audit | Élevée |
| F-10 | Champ historique `messagePierre` (prénom d'un praticien dans le modèle) maintenu en double | `api/patient/me.ts:215`, `src/lib/mappers.ts:125-130` | Migration de données vers `messagePraticien`, puis retrait | Élevée |
| F-11 | Politiques `orga_*` nommées d'après les organisations retirées | baseline:2780 | Les renommer à la prochaine migration RLS | Élevée |
| F-12 | `analyser-seance` sur `deno.land/std@0.168.0` (`serve` obsolète) et `esm.sh` | `supabase/functions/analyser-seance/index.ts:21-22` | `Deno.serve` + `deno.json` comme les autres fonctions | Élevée |
| F-13 | Nettoyage de `e2e/09` par fenêtre de temps, sans filtre par IP | `e2e/09-rate-limit-connexion-patient.spec.ts` | Filtrer aussi par l'IP du runner (règle « filtre explicite » de CLAUDE.md) | Élevée |
| F-14 | Codes patient et jeton structure de staging dans `vars` (non masqués) et non dans `secrets` | `.github/workflows/ci.yml`, `security.yml` | Les passer en `secrets` | Élevée |
| F-15 | Actions GitHub épinglées par tag (`@v4`, `@v2`) sur un dépôt public dont les jobs reçoivent des secrets | `.github/workflows/*.yml` | Épingler par SHA (Dependabot sait les mettre à jour) | Élevée |
| F-16 | `docs/SECURITE.md:69` cite `api/organisation` (renommée `api/admin`). Pas de contrat d'API formalisé | `docs/SECURITE.md` | Corriger. Décrire les routes (OpenAPI léger ou tableau) | Élevée |
| F-17 | Icône PWA unique `icon-horizon.png.png` déclarée en 192 et 512 | `vite.config.ts:43-45` | Fournir les vraies tailles, corriger l'extension | Élevée |

---

## 3. Analyse par axe

### 3.1 Architecture
- **Bien fait** : trois espaces nettement séparés (praticien sous RLS, patient et structure par routes serveur `service_role`). Logique métier pure dans `src/lib` et `api/_lib`, testée. Règle « aucune requête dans `pages/` et `components/` » vérifiée par test. Facturation protégée en base (triggers d'inaltérabilité, numérotation). Préparation sérieuse de la cible HDS (`clevercloud/`, répétition en CI).
- **À améliorer** : pas d'état serveur partagé côté client (M-8, E-1). Le plafond de 12 fonctions force des routes à dispatch (M-16). Le backend importe le front (M-15). Les secrets d'accès sont générés côté client sans contrainte en base (F-6). Les gros composants (M-14) concentrent la dette.

### 3.2 Sécurité
- **Bien fait** : voir le résumé. Également : algorithme JWT épinglé, codes tirés par CSPRNG sans biais, jeton de facture stocké sous forme d'empreinte, pseudonymisation des prompts IA par liste blanche, plafond et cadrage système du prompt, filtrage fin de ce que voient le patient et la structure, en-têtes HTTP complets, gitleaks et `npm audit` bloquants.
- **Priorités** : révocation (E-2, E-3), flux ICS (M-1), solidité des rate limits (M-2 à M-5), purge des IP (M-7). Les points ouverts connus de `docs/SECURITE.md` (HDS, MFA praticien, sous-traitants IA et e-mail, dépôt public) restent valables et ne sont pas repris en détail ici.

### 3.3 Performance
- E-1 (troncature) est autant un défaut de correction que de performance. Suivent M-8 (rechargements), M-9 (`/me` séquentiel), M-10 (N+1 du cron) et M-11 (précache PWA).
- Les index des tables de rate limit et d'audit sont présents et adaptés aux requêtes.

### 3.4 Tests
- Socle solide : environ 120 fichiers de tests unitaires et de base, harnais RLS strict, e2e sur le vrai Preview, répétition de la cible HDS.
- Trous : routes `service_role` non testées (E-4), pas de test de composant ou de hook (M-17), pas de couverture mesurée (M-18), scénarios de sécurité négatifs absents (M-20), règle `retries: 0` non appliquée (M-19), pas de volumétrie (E-1).

### 3.5 Bonnes pratiques et documentation
- Conventions du projet bien suivies (français, commentaires qui expliquent le pourquoi, migrations idempotentes avec bloc de contrôle final, séparation `dependencies`/`devDependencies` vérifiée en CI).
- À traiter : validation par schéma (M-12), duplication (M-13), ESLint complet hors CI (point connu 8), README inexact (M-21), CI/CD (M-22, F-14, F-15).
- Les commentaires d'historique sont précieux mais très longs. Basculer les décisions structurantes en ADR (`docs/adr/`) allégerait le code.

---

## 4. Plan d'action priorisé

| Ordre | Action | Constats | Effort |
|---|---|---|---|
| 1 | Fenêtrer et paginer les lectures de séances et de participations. Agrégations SQL pour les statistiques. Garde-fou « réponse = max_rows ». Test à 1 001 lignes | E-1 | Moyen |
| 2 | Révocation des sessions : `session_version` sur `participants` vérifiée dans `verifyPatientToken`, incrémentée à l'archivage, au changement de code et à la désactivation du praticien. `signOut` global à la désactivation. Vérifier `banned_until` dans `accesViaPraticien`. Raccourcir la durée du jeton | E-2, E-3 | Moyen |
| 3 | Tests et durcissement de `supprimer-planifiees` (extraction en `_lib`, validation de `dateMin`, participant vérifié), tests de `push-subscribe` et `retour-seance` | E-4, F-1, F-2 | Petit |
| 4 | Flux ICS : retirer le code portail et la personne à contacter, expiration et rotation du jeton, journal d'accès et rate limit, documentation | M-1 | Petit |
| 5 | Rate limits atomiques (fonction SQL), fermés sur erreur pour la connexion, regroupement IPv6 par /64 et plafond global, extension aux routes patient et à `analyser-seance`, contrôle de l'`endpoint` push | M-2 à M-6 | Moyen |
| 6 | Purge planifiée des IP et des tables de rate limit, politique de conservation documentée | M-7, D-3 | Petit |
| 7 | CI/CD : checks requis avant le déploiement de production, contrôle de dérive du schéma, `secrets` au lieu de `vars`, actions épinglées par SHA, `retries: 0` sur les e2e patient | M-22, F-14, F-15, M-19 | Petit |
| 8 | Couche de données client (TanStack Query ou contexte) et parallélisation de `/api/patient/me` | M-8, M-9 | Moyen à grand |
| 9 | Cron : dédoublonnage avant l'envoi, dates de Paris, lectures en lot | M-10 | Petit |
| 10 | Qualité : schémas zod aux entrées, factorisation (client service, CORS, constantes), découpage des composants de plus de 1 000 lignes, module `shared/` | M-12 à M-16 | Grand (progressif) |
| 11 | Tests : couverture mesurée avec seuil, Testing Library pour les hooks critiques, scénarios de sécurité négatifs | M-17, M-18, M-20 | Moyen |
| 12 | Documentation et petits nettoyages : README, SECURITE.md, PWA (précache, icônes), `analyser-seance` sur `Deno.serve`, CHECK de forme des secrets, révocation des privilèges par défaut | M-11, M-21, F-3 à F-17 | Petit |

---

## 5. Signalements spécifiques

- **Changements visibles côté desktop** : cette revue n'a rien modifié. Plusieurs recommandations changeraient le comportement visible pour le praticien sur desktop et devront être annoncées comme telles le moment venu : fenêtre de l'agenda et des statistiques (E-1), déconnexion forcée d'un compte désactivé (E-3), contenu du flux ICS (M-1), rate limits plus stricts (M-2 à M-5).
- **Données de santé** : aucun nom de bénéficiaire, e-mail, téléphone ni secret n'est reproduit dans ce rapport. Les seuls secrets trouvés dans le dépôt sont des gabarits factices (`.env.example`).
- **Limites de la revue** : configuration hébergée non observable (Supabase `max_rows`, protection de branche, pg_cron en production, inscriptions fermées). Aucun test n'a été exécuté. Le front a été revu par échantillonnage (hooks, couche d'accès, configuration), pas écran par écran.
