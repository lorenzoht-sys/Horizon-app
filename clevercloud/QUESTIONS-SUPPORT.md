# Message au support Clever Cloud (migration HDS d'Horizon)

Message prêt à envoyer par Lorenzo, depuis la console Clever Cloud ou par
e-mail. Il reprend et complète la section « Questions pour l'hébergeur » de
[`README.md`](README.md). Il ne contient ni donnée de santé, ni secret, ni
identifiant de compte : les ajouter au moment de l'envoi si le support les
demande (nom des organisations, identifiant de l'add-on), jamais dans ce
fichier, qui est public.

Les réponses obtenues sont à reporter dans `README.md` (sections « Ressources
prévues » et « Procédure »), puis dans [`docs/ETAT-HDS.md`](../docs/ETAT-HDS.md).

---

**Objet : Hébergement HDS d'une application de suivi en activité physique adaptée : questions avant mise en place**

Bonjour,

Nous préparons le transfert de notre application Horizon vers Clever Cloud,
dans la zone `parhds`. Horizon est une application web de suivi de bilans en
activité physique adaptée, utilisée par des professionnels (enseignants en APA)
et par leurs bénéficiaires. Elle traite des données de santé : c'est la raison
du choix d'un hébergement certifié HDS.

L'architecture visée est la suivante :

- une application Docker (front statique et API Node.js, port 8080) ;
- PostgREST, qui expose la base en HTTP, lancé dans la même image et en écoute locale seulement ;
- un add-on PostgreSQL ;
- un add-on Cellar (stockage des factures en PDF, bucket privé) ;
- la connexion des professionnels gérée par l'application elle-même (Supabase Auth, logiciel libre lancé dans la même image Docker), comptes dans l'add-on PostgreSQL. L'add-on Keycloak envisagé au départ n'est plus nécessaire.

Le tout en zone `parhds`, dans une seule organisation.

Nous avons répété la migration sur un PostgreSQL 17 standard, avec un
utilisateur sans droit de superutilisateur. Il nous reste les questions
suivantes, que nous préférons vous poser avant de créer les ressources.

**1. PostgreSQL**

1. Quelles versions de PostgreSQL proposez-vous dans la zone `parhds` ? Nous avons besoin de la version 17.
2. Quelles extensions sont disponibles, et l'utilisateur de l'add-on peut-il les créer lui-même : `pgcrypto` et `uuid-ossp` (indispensables), `pg_cron` et `pg_net` (facultatives : nous avons prévu de nous en passer) ?
3. L'utilisateur de l'add-on peut-il créer des schémas supplémentaires (`auth` et `extensions`) ?

**2. Rôles et droits**

PostgREST se connecte avec l'utilisateur de l'add-on puis change de rôle à
chaque requête (`SET ROLE`). Notre schéma s'appuie sur trois rôles sans
connexion : `anon`, `authenticated` et `service_role`.

4. Pouvez-vous créer ces trois rôles (`NOLOGIN`) sur notre add-on, ou nous permettre de les créer ?
5. Pouvez-vous accorder ces rôles à l'utilisateur de l'add-on (`GRANT anon, authenticated, service_role TO <utilisateur de l'add-on>`), afin que PostgREST puisse en changer ?
6. Est-il possible de donner l'attribut `BYPASSRLS` au rôle `service_role` ? Il est réservé à notre serveur applicatif. Si ce n'est pas possible, nous avons une solution de repli fondée sur des politiques de sécurité au niveau des lignes : merci simplement de nous l'indiquer.

**3. Chiffrement au repos**

7. Le chiffrement au repos de l'add-on PostgreSQL s'active-t-il seulement à la création ? Comment vérifier ensuite qu'il est bien actif ?
8. Les données stockées dans Cellar sont-elles chiffrées au repos, et est-ce vérifiable de notre côté ?

**4. Sauvegardes et restauration**

9. Pour l'add-on PostgreSQL en `parhds` : fréquence des sauvegardes, durée de conservation, et lieu de stockage (également en zone HDS ?).
10. La restauration à un instant donné (PITR) est-elle possible ? Avec quelle granularité, et sur quelle durée ?
11. Pouvons-nous faire un test de restauration (vers un autre add-on, par exemple) sans toucher à la base en service ?
12. Cellar : existe-t-il une sauvegarde ou un versionnage des objets ?

**5. Réseau et déploiement**

13. Derrière vos répartiteurs de charge, l'en-tête `X-Forwarded-For` reçu par l'application : la dernière valeur est-elle toujours l'adresse IP vue par votre plateforme, quelle que soit la valeur envoyée par le client ? Notre application s'en sert pour limiter les tentatives de connexion.
14. Peut-on servir une application sous un préfixe de chemin de notre domaine (par exemple `/rest/v1` vers l'application PostgREST) ? Le préfixe est-il retiré avant transmission ? Ce n'est pas bloquant : notre serveur sait relayer ces requêtes.
15. Les variables d'environnement d'une application Docker sont-elles transmises au build sous forme d'`ARG` ? Notre front en a besoin au moment de la construction de l'image.

**6. Administration de la production (activité 5 du référentiel HDS)**

16. Votre contrat type compte l'administration et l'exploitation parmi vos prestations. Pour une application que nous
    déployons nous-mêmes, pouvez-vous confirmer **par écrit** que nous n'avons pas à être certifiés pour l'activité 5 ?
    Comment nos interventions sur la production (déploiement, lecture des journaux, accès à la base pour un transfert)
    sont-elles autorisées et tracées de votre côté ? Un prestataire indépendant peut-il intervenir à notre place ?

**7. Journaux**

17. Durée de conservation et localisation des journaux des applications (zone HDS ou non) ? Ils ne contiennent pas de données de santé, mais peuvent contenir des identifiants techniques.
18. Les journaux de l'add-on PostgreSQL sont-ils accessibles, et sont-ils conservés en zone HDS ?

**8. Contractuel**

19. Pouvez-vous nous transmettre le contrat HDS et ses annexes (périmètre couvert, sous-traitants, localisation des données) pour les ressources listées plus haut ?

Merci d'avance pour vos réponses. Nous pouvons organiser un court échange si
c'est plus simple pour certains points.

Bien cordialement,

Lorenzo, pour Horizon
