# Migration HDS : où en est-on ? (état au 16/12/2026, tête de page mise à jour le 01/01/2027)

> **1er janvier 2027.** Le dernier gros morceau à coder, la connexion des praticiens, n'est plus à écrire : l'application
> lance elle-même les deux logiciels libres qui font tourner Horizon chez Supabase (connexion et accès aux données).
> Le parcours complet (mot de passe actuel, invitation, mot de passe oublié, désactivation, reprise après panne) est
> rejoué par la CI sur l'image réelle. Installation pas à pas : [`clevercloud/GUIDE.md`](../clevercloud/GUIDE.md).
> Ce qui suit sur Better Auth, Keycloak et l'administration des comptes décrit l'état d'avant.
> **Jamais encore lancé chez Clever Cloud.**

Page de synthèse pour Lorenzo et pour le prestataire. Le détail technique est
dans [`clevercloud/README.md`](../clevercloud/README.md) ; la connexion des
praticiens par Better Auth est cadrée dans
[`clevercloud/BETTER-AUTH.md`](../clevercloud/BETTER-AUTH.md) ; le message au
support de l'hébergeur est dans
[`clevercloud/QUESTIONS-SUPPORT.md`](../clevercloud/QUESTIONS-SUPPORT.md).

**En une phrase** : le transfert vers Clever Cloud est préparé et répété
automatiquement à chaque modification du code, mais rien n'est encore installé
chez Clever Cloud. La production tourne toujours sur Supabase et Vercel.

## Pourquoi cette migration

Horizon traite des données de santé. La loi impose de les confier à un
hébergeur certifié HDS (Hébergeur de Données de Santé). Supabase et Vercel ne
le sont pas ; Clever Cloud l'est, dans sa zone dédiée (`parhds`).

## La cible

Tout ce qui touche aux données est dans la **zone HDS de Clever Cloud**, en
un seul environnement (exigence de l'hébergeur, décembre 2026 : application,
base et stockage dans la même zone) :

- **un serveur Node.js** qui sert le site, les 12 routes de l'API et les
  4 fonctions annexes, et qui assure les tâches horaires (rappels) et la
  génération des PDF de factures ;
- **PostgREST**, qui fait le lien entre le site et la base en appliquant les
  règles d'accès. Sa place reste à trancher : application à part, ou lancé
  dans la même image que le serveur (les deux marchent sans changer le code,
  voir `clevercloud/BETTER-AUTH.md`) ;
- **PostgreSQL 17**, 46 tables, toutes avec leurs règles d'accès ;
- **Cellar**, le stockage des PDF de factures ;
- **comptes des praticiens** : **Better Auth**, une bibliothèque qui tourne
  dans le serveur, est l'option recommandée par l'hébergeur. Elle remplacerait
  Keycloak, qui aurait demandé un service de plus. Décision à confirmer avec le
  prestataire.

Hors de la zone HDS : Anthropic (assistant), Resend (e-mails), Sentry
(erreurs, sans données de santé).

## 1. Ce qui est prêt, et vérifié automatiquement

À chaque modification proposée (pull request), la CI (les vérifications
automatiques de GitHub) rejoue les étapes suivantes sur une base de données
jetable, remplie de données **fictives** :

| Élément | Ce que cela veut dire | Vérifié par la CI |
| --- | --- | --- |
| Reconstruction de la base | toute la structure de la base d'Horizon se recrée sur un PostgreSQL 17 standard, comme celui de Clever Cloud | oui |
| Cloisonnement des données | un praticien ne voit que ses bénéficiaires ; un visiteur non connecté ne voit rien | oui (8 contrôles) |
| Transfert de la base | copie complète vers une base neuve, avec les droits limités qu'aura la base Clever Cloud, puis comparaison table par table | oui |
| Serveur de l'application | un seul serveur fait tourner le site, les 12 routes de l'API et les 4 fonctions annexes (Edge Functions), sans changer leur code | oui |
| Chemin complet de lecture et d'écriture | site → serveur → base, avec les règles d'accès appliquées | oui |
| Vérification des connexions des praticiens | les jetons de connexion sont vérifiés localement par le serveur. Ce contrôle convient à Better Auth comme à Keycloak | oui, avec des jetons fabriqués pour le test |
| PDF des factures | générés par l'application elle-même, sans les outils propres à Supabase | oui (tests), recette à faire sur Clever Cloud |
| Copie des PDF de factures | script de copie vers le stockage Clever Cloud (Cellar), contrôlé fichier par fichier | testé sur de faux services, jamais lancé sur les vraies factures |

Fin décembre 2026 : **46 tables et 51 règles d'accès**, après la réunion des modèles de programme (#343) et des
tables jumelles (20261224100000 et 20261225100000).

Le 30/12/2026, treize règles de lecture vérifient une liste (`mes_participants()`) une fois par requête, au lieu
d'appeler `acces_participant()` à chaque ligne, et `seances` a reçu l'index par bénéficiaire qui lui manquait
(20261231100000). Essai avec 600 000 séances fictives : lire celles d'une personne passe de 2,1 s à moins de 1 ms.
Mêmes droits, comparés table par table.

Chiffres précédents, relevés le 16/12/2026 dans les journaux de la CI (job
`repetition-cible`, contenu identique à `main` au commit `ea5ca62`) : 65 migrations,
53 tables (toutes avec leurs règles d'accès), 57 règles d'accès, 69 fonctions,
70 triggers. Depuis le 14/12, le nettoyage a retiré 3 tables (PR #269 à #274 et
#276) et ramené les règles d'accès de 121 à 57 (PR #304 à #306 et #308) : des doublons
ont été retirés, puis une seule règle a remplacé celles qui disaient la même
chose sur une table.

Les droits n'ont pas changé, sauf trois écritures anormales désormais refusées :
une ligne au nom d'un autre praticien (y compris une activation de test ou
d'exercice, PR #308), et un bénéficiaire donné à un autre praticien (détail dans `docs/NETTOYAGE.md`). La base à recopier et à vérifier
pour la migration HDS est ainsi plus courte.

## 2. Ce qui a avancé depuis le 14/12

- **Resend** : depuis le 03/12/2026 (PR #259), le code n'envoie plus le PDF
  des factures, mais un lien personnel valable 30 jours. Le déploiement des
  fonctions `facturation-envoi` et `facture-lien` en production est manuel et
  reste à confirmer. L'e-mail transmet encore à Resend l'adresse du
  destinataire, le nom du praticien, le montant, la période et la mention
  d'un suivi en activité physique adaptée : la décision sur Resend reste
  ouverte.
- PR de nettoyage #269 à #274 et #276 fusionnées (#275 n'était qu'une branche
  d'intégration, à ne pas fusionner). La table `factures_suivi` a été
  retirée de la production. Les deux étapes de la #272 (`limites_debit`, puis
  retrait des trois anciennes tables) sont appliquées en production.
- Écritures du praticien rendues atomiques pour les programmes et les modèles
  de programme (une seule transaction, plus de modèle à moitié enregistré).
- Séances faites par le bénéficiaire en lecture seule pour le praticien.

## 3. Ce qui reste à coder

| Sujet | État | Qui |
| --- | --- | --- |
| **Connexion des praticiens** | option Keycloak préparée derrière un interrupteur, éteinte. Option Better Auth cadrée dans `clevercloud/BETTER-AUTH.md`, rien de codé : serveur, écran de connexion (inchangé pour le praticien), administration des comptes, reprise des comptes | décision avec le prestataire, puis développement |
| **Administration des comptes** (`api/admin.ts` : liste, invitation, désactivation des praticiens) | sur Clever Cloud, répond pour l'instant « non disponible » ; à brancher sur l'option retenue | développement |
| **Anthropic** (assistant) | reçoit des données de santé et n'est pas HDS : le garder, le remplacer ou réduire ce qu'il reçoit | décision de Lorenzo |
| **Resend** (e-mails des factures) | n'envoie plus le PDF (déploiement à confirmer) ; reçoit encore les éléments listés plus haut | décision de Lorenzo |

## 4. Ce qui reste côté exploitation (à faire par Lorenzo)

Ces étapes demandent des comptes, des signatures ou des secrets : elles ne
peuvent pas être faites par le code.

1. **Contrat HDS** avec Clever Cloud : le signer, et vérifier qu'il couvre toutes les ressources ci-dessous.
2. **Organisation Clever Cloud** en zone HDS (`parhds`) pour l'application, la base et le stockage. Avec Better Auth, plus besoin d'une seconde organisation en zone standard.
3. **Add-ons** : PostgreSQL 17 (chiffrement au repos à cocher **à la création**), Cellar (stockage des factures). Keycloak seulement si cette option est retenue.
4. **Support** : envoyer le message de [`clevercloud/QUESTIONS-SUPPORT.md`](../clevercloud/QUESTIONS-SUPPORT.md) et reporter les réponses dans `clevercloud/README.md`. Plusieurs réponses conditionnent la suite (rôles de la base, sauvegardes, place de PostgREST).
5. **DNS** : préparer le nom de domaine (durée de cache abaissée la veille de la bascule) ; les QR codes et liens d'agenda doivent pointer sur le domaine d'Horizon, jamais sur une adresse fournie par la plateforme.

## 5. Ordre de la bascule

Toujours le **staging d'abord**, avec des données fictives, puis la production.
Supabase et Vercel restent intacts jusqu'à la validation complète : on peut
revenir en arrière à tout moment.

Liste de vérification (reprise de `clevercloud/README.md`) :

1. Staging sur Clever Cloud : tests de bout en bout et contrôles des règles d'accès au vert, recette manuelle des trois espaces (praticien, patient, structure).
2. Contrat HDS signé ; chiffrement au repos vérifié sur la base et sur Cellar.
3. Rapport du nettoyage de la copie de production relu ; génération des PDF de factures vérifiée en recette (une facture validée obtient son PDF).
4. Comptes des praticiens repris avec leurs identifiants actuels ; mots de passe repris, ou e-mail « définir mon mot de passe » prêt (voir `clevercloud/BETTER-AUTH.md`).
5. PDF de factures copiés vers Cellar : même nombre de fichiers, contenus identiques.
6. Migrations en attente appliquées en production.
7. Application en maintenance, puis transfert de la base : il doit se terminer sans aucun écart. Comparaison relancée juste avant la réouverture.
8. Tâche planifiée de Supabase (job `rappels-patients-horaire`, créé à la main, absent des migrations : voir `docs/SCHEMA.md`) arrêtée **avant** d'activer celle de Clever Cloud, sinon les rappels partiraient en double.
9. Décision prise pour Anthropic et Resend ; envoi par lien confirmé en production.
10. DNS basculé.
11. Plan de retour arrière écrit.
12. Toutes les écritures en production faites par Lorenzo seul.
