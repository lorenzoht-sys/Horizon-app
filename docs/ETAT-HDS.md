# Migration HDS : où en est-on ? (état au 14/12/2026)

Page de synthèse pour Lorenzo et pour le prestataire. Le détail technique est
dans [`clevercloud/README.md`](../clevercloud/README.md) ; le message à envoyer
au support de l'hébergeur est dans
[`clevercloud/QUESTIONS-SUPPORT.md`](../clevercloud/QUESTIONS-SUPPORT.md).

**En une phrase** : le transfert vers Clever Cloud est préparé et répété
automatiquement à chaque modification du code, mais rien n'est encore installé
chez Clever Cloud. La production tourne toujours sur Supabase et Vercel.

## Pourquoi cette migration

Horizon traite des données de santé. La loi impose de les confier à un
hébergeur certifié HDS (Hébergeur de Données de Santé). Supabase et Vercel ne
le sont pas ; Clever Cloud l'est, dans sa zone dédiée (`parhds`).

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
| Vérification des connexions des praticiens | les jetons de connexion sont vérifiés localement, avec Keycloak comme avec une connexion gérée par l'application | oui, avec des jetons fabriqués pour le test (jamais avec un vrai Keycloak) |
| PDF des factures | générés par l'application elle-même, sans les outils propres à Supabase | oui (tests), recette à faire sur Clever Cloud |
| Copie des PDF de factures | script de copie vers le stockage Clever Cloud (Cellar), contrôlé fichier par fichier | testé sur de faux services, jamais lancé sur les vraies factures |

Chiffres de la base, relevés le 14/12/2026 dans les journaux de la CI (runs du 05/12 et du 12/12) : 56 tables sur `main`,
53 une fois fusionnées les PR de nettoyage #269 à #276 (voir
[`NETTOYAGE.md`](NETTOYAGE.md)). Toutes ont leurs règles d'accès activées.

## 2. Ce qui reste à coder

| Sujet | État | Qui |
| --- | --- | --- |
| **Connexion des praticiens par Keycloak** (écran de connexion, mot de passe oublié, invitation) | travail commencé sur une branche (`claude/hds-keycloak-front`), pas encore de PR | développement |
| **Administration des comptes** (`api/admin.ts` : liste, invitation, désactivation des praticiens) | sur Clever Cloud, répond pour l'instant « non disponible » ; à brancher sur Keycloak | développement |
| **Anthropic** (assistant) et **Resend** (envoi des factures par e-mail) | ces deux services reçoivent des données de santé et ne sont pas HDS : il faut décider de les garder, de les remplacer ou de réduire ce qu'ils reçoivent (pour Resend : envoyer un lien plutôt que le PDF) | décision de Lorenzo, puis développement |
| PR de nettoyage #269 à #276 | ouvertes, en attente de relecture et de fusion ; deux étapes de base de données à appliquer en production pour la #272 | Lorenzo (accord de fusion et application) |

## 3. Ce qui reste côté exploitation (à faire par Lorenzo)

Ces étapes demandent des comptes, des signatures ou des secrets : elles ne
peuvent pas être faites par le code.

1. **Contrat HDS** avec Clever Cloud : le signer, et vérifier qu'il couvre toutes les ressources ci-dessous.
2. **Organisations Clever Cloud** : en créer deux, une en zone HDS (`parhds`) pour l'application et les données, une en zone standard pour Keycloak (sous réserve de la réponse du support).
3. **Add-ons** : PostgreSQL 17 (chiffrement au repos à cocher **à la création**), Cellar (stockage des factures), Keycloak.
4. **Support** : envoyer le message de [`clevercloud/QUESTIONS-SUPPORT.md`](../clevercloud/QUESTIONS-SUPPORT.md) et reporter les réponses dans `clevercloud/README.md`. Plusieurs réponses conditionnent la suite (rôles de la base, sauvegardes, Keycloak).
5. **DNS** : préparer le nom de domaine (durée de cache abaissée la veille de la bascule) ; les QR codes et liens d'agenda doivent pointer sur le domaine d'Horizon, jamais sur une adresse fournie par la plateforme.

## 4. Ordre de la bascule

Toujours le **staging d'abord**, avec des données fictives, puis la production.
Supabase et Vercel restent intacts jusqu'à la validation complète : on peut
revenir en arrière à tout moment.

Liste de vérification (reprise de `clevercloud/README.md`) :

1. Staging sur Clever Cloud : tests de bout en bout et contrôles des règles d'accès au vert, recette manuelle des trois espaces (praticien, patient, structure).
2. Contrat HDS signé ; chiffrement au repos vérifié sur la base et sur Cellar.
3. Rapport du nettoyage de la copie de production relu ; génération des PDF de factures vérifiée en recette (une facture validée obtient son PDF).
4. Praticiens importés dans Keycloak avec leurs identifiants actuels ; e-mail de réinitialisation du mot de passe prêt.
5. PDF de factures copiés vers Cellar : même nombre de fichiers, contenus identiques.
6. Migrations en attente appliquées en production, dont les deux étapes de la PR #272.
7. Application en maintenance, puis transfert de la base : il doit se terminer sans aucun écart. Comparaison relancée juste avant la réouverture.
8. Tâche planifiée de Supabase (rappels) arrêtée **avant** d'activer celle de Clever Cloud, sinon les rappels partiraient en double.
9. Décision prise pour Anthropic et Resend.
10. DNS basculé.
11. Plan de retour arrière écrit.
12. Toutes les écritures en production faites par Lorenzo seul.
