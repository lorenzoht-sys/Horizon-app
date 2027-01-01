# Installer Horizon sur Clever Cloud, étape par étape

Pour Lorenzo, sans être développeur. Chaque étape dit quoi faire, ce qui doit s'afficher, et quoi faire sinon.
**D'abord la recette, avec les données fictives du staging. La production seulement quand tout est vert**, et pas avant
la signature du contrat HDS.

Aucun secret ne se colle dans une conversation, un e-mail ou ce dépôt, qui est public.

## Ce qui tourne

Une seule application, une base et un espace de fichiers, tous dans la zone HDS :

| Ressource | Réglage |
| --- | --- |
| Application **Docker**, taille XS | contient le site, l'API, la connexion des praticiens et l'accès aux données. Environ 110 Mo de mémoire relevés en CI, sur 1 Go |
| **PostgreSQL 17** | cocher le **chiffrement au repos à la création** : il ne s'ajoute pas après |
| **Cellar** | un espace privé nommé `factures` |

Ni Keycloak, ni seconde application, ni organisation en zone standard.

## Étape 1. La base

1. Console Clever Cloud : créer l'add-on PostgreSQL 17 (zone `parhds` pour la production), chiffrement coché.
2. Copier l'adresse de connexion (« Connection URI ») et lancer :

```bash
read -rs CIBLE_URI && export CIBLE_URI     # coller l'adresse : rien ne s'affiche
clevercloud/scripts/preparer-base.sh
```

**Attendu** : « La base est prête pour la suite. » Sinon, le script affiche le message à envoyer au support, puis on le relance.

## Étape 2. L'application

1. Préparer les variables (le fichier se crée hors du dépôt) :

```bash
node clevercloud/scripts/variables-application.mjs staging https://ADRESSE ~/horizon-recette.env
```

2. Ouvrir le fichier, compléter les lignes `A_REMPLIR`.
3. Mettre la ligne `STOCKAGE_CLES` **en lieu sûr, hors de Clever Cloud** : sans elle, les factures sont illisibles.
4. Créer l'application Docker reliée au dépôt GitHub, lier la base et Cellar, coller les variables, puis démarrer.

**Attendu** dans les journaux : `[moteurs] connexion et données prêtes.` puis `en écoute sur le port 8080`.
S'il manque une variable, le serveur s'arrête et la nomme.

## Étape 3. Les données

En production, mettre d'abord l'application actuelle en maintenance. Pour la recette, la source est le **staging**.

```bash
read -rs SOURCE_URI && export SOURCE_URI   # Supabase : bouton « Connect », mode « Session pooler »
CIBLE=staging MOTEURS_INTERNES=1 clevercloud/scripts/transferer-base.sh
```

**Attendu** : « Transfert terminé sans écart. » Les praticiens gardent leur mot de passe actuel, mais doivent se reconnecter
une fois. En cas d'écart, rien n'est perdu : Supabase n'est que lu. On vide la base d'arrivée et on recommence.

Puis les PDF de factures : mode d'emploi en tête de `clevercloud/scripts/copier-factures.mjs`.

## Étape 4. Contrôler

```bash
node clevercloud/scripts/verifier-cible.mjs https://ADRESSE
```

**Attendu** : « Tout est conforme. » Ensuite, à la main : se connecter, ouvrir une fiche, créer une séance, valider une
facture et ouvrir son PDF, s'inviter soi-même sur une autre adresse, « mot de passe oublié », espace bénéficiaire, portail
structure.

## Étape 5. Basculer (production)

1. Contrat HDS signé, recette validée, sauvegarde du jour faite et vérifiée (`scripts/sauvegarde/`).
2. La veille : baisser la durée de cache du nom de domaine.
3. Maintenance, étape 3, étape 4.
4. Dans Supabase, **arrêter** la tâche `rappels-patients-horaire`, puis passer `CRON_INTERNE` à `1` : jamais les deux
   ensemble, sinon les rappels partent en double.
5. Changer le nom de domaine.

**Revenir en arrière** : remettre l'ancien nom de domaine et relancer la tâche de Supabase. Rien n'y est supprimé avant la
validation complète. Ce qui a été saisi entre-temps sur Clever Cloud n'y serait pas : décider dans la première heure.

## Ce que ce guide ne règle pas

- **Le droit.** Qui a le droit d'intervenir en production (activité 5 du référentiel HDS) se lit dans le contrat signé.
- Les e-mails passent par **Resend**, hors HDS : adresse du destinataire et lien, aucune donnée de santé.
- La dictée et l'assistant actuels envoient des données à **Anthropic**, hors HDS : à éteindre avant la bascule (PR #388).
