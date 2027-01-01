# Connexion des praticiens par Better Auth (note de cadrage)

> **Remplacée le 1er janvier 2027.** Cette note comparait Keycloak et Better Auth sans envisager de garder le logiciel
> actuel : Supabase Auth est libre, et se lance dans l'application comme PostgREST. Aucun écran ni aucune route à
> réécrire, mots de passe conservés. Voir [`GUIDE.md`](GUIDE.md) et `serveur/moteurs.mjs`. Gardée pour mémoire.

Note du 15/12/2026, à relire et compléter par le prestataire. **Rien n'est
codé** : cette page dit ce que le dépôt fournit déjà, ce qui reste à faire et
les décisions à prendre. L'option Keycloak, préparée derrière un interrupteur
(voir [`README.md`](README.md), « Connexion des praticiens par Keycloak »),
reste en place tant que le choix n'est pas acté.

## Pourquoi cette option revient sur la table

Retour de l'hébergeur après le rendez-vous de décembre 2026 :

- l'environnement HDS doit être **unifié** : application, base et stockage
  dans la même zone. Un Keycloak en zone standard, à côté d'une application en
  zone HDS, n'est donc plus le schéma visé. L'ancienne question au support
  sur ce point a été remplacée dans [`QUESTIONS-SUPPORT.md`](QUESTIONS-SUPPORT.md) ;
- Better Auth est une **bibliothèque** qui tourne dans le serveur Node de
  l'application. Il n'y a pas de service séparé à héberger, et ses tables
  vivent dans la base PostgreSQL HDS. Un add-on Keycloak (47 € HT par mois,
  chiffre du dossier technique de novembre 2026) disparaît de la facture.
- c'est aussi la piste que recommandaient déjà les notes de migration du
  16/11/2026 : comptes en zone HDS, aucun service de plus.

## Ce qui est déjà prêt et ne change pas

| Élément | Pourquoi il convient tel quel |
| --- | --- |
| Vérification du jeton côté serveur (`serveur/jetonPraticien.mjs`) | elle accepte un jeton RS256 vérifié par un jeu de clés publiques (`AUTH_JWKS_URL`), avec `AUTH_ISSUER` et `AUTH_AUDIENCE` obligatoires. Better Auth publie ce jeu de clés (greffon `jwt`) si on lui impose l'algorithme RS256. Les six points qui appellent `auth.getUser` gardent leur code. |
| PostgREST (`postgrest/variables.env.example`) | même montage que pour Keycloak : `PGRST_JWT_SECRET` contient la clé publique de Better Auth et la clé symétrique du serveur pour le jeton `service_role`. Le refus des jetons mal signés ou détournés est déjà vérifié par `scripts/repetition-jwks.test.mjs`. |
| RLS (`auth.uid()`) | inchangée : le `sub` du jeton doit valoir l'UUID actuel du praticien. |
| Front (`src/lib/auth/`) | tous les appels de connexion passent déjà par ce dossier, et `src/lib/supabase.ts` sait transmettre un jeton externe à `supabase-js` (option `accessToken`). |

**Simplification par rapport à Keycloak** : le praticien garde l'écran actuel
(e-mail et mot de passe, mot de passe oublié, nouveau mot de passe). Pas de
redirection vers une page externe, pas de console de compte séparée, pas de
domaine supplémentaire dans la CSP.

## Changement de principe : des secrets d'authentification dans la base

Jusqu'ici, le dépôt pose que **les mots de passe ne vivent jamais dans la base
de santé** : `sql/01_compat_auth.sql` ne crée qu'un identifiant et un e-mail,
et `scripts/transferer-base.sh` ne sort de `auth.users` que l'identifiant,
l'e-mail et la date de création. Avec Better Auth, la base HDS contient en
plus les empreintes des mots de passe, les sessions et les clés privées qui
signent les jetons. C'est le prix d'un environnement unifié. Conséquences, à
traiter au moment du code :

- `scripts/nettoyer-dump.mjs`, `scripts/transferer-base.sh` et `scripts/comparer-bases.sh` excluent le
  schéma de Better Auth, ou le traitent explicitement ;
- une copie vers le staging n'emporte **jamais** ces tables ;
- les sauvegardes de la base contiennent désormais des secrets
  d'authentification ;
- le commentaire de `sql/01_compat_auth.sql` et le tableau « Contenu » de
  `README.md` sont mis à jour.

## Ce qu'il reste à coder

1. **Monter Better Auth dans le serveur** (`serveur/serveur.mjs`), sous un
   préfixe propre (`/auth/*`), derrière une variable (`AUTH_FOURNISSEUR=betterauth`).
   Sans elle, le serveur ne change pas. Réglages attendus :
   - `emailAndPassword` activé, **inscription libre fermée** (`disableSignUp`) :
     un compte ne naît que d'une invitation ;
   - greffon `jwt` en **RS256**, `issuer` et `audience` égaux à `AUTH_ISSUER`
     et `AUTH_AUDIENCE`, durée de vie courte (5 minutes), charge utile
     `{ sub: <uuid>, email, role: "authenticated" }` ;
   - identifiants générés en **UUID** pour les nouveaux comptes ;
   - `trustedOrigins` réduit au domaine d'Horizon ; cookie de session
     `Secure`, `HttpOnly`, `SameSite=Lax` (même origine que le site) ;
   - durée de session alignée sur la déconnexion pour inactivité (une heure,
     `src/lib/inactivite.ts`) ;
   - **second facteur** (greffon `twoFactor`, code TOTP) : c'était l'argument
     de Keycloak, et `docs/SECURITE.md` liste l'absence de double
     authentification des praticiens parmi les points ouverts. À proposer au
     praticien, puis à rendre obligatoire si la décision est prise ;
   - limitation des tentatives de connexion activée. En mémoire, elle ne vaut
     que pour une seule instance : au-delà, la stocker en base.
2. **Tables de Better Auth** : `user`, `session`, `account`, `verification`
   et `jwks`, dans un **schéma à part** (par exemple `better_auth`), jamais
   dans `public`, pour que PostgREST ne les expose pas (`PGRST_DB_SCHEMAS=public`).
   La migration qui les crée suit les règles du projet : `REVOKE ALL` à
   `PUBLIC`, `anon` et `authenticated`, droits accordés au seul rôle du
   serveur, RLS activée, bloc de contrôle final. Les clés privées de la table
   `jwks` sont chiffrées par `BETTER_AUTH_SECRET` (secret de l'application, à
   traiter comme la clé `service_role`).
3. **Lien avec `auth.users`** : environ 25 clés étrangères (dont la moitié en
   `ON DELETE CASCADE`) et le trigger de rôle par défaut visent `auth.users`
   (identifiant et e-mail, créé par `sql/01_compat_auth.sql`). Deux choix : garder `auth.users` et y insérer
   chaque nouveau compte au moment de l'invitation, ou faire pointer les clés
   vers la table de Better Auth. Le premier ne touche à aucune migration
   existante. C'est celui à privilégier.
4. **Front** : une troisième valeur `VITE_AUTH_FOURNISSEUR=betterauth` dans
   `src/lib/auth/` (même principe que `keycloak` : valeur exacte, sinon
   Supabase, vérifié par `src/lib/auth/configAuth.test.ts`). Connexion par `/auth/sign-in/email`, jeton d'accès demandé à
   `/auth/token` et renouvelé avant expiration, déconnexion par
   `/auth/sign-out`.
5. **`api/admin.ts`** (liste, invitation, désactivation des praticiens) :
   remplacer `supabase.auth.admin.*` par l'API d'administration de Better Auth
   (greffon `admin`) ou par des requêtes sur son schéma. Invitation = compte
   créé sans mot de passe, puis e-mail « définir mon mot de passe ».
6. **E-mails** (mot de passe oublié, invitation) : par Resend, dont le code envoie déjà
   les liens de facture. L'e-mail ne contient qu'un lien, aucune donnée de
   santé.

## Décisions à prendre

| Question | Options | Avis |
| --- | --- | --- |
| Mots de passe actuels | (a) reprendre les empreintes bcrypt de Supabase dans la table `account` de Better Auth et les vérifier en bcrypt : **aucune réinitialisation** pour les praticiens ; (b) ne rien reprendre et envoyer à chacun un e-mail « définir mon mot de passe » | (a) évite une étape aux praticiens, mais demande d'étendre `scripts/transferer-base.sh`, qui ne sort aujourd'hui que l'identifiant et l'e-mail. Les empreintes passeraient par le même tube, sans fichier. (b) est plus simple et suffit si les comptes sont peu nombreux. |
| PostgREST | application séparée (montage actuel) ou lancée dans la même image que le serveur | voir « PostgREST » ci-dessous |
| Sort du code Keycloak | le garder comme repli jusqu'à la recette, puis le retirer | le retirer seulement une fois Better Auth validé en staging |

## PostgREST : séparé ou dans la même image

Le serveur parle déjà à PostgREST par une adresse (`POSTGREST_URL`, lue par
`serveur/serveur.mjs`). Les deux montages fonctionnent donc sans toucher au
code de l'application :

- **séparé** (prévu jusqu'ici) : une deuxième application Clever Cloud, avec
  `postgrest/Dockerfile`. Elle coûte une instance de plus (environ 22 € HT par
  mois en taille XS) ;
- **dans la même image** : le binaire PostgREST est lancé par le serveur Node
  (ou par un petit superviseur) et écoute sur `127.0.0.1`. Dans ce cas,
  `POSTGREST_URL=http://127.0.0.1:<port>` : une seule application, PostgREST
  n'est pas joignable de l'extérieur, et le relais `/rest/v1` du serveur reste
  le seul point d'entrée. Travail : ajouter le binaire PostgREST à
  `Dockerfile.app` et le lancer avec le serveur, environ une demi-journée. Il reste à vérifier deux choses : le partage du pool
  de connexions (plan PostgreSQL) et le redémarrage de PostgREST s'il s'arrête.

Supprimer PostgREST, en revanche, obligerait à faire passer par une API les
quelque 47 tables que le front lit directement (environ 200 appels) : 8 à 15
jours de plus. Ce n'est pas ce que propose l'hébergeur.

Si Clever Cloud propose PostgREST comme service géré dans la zone HDS, c'est
une troisième voie : seule l'adresse change.

## Ce qui disparaît avec Better Auth

- l'add-on Keycloak et l'organisation Clever Cloud en zone standard ;
- la configuration du realm (client public, mappeurs, rotation des jetons) ;
- l'ajout du domaine Keycloak dans `connect-src` ;
- le délai de démarrage lié à l'échange du code de connexion.

## Recette (staging Clever Cloud, données fictives)

- connexion, déconnexion, mot de passe oublié, invitation, désactivation d'un
  compte, avec les comptes de démonstration ;
- un jeton expiré, mal signé, ou émis pour une autre audience est refusé par
  le serveur **et** par PostgREST ;
- `PGRST_JWT_AUD` égal à `AUTH_AUDIENCE`. `PGRST_JWT_SECRET` est un jeu de
  clés figé : une rotation des clés de Better Auth impose de le mettre à jour,
  sinon PostgREST refuse les nouveaux jetons ;
- `anon` et `authenticated` n'ont aucun accès au schéma de Better Auth ;
- e2e et harnais RLS verts sur l'adresse de staging.
