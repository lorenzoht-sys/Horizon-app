# Socle Clever Cloud (migration HDS)

Préparation de la migration d'Horizon de Supabase + Vercel vers Clever Cloud.
**Rien dans ce dossier n'est actif** : la production reste sur Vercel et
Supabase tant que la bascule n'a pas été décidée. Inventaire de départ : doc
« Horizon : inventaire Supabase avant migration HDS vers Clever Cloud ».

**Cible révisée (décembre 2026)** : l'hébergeur demande un environnement HDS
**unifié** (application, base et stockage dans la même zone) et recommande
Better Auth, dans le serveur, à la place d'un add-on Keycloak. Cadrage :
[`BETTER-AUTH.md`](BETTER-AUTH.md). Les sections Keycloak ci-dessous restent
valables tant que le choix n'est pas acté.

**Cible retenue dans le code (1er janvier 2027)** : ni Better Auth ni Keycloak. L'application lance elle-même
Supabase Auth et PostgREST, les deux logiciels libres (licence MIT) qui font déjà tourner Horizon chez Supabase
(`serveur/moteurs.mjs`, `MOTEURS_INTERNES=1`, éteint par défaut). Le front, `api/admin.ts` et les mots de passe ne
changent pas. Installation pas à pas : [`GUIDE.md`](GUIDE.md). Parcours complet rejoué par la CI (job
`connexion-cible`) sur l'image réelle. Les sections Keycloak et « fournisseur d'identité » ci-dessous décrivent les
options précédentes, à retirer une fois la recette validée.

## Contenu

| Fichier | Rôle | État |
| --- | --- | --- |
| `Dockerfile.app` | image unique front statique + 12 routes `api/` | prêt, non construit sur Clever Cloud |
| `serveur/serveur.mjs` | serveur HTTP (port 8080) qui exécute les routes Vercel sans les modifier et applique les en-têtes de `vercel.json` | testé (`npm run test:clever`) |
| `serveur/compatVercel.mjs` | `req.query`, `req.body`, `res.status().json()/send()` ; garde la dernière IP de X-Forwarded-For | testé |
| `serveur/cron.mjs` | tâche horaire (HH:15) si `pg_cron` est absent, instance 0 seulement, désactivée par défaut | testé |
| `tsconfig.api-build.json` | compile `api/` vers `dist-api/` (12 routes recensées) | vérifié |
| `postgrest/` | image PostgREST figée + variables | prêt |
| `sql/01_compat_auth.sql` | schéma `auth` minimal : `auth.uid()`, `auth.users` (id + e-mail, aucun mot de passe) | testé sur PostgreSQL 16 |
| `scripts/nettoyer-dump.mjs` | retire d'un dump Supabase ce qui ne se restaure pas ailleurs | testé |
| `scripts/repetition.sh`, `sql/02_controle_repetition.sql`, `scripts/repetition-http.test.mjs` | répétition à blanc de la migration du schéma, avec contrôles de RLS | rejouée par la CI |
| `serveur/compatDeno.mjs`, `stockageS3.mjs`, `relais.mjs` | Edge Functions, stockage Cellar, relais PostgREST | testés |
| `serveur/moteurs.mjs`, `courriels/` | connexion des praticiens et PostgREST lancés dans l'application, relancés en cas d'arrêt ; e-mails d'invitation et de mot de passe oublié | vrais logiciels essayés en CI |
| `scripts/preparer-base.sh`, `scripts/variables-application.mjs`, `scripts/verifier-cible.mjs` | rôles de la base neuve ; variables à coller dans la console ; contrôle d'une adresse déployée, sans compte | rejoués par la CI ; jamais lancés sur Clever Cloud |
| `serveur/jetonPraticien.mjs` | vérification locale du jeton praticien (RS256 par JWKS ou HS256 par secret, jamais les deux), derrière `client.auth.getUser` | testé avec des jetons signés en local ; jamais confronté à un vrai Keycloak |
| `serveur/repriseFactures.mjs`, `sql/03_facture_pdf_sans_pg_net.sql` | génération des PDF de factures sans `pg_net` ni Vault : l'application reprend les factures validées sans PDF et appelle la fonction `facturation-pdf` | testés ; le SQL est rejoué par la répétition à blanc |
| `scripts/transferer-base.sh`, `scripts/comparer-bases.sh`, `sql/04_apres_restauration.sql` | transfert de la base (structure, comptes réduits à l'identifiant et à l'e-mail, données, puis index, triggers et RLS) et comparaison des deux bases, table par table, en nombre de lignes et en contenu | rejoués par la CI vers une base sans superutilisateur ; jamais lancés contre Supabase |
| `scripts/fichier-base.sh` | structure complète de la base en UN fichier SQL, à jouer dans une base vide (recette, lecture du schéma) ; sans donnée. Le dernier fichier se télécharge sur la page d'une exécution de la CI (artefact `horizon-base`) | installé et comparé par la CI à chaque PR |
| `sql/05_service_role_sans_bypassrls.sql` | repli si `service_role` ne peut pas recevoir l'attribut `BYPASSRLS` : une politique réservée à ce rôle sur chaque table | testé en local (PostgreSQL 16) ; à n'utiliser que si le support refuse l'attribut |
| `QUESTIONS-SUPPORT.md` | message prêt à envoyer au support Clever Cloud | à envoyer par Lorenzo |
| `BETTER-AUTH.md` | cadrage de la connexion des praticiens par Better Auth, dans le serveur | note, rien de codé |
| `scripts/copier-factures.mjs` | copie des PDF de factures du stockage Supabase vers Cellar, contrôlée par empreinte SHA-256 ; sans `--executer`, compare sans rien écrire | testé contre de faux services, jamais lancé sur des données réelles |

## Répétition à blanc (rejouable, données fictives)

`PGURI=postgresql://… clevercloud/scripts/repetition.sh` reconstruit la base sur un PostgreSQL standard **vide et jetable** (le script refuse une base qui contient déjà des tables) :

1. rôles `anon`, `authenticated`, `service_role` ;
2. `sql/01_compat_auth.sql` ;
3. les migrations de `supabase/migrations/`, nettoyées par `scripts/nettoyer-dump.mjs` (les politiques du schéma `storage` sont retirées) ;
4. `sql/02_controle_repetition.sql` : deux praticiens et deux bénéficiaires fictifs, puis 8 contrôles (cloisonnement en lecture et en écriture, usurpation d'identité refusée, garde-fou RGPD, rôle `anon` sans accès, rôle serveur, RLS sur toutes les tables).

Bilan affiché par le script (migrations : étape 3/5 ; tables, politiques, fonctions et triggers : étape 5/5), sur PostgreSQL 17 (job `repetition-cible` de la CI) :

| État | Migrations | Tables (toutes avec RLS) | Politiques | Fonctions | Triggers |
| --- | --- | --- | --- | --- | --- |
| relevé du 12/11/2026 (ancien chiffre, pour mémoire) | 35 | 62 | 135 | 52 | 64 |
| `main` au 14/12/2026 (commit `ac14828`) | 52 | 56 | 121 | 67 | 70 |
| après les PR de nettoyage #269 à #276 (branche d'intégration `claude/integration-nettoyage`, PR #275, commit `8963caa` : elle réunit #269 à #274 et #276, qui ne touche pas au schéma) | 58 | 53 | 120 | 67 | 70 |
| `main` au 15/12/2026 (commit `5cd6072`) | 61 | 53 | 114 | 69 | 70 |
| `main` au 16/12/2026 (commit `25e8a05`, après les PR #304 à #306 qui regroupent les règles d'accès) | 64 | 53 | 67 | 69 | 70 |
| `main` au 16/12/2026, soir (commit `ea5ca62`, après la PR #308 : une seule règle, celle du bénéficiaire, sur dix tables) | 65 | 53 | 57 | 69 | 70 |

Les lignes du 14/12 ont été relevées dans les journaux de la CI (runs du 05/12 sur `main` et du 12/12 sur l'intégration) ; elles concordent avec `docs/CARTOGRAPHIE-DONNEES.md` régénéré sur chacune des deux branches. Celle du 15/12 vient du job `repetition-cible` sur `main` après la fusion de ces PR ; celles du 16/12, du même job sur le dernier commit des PR #306 et #308, dont le contenu est identique à `main` après leur fusion (le job a échoué sur `main` le 16/12 au soir, faute d'avoir pu télécharger l'image PostgreSQL : limite de Docker Hub). Les fichiers `README.md` et `SETUP_STAGING.md` du dossier des migrations ne sont pas comptés.

**Nouvelle table `limites_debit` (PR #272).** Elle remplace les trois tables de limites de débit (connexion patient, assistant, activité patient). RLS activée et **forcée**, **aucune politique** : elle n'est accessible qu'à `service_role` (aucun droit pour `anon` ni `authenticated`). Sur la cible, si `service_role` n'a pas `BYPASSRLS`, rejouer `sql/05_service_role_sans_bypassrls.sql` **après** sa création, sinon le serveur ne pourrait pas s'en servir.

La PR #272 se déploie en **deux étapes** (création de la table, puis, après déploiement du code et au moins une heure plus tard, retrait des anciennes tables). Les deux étapes doivent être appliquées en production **avant** le transfert final, pour que la base transférée ait le schéma du code déployé sur Clever Cloud. Elles l'ont été le 15/12/2026.

Le job `repetition-cible` de la CI la rejoue à chaque PR sur **PostgreSQL 17**, puis démarre PostgREST (même image que `postgrest/`) et vérifie le chemin complet du front praticien, serveur Node → `/rest/v1` → PostgREST → RLS, avec des jetons signés (`scripts/repetition-http.test.mjs`).

Depuis le 16/11/2026, le même job enchaîne sur le **transfert** : la base ainsi construite, complétée du jeu fictif du staging (`scripts/seed-staging.sql`), est copiée par `scripts/transferer-base.sh` vers une base neuve qui appartient à un utilisateur **sans droit de superutilisateur**, comme celui d'un add-on. PostgREST lit ensuite cette base transférée. Un second PostgREST est lancé en mode « fournisseur d'identité » (voir « Clés des jetons »).

Écart relevé : la production Supabase est en **PostgreSQL 17** (privilège `MAINTAIN`). Choisir la version 17 pour l'add-on.

## Transfert de la base

`pg_dump | psql` ne suffit pas, pour trois raisons relevées en le répétant :

1. **Les triggers.** Des données rejouées sur un schéma complet déclenchent les triggers : identité du praticien réécrite depuis `auth.uid()` (NULL hors requête), garde-fou RGPD, numérotation et inaltérabilité des factures. Les désactiver demande d'être superutilisateur. Le script rejoue donc les trois sections de `pg_dump` dans l'ordre (structure, données, puis index, contraintes, triggers et politiques) : les triggers n'existent pas encore quand les lignes arrivent.
2. **`CREATE SCHEMA public`**, émis par `pg_dump --schema=public`, arrêtait la restauration à la première instruction. Le nettoyeur le retire.
3. **Le trigger de `auth.users`** (`trg_auth_users_role_par_defaut`) n'est pas dans un dump du schéma `public`. `sql/04_apres_restauration.sql` le recrée et vérifie que la RLS est active partout.

```bash
SOURCE_URI=postgresql://…supabase…  CIBLE_URI=postgresql://…clever-cloud… \
CIBLE=staging  clevercloud/scripts/transferer-base.sh
```

La source n'est que lue (transactions en lecture seule). La cible doit être vide, sinon le script refuse. Les données passent par un tube, sans fichier sur le poste. De `auth.users` ne sortent que l'identifiant, l'e-mail et la date de création. Le script se termine par `comparer-bases.sh` et sort en erreur au moindre écart ; cette comparaison se relance seule, autant de fois que voulu, et n'affiche que des noms de tables et des nombres.

En production : application en maintenance pendant le transfert. Les trois sections sont lues l'une après l'autre ; une écriture entre deux lectures ferait échouer la comparaison (rien n'est abîmé : on vide la cible et on recommence). `pg_dump` et `psql` doivent être au moins en version 17.

## Clés des jetons

PostgREST vérifie deux sortes de jetons : ceux des praticiens, et le jeton `service_role` qu'utilisent les routes `api/` et les Edge Functions (`SUPABASE_SERVICE_ROLE_KEY`).

- **Connexion gérée par l'application** (secret partagé, HS256) : un seul secret signe les deux. `PGRST_JWT_SECRET` = `AUTH_JWT_SECRET`.
- **Fournisseur d'identité** (Keycloak, RS256) : le serveur n'a pas la clé privée du fournisseur et ne peut donc pas signer son propre jeton avec elle. `PGRST_JWT_SECRET` reçoit un jeu de **deux clés** (JWKS) : la clé publique du fournisseur, et une clé symétrique (`"kty": "oct"`) propre au serveur, qui signe le jeton `service_role` en HS256. Vérifié contre le vrai PostgREST par `scripts/repetition-jwks.test.mjs` : les deux jetons passent ; sont refusés un jeton HS256 signé avec la clé publique (confusion d'algorithme), un jeton du fournisseur émis pour un autre client, et un jeton signé par une autre clé. Côté serveur, `AUTH_ISSUER` et `AUTH_AUDIENCE` sont **obligatoires** avec `AUTH_JWKS_URL` (le serveur refuse de démarrer sans).

Dans les deux cas, le jeton `service_role` se fabrique une fois, hors du dépôt, et se pose en variable de l'application. Il porte `"role": "service_role"`, une date d'expiration, et la même audience que les jetons des praticiens quand `PGRST_JWT_AUD` est réglé. Qui détient la clé du serveur détient l'accès complet à la base : elle se traite comme la clé `service_role` d'aujourd'hui.

## Faits dans le serveur, sans modifier l'application

Le front, les routes `api/` et les Edge Functions gardent leur code. Le serveur reprend les chemins qu'appelle `supabase-js` :

| Chemin | Rôle | Fichier | Activé par |
| --- | --- | --- | --- |
| `/api/*` | les 12 routes | `compatVercel.mjs` | toujours |
| `/functions/v1/<nom>` | les Edge Functions du dépôt (4 au 14/12/2026), lues en TypeScript par Node (>= 22.18) | `compatDeno.mjs`, `crochetsModules.mjs` | toujours |
| `/rest/v1/*` | relais vers PostgREST, préfixe retiré | `relais.mjs` | `POSTGREST_URL` |
| `/storage/v1/object/factures/*` | téléchargement d'une facture par le praticien, après contrôle par la RLS de `factures` | `relais.mjs` | `POSTGREST_URL` et Cellar |
| `client.storage` côté serveur | écriture, lecture (S3, signature V4) et lien de téléchargement ; fichiers chiffrés avant le dépôt | `stockageS3.mjs`, `chiffrementFichiers.mjs`, `clientCompat.mjs` | `CELLAR_ADDON_HOST`, `CELLAR_ADDON_KEY_ID`, `CELLAR_ADDON_KEY_SECRET`, `STOCKAGE_CLES` |
| `/storage/v1/signe/*` | téléchargement par lien signé à durée limitée (bénéficiaire, payeur), déchiffré au passage | `relais.mjs`, `chiffrementFichiers.mjs` | Cellar et `STOCKAGE_CLES` |

`SUPABASE_URL` (lu par les routes et les fonctions) vaut alors l'adresse de l'application elle-même, puisqu'elle sert `/rest/v1`.

Sans ces variables, rien ne change : le stockage Supabase reste utilisé, ce qui permet une recette par étapes. Tests : `node --test clevercloud/serveur/*.test.mjs` (job `serveur-clevercloud` de la CI). La signature S3 est vérifiée par les exemples de la documentation AWS ; elle reste à confirmer contre Cellar en recette (région, adressage par chemin).

## Ce qui reste à faire (PR suivantes, chacune derrière un interrupteur)

1. **Front praticien → Keycloak** : **préparé derrière l'interrupteur de build `VITE_AUTH_FOURNISSEUR=keycloak`** (éteint par défaut, voir « Connexion des praticiens par Keycloak » plus bas). Tous les appels `supabase.auth.*` du front passent par `src/lib/auth/` (fournisseur `supabase` : appels d'origine ; fournisseur `keycloak` : OIDC, code d'autorisation + PKCE, `oidc-client-ts`), et le jeton Keycloak est transmis à `supabase-js` par son option `accessToken`. Reste : la recette contre un vrai Keycloak (jamais fait), et l'import des praticiens avec leurs UUID. Côté serveur, six points vérifient le jeton du praticien par `supabase.auth.getUser` (`api/claude.ts`, `api/_lib/adminAuth.ts`, `api/_lib/patientSession.ts`, `api/seances/supprimer-planifiees.ts`, et les fonctions `analyser-seance` et `facturation-envoi`) : **traité** par `serveur/jetonPraticien.mjs`, qui vérifie le jeton localement derrière le même appel (`AUTH_JWKS_URL` pour Keycloak, ou `AUTH_JWT_SECRET` pour une connexion gérée par l'application ; `AUTH_ISSUER` et `AUTH_AUDIENCE` obligatoires en mode JWKS). Ces six points gardent leur code, quel que soit le fournisseur retenu. Reste côté serveur : `api/admin.ts`, qui utilise l'API d'administration des comptes (liste, invitation, mise à jour) et répond par un refus explicite sur la cible tant qu'elle n'est pas branchée sur le fournisseur. À y faire : lister les comptes et inviter par l'API d'administration de Keycloak (`/admin/realms/<realm>/users`, puis `execute-actions-email` avec `UPDATE_PASSWORD` pour l'invitation), en créant l'utilisateur Keycloak avec l'UUID déjà attribué en base, sous un compte de service au rôle `manage-users` limité au realm.
2. **`public.declencher_pdf_facture`** : seule fonction qui utilisait `pg_net` et Vault. Traité sans dépendre de l'add-on : `sql/03_facture_pdf_sans_pg_net.sql` neutralise le corps de la fonction sur la cible, et `REPRISE_FACTURES_PDF=1` fait générer les PDF par l'application (passage toutes les 15 s, instance 0, nouvel essai en cas d'échec). Reste la recette sur la cible : valider une facture, vérifier que son PDF arrive dans Cellar.
3. **Copie des PDF** du bucket Supabase vers Cellar : le script existe (`scripts/copier-factures.mjs`, liste tirée de `factures.pdf_path`, relecture et empreinte de chaque fichier, aucun écrasement). Reste à le lancer en recette, puis à la bascule, par Lorenzo.
4. **Services externes** : décision sur Anthropic et Resend, qui reçoivent des données de santé. Pour Resend, le code n'envoie plus le PDF des factures depuis le 03/12/2026 (PR #259 : lien personnel valable 30 jours, servi par la fonction `facture-lien`) ; déploiement en production à confirmer. L'e-mail porte encore l'adresse du destinataire, le nom du praticien, le montant, la période et la mention d'un suivi en activité physique adaptée.

## Connexion des praticiens par Keycloak (front)

Interrupteur de build : `VITE_AUTH_FOURNISSEUR=keycloak`. Sans lui, le front reste sur Supabase Auth et fait les mêmes appels qu'avant (vérifié par `src/lib/auth/index.test.ts`). Avec lui :

- **Connexion** : `/login` affiche un bouton qui envoie sur la page de connexion Keycloak (code d'autorisation + PKCE). Le retour se fait sur `/login?code=…&state=…`, traité pendant l'écran de chargement ; la session (jetons) est gardée en `localStorage`, comme celle de Supabase, et renouvelée par le jeton de rafraîchissement.
- **Jeton pour PostgREST** : le jeton d'**accès** Keycloak est passé à `supabase-js` par l'option `accessToken` (`src/lib/supabase.ts`) ; il part en `Authorization: Bearer` vers `/rest/v1`, `/functions/v1`, `/storage/v1`, et vers les routes `api/` par `getAuthHeader()`. Avec cette option, `supabase.auth` lève une erreur : aucun appel n'y reste hors de `src/lib/auth/` et de `utilisateurCourant()`.
- **Mot de passe oublié** : `/forgot-password` renvoie vers `…/realms/<realm>/login-actions/reset-credentials` (option « Forgot password » du realm à activer). **Invitation** : e-mail « Update Password » envoyé par Keycloak (voir `api/admin.ts` plus haut) ; il ne passe plus par `/reset-password`. **Changement de mot de passe** : console du compte, `…/realms/<realm>/account`.
- **Déconnexion** : ferme la session Keycloak de ce navigateur (`end_session_endpoint`), y compris après une heure d'inactivité. Il n'y a pas d'équivalent front à la déconnexion de tous les appareils de Supabase.

Configuration du client dans le realm :

- client **public** (« Client authentication » désactivé), flux standard seul (« Direct access grants » et flux implicite désactivés), PKCE `S256` exigé ;
- « Valid redirect URIs » et « Valid post logout redirect URIs » : `https://<domaine>/login` exactement ; « Web origins » : `https://<domaine>` ;
- **audience** : un mappeur « Audience » ajoute au jeton d'accès la valeur de `AUTH_AUDIENCE` (et de `PGRST_JWT_AUD`) ; l'émetteur est `https://<keycloak>/realms/<realm>` = `AUTH_ISSUER` ;
- **`sub`** = UUID du praticien en base : les comptes sont importés en conservant leur identifiant, sinon `auth.uid()` ne reconnaît personne ;
- claim **`role: authenticated`** dans le jeton d'accès (mappeur « Hardcoded claim »), que PostgREST lit pour choisir le rôle de la requête ; `email` dans le jeton d'identité (portée `email`) ;
- jetons d'accès courts (5 min par défaut), puisque le serveur ne peut pas les révoquer avant expiration.
- **rotation du jeton de rafraîchissement** : « Revoke Refresh Token » activé, « Refresh Token Max Reuse » à 0 (un jeton de rafraîchissement volé et rejoué invalide la session) ;
- **« SSO Session Idle »** au plus égal au délai de déconnexion pour inactivité de l'application (une heure, `DELAI_INACTIVITE_MS` de `src/lib/inactivite.ts`) : la session Keycloak ne doit pas survivre plus longtemps que celle de l'application ;
- **CSP** : au moment de la bascule, ajouter le domaine Keycloak **exact** (sans joker) à `connect-src` dans `vercel.json`, et donc dans la CSP servie par le serveur Clever Cloud, qui reprend les en-têtes de ce fichier. Sans lui, l'échange du code et le renouvellement des jetons sont bloqués par le navigateur.

Recette, en plus des e2e : vérifier que les Edge Functions (`analyser-seance`, `facturation-envoi`, `facturation-pdf`) acceptent le jeton Keycloak, et observer le délai de démarrage. `App.tsx` attend la session au plus 4,5 s, et ce délai couvre le chargement d'`oidc-client-ts` et l'échange du code. S'il est dépassé, l'événement `SIGNED_IN` rattrape la connexion, mais l'écran de connexion apparaît un instant.

## Ressources prévues

| Organisation | Ressource | Remarque |
| --- | --- | --- |
| ORGA_HDS (parhds) | application `horizon-app` (Docker, `Dockerfile.app`) | front + API, port 8080 |
| ORGA_HDS | application `horizon-postgrest` (Docker, `postgrest/Dockerfile`) | pool borné à 10. Peut aussi tourner dans l'image de `horizon-app` (voir `BETTER-AUTH.md`, « PostgREST ») |
| ORGA_HDS | add-on PostgreSQL 17 | **chiffrement au repos à cocher à la création** ; rôles `anon`, `authenticated`, `service_role` à demander au support |
| ORGA_HDS | add-on Cellar | bucket `factures`, privé, fichiers chiffrés par l'application (`STOCKAGE_CLES`) |
| ORGA_STANDARD | add-on Keycloak | **seulement si Keycloak est retenu** ; praticiens uniquement ; patients et structures gardent leurs jetons. Avec Better Auth, les comptes vivent dans l'add-on PostgreSQL et cette organisation disparaît |

Pas de Redis : Horizon n'a pas de file de travaux.

## Correspondance des variables

| Aujourd'hui (Vercel / Supabase) | Sur Clever Cloud |
| --- | --- |
| `VERCEL_ENV` | `APP_ENV` (`production` ou `staging`), **obligatoire** : le serveur refuse de démarrer sans. Il en déduit `VERCEL_ENV`, sinon les routes renverraient le détail des erreurs. Ne pas poser `VERCEL_ENV` : une valeur qui contredit `APP_ENV` empêche le démarrage |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | adresse de l'application + jeton `service_role` signé par la clé du serveur (voir « Clés des jetons ») |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | adresse publique de PostgREST ; arguments de build de l'image |
| `PATIENT_SESSION_SECRET`, `CRON_SECRET`, `VAPID_*`, `ANTHROPIC_API_KEY`, `APP_URL`, `SENTRY_DSN` | inchangées (nouvelles valeurs pour staging) |
| `RESEND_API_KEY`, `FACTURES_EXPEDITEUR`, `ORIGINES_AUTORISEES`, `FACTURATION_WEBHOOK_SECRET` | variables de l'application qui accueillera les Edge Functions |
| job pg_cron + `pg_net` | `CRON_INTERNE=1` (instance 0), **après** arrêt du job pg_cron |
| Supabase Auth, côté front (connexion des praticiens) | `VITE_AUTH_FOURNISSEUR=keycloak`, `VITE_KEYCLOAK_URL` (sans `/realms`), `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID` : arguments de build de l'image. Absente ou toute autre valeur que `keycloak` : Supabase Auth |
| Supabase Auth, côté serveur (`auth.getUser`) | `AUTH_JWKS_URL` avec `AUTH_ISSUER` et `AUTH_AUDIENCE` (obligatoires), ou `AUTH_JWT_SECRET` : voir « Clés des jetons » |
| trigger `pg_net` + secrets Vault (`facturation_pdf_url`, `facturation_webhook_secret`) | `REPRISE_FACTURES_PDF=1` (instance 0), avec `POSTGREST_URL`, `SUPABASE_SERVICE_ROLE_KEY` et `FACTURATION_WEBHOOK_SECRET` ; `sql/03_facture_pdf_sans_pg_net.sql` joué sur la base |
| — | `STOCKAGE_CLES` : clé de chiffrement des factures (`openssl rand -base64 32`), **obligatoire avec Cellar**, sinon le serveur ne démarre pas. Le contrat HDS confie ce chiffrement et ses clés au client. **En garder une copie hors de Clever Cloud** : perdue, les factures déposées sont illisibles. Pour en changer : `nouvelle,ancienne` |
| — | `PORT` / `CC_DOCKER_EXPOSED_HTTP_PORT` (8080), `CC_DOCKERFILE` |

## Procédure (staging d'abord, toujours avec des données fictives)

Les commandes Clever Tools s'exécutent sur le poste de Lorenzo, qui saisit
lui-même identifiants et secrets.

1. Créer les deux organisations, puis l'add-on PostgreSQL 17 en `parhds` avec le chiffrement au repos.
2. Demander au support les rôles `anon`, `authenticated`, `service_role`, l'appartenance de l'utilisateur de l'add-on à ces rôles (nécessaire à PostgREST), et l'attribut `BYPASSRLS` pour `service_role` (à défaut : `sql/05_service_role_sans_bypassrls.sql`, que le script de transfert joue de lui-même).
3. Schéma et données, en une commande : `clevercloud/scripts/transferer-base.sh` avec le **staging** Supabase pour source (données fictives, comptes de test compris) et `RAPPORT=clevercloud/_dumps/rapport.md` (dossier ignoré par git). Il joue `sql/01`, `sql/03` et `sql/04`, et compare les deux bases. Lire le rapport du nettoyeur.
4. Variante sans Supabase : `clevercloud/scripts/repetition.sh` (migrations du dépôt) puis `scripts/seed-staging.sql`, après avoir créé dans `auth.users` les deux comptes de démonstration (id + e-mail).
5. Fabriquer le jeton `service_role` et régler `PGRST_JWT_SECRET` (voir « Clés des jetons »).
6. Déployer `horizon-postgrest`, puis `horizon-app` (`APP_ENV=staging`).
7. Faire passer les tests e2e et le harnais RLS sur l'adresse de staging Clever Cloud.

## Questions pour l'hébergeur

Message prêt à envoyer au support, qui reprend et complète cette liste : [`QUESTIONS-SUPPORT.md`](QUESTIONS-SUPPORT.md). État d'ensemble de la migration, pour un lecteur non développeur : [`docs/ETAT-HDS.md`](../docs/ETAT-HDS.md).

1. Versions de PostgreSQL disponibles en `parhds` (17 nécessaire) ; extensions `pgcrypto`, `uuid-ossp`, `pg_cron`, `pg_net`.
2. Création des rôles `anon`, `authenticated`, `service_role` et `GRANT <rôle> TO <utilisateur de l'add-on>`. PostgREST change de rôle à chaque requête (`SET ROLE`). Attribut `BYPASSRLS` sur `service_role` : possible ? (Sinon, repli prévu : `sql/05_service_role_sans_bypassrls.sql`.) L'utilisateur de l'add-on peut-il créer les extensions `pgcrypto` et `uuid-ossp` et les schémas `auth` et `extensions` ?
3. Peut-on servir une application sous un préfixe de chemin (`app.horizon-suivi.fr/rest/v1` → PostgREST) ? Le préfixe est-il retiré avant transmission ? (Facultatif depuis le relais de `serveur.mjs` : la réponse permettrait seulement d'éviter un saut.)
4. Comportement de `X-Forwarded-For` derrière les load balancers : la dernière valeur est-elle toujours l'IP vue par la plateforme ? La limitation des tentatives de connexion patient en dépend.
5. Les variables de l'application sont-elles transmises au build Docker comme `ARG` ? Le front en a besoin au build.
6. PostgREST : service géré en zone `parhds`, ou lancé dans la même image que l'application ? (L'ancienne question sur un Keycloak en zone standard est caduque : l'environnement HDS doit être unifié.)
7. Sauvegardes de l'add-on : fréquence, rétention, restauration à un instant donné (PITR), test de restauration.
8. Journaux des applications : durée de conservation et localisation. Ils peuvent contenir des identifiants techniques.

## Liste de vérification avant bascule

- [ ] Staging Clever Cloud : e2e et harnais RLS verts, recette manuelle des trois espaces.
- [ ] Connexion des praticiens (option retenue) : Edge Functions acceptant le jeton. Better Auth : recette de `BETTER-AUTH.md`. Keycloak : délai de démarrage sous 4,5 s au retour de connexion, domaine Keycloak exact dans `connect-src`.
- [ ] Contrat HDS signé ; chiffrement au repos vérifié sur PostgreSQL et Cellar.
- [ ] Rapport du nettoyeur relu sur le dump de **production** ; `sql/03_facture_pdf_sans_pg_net.sql` joué et `REPRISE_FACTURES_PDF=1` : une facture validée en recette obtient son PDF.
- [ ] Praticiens repris avec leurs UUID (Better Auth ou Keycloak) ; mots de passe repris, ou e-mail « définir mon mot de passe » prêt.
- [ ] PDF de factures copiés vers Cellar, nombre de fichiers et sommes de contrôle identiques.
- [ ] Migrations en attente appliquées en production, dont les **deux étapes** de la PR #272 (`limites_debit`, appliquées le 15/12/2026) ; si `service_role` n'a pas `BYPASSRLS` sur la cible, `sql/05_service_role_sans_bypassrls.sql` rejoué ensuite.
- [ ] Application en maintenance, puis `transferer-base.sh` : il se termine par « Transfert terminé sans écart » (nombre de lignes et contenu identiques, table par table). `comparer-bases.sh` relancé juste avant l'ouverture.
- [ ] Job pg_cron Supabase `rappels-patients-horaire` arrêté **avant** `CRON_INTERNE=1` (sinon les rappels partent en double). Il a été créé à la main et n'est dans aucune migration (`docs/SCHEMA.md`, section 6).
- [ ] Décision prise pour Anthropic et Resend ; envoi des factures par lien confirmé en production.
- [ ] DNS : TTL abaissé la veille ; QR codes et liens ICS pointent sur le domaine canonique, pas sur une adresse de plateforme.
- [ ] Plan de retour arrière écrit : Supabase et Vercel restent intacts jusqu'à validation complète.
- [ ] Écritures en production faites par Lorenzo seul.
