# Sauvegarde chiffrée hors de Supabase

Deux scripts, lancés **par Lorenzo sur son poste** (jamais en CI sur la
production, jamais depuis une conversation : ils manipulent des données de santé).

| Script | Rôle |
| --- | --- |
| `sauvegarder.sh` | lit la base, écrit UN fichier chiffré (AES-256, phrase secrète) hors du dépôt |
| `verifier.sh` | restaure ce fichier dans une base locale jetable et compare le nombre de lignes, table par table |

La CI rejoue les deux sur des données fictives à chaque pull request (job
`repetition-cible`). Ils n'ont **jamais été lancés contre Supabase** : le premier
essai réel est à faire sur le staging.

Ce n'est qu'un filet de secours. Il ne remplace pas des sauvegardes quotidiennes
chez l'hébergeur : voir [`docs/PITR.md`](../../docs/PITR.md).

## Préparation (une fois)

1. Installer PostgreSQL **17** (client et serveur local) et GnuPG. Sur Mac :
   `brew install postgresql@17 gnupg`.
2. Choisir une phrase secrète longue et la ranger dans un gestionnaire de mots
   de passe. **Perdue, elle rend toutes les sauvegardes illisibles.**
3. Créer un dossier hors du dépôt, sur un disque chiffré. Pas de cloud grand
   public : le fichier est chiffré, mais il contient des données de santé.

## Sauvegarder

Adresse de la base : tableau de bord Supabase, bouton « Connect », mode
**Session pooler** (port 5432 ; le mode transaction, port 6543, ne convient pas).

```bash
read -rs SOURCE_URI && export SOURCE_URI   # coller l'adresse : rien ne s'affiche ni ne reste dans l'historique
DOSSIER=~/sauvegardes-horizon scripts/sauvegarde/sauvegarder.sh
unset SOURCE_URI
```

## Vérifier

```bash
createdb horizon_verif
ARCHIVE=~/sauvegardes-horizon/sauvegarde-….tar.gpg \
CIBLE_URI=postgresql://localhost/horizon_verif scripts/sauvegarde/verifier.sh
dropdb horizon_verif   # la base contient de vraies données : ne pas l'oublier
```

## Ce que la sauvegarde ne contient pas

- **Les PDF de factures** (Supabase Storage). Les factures elles-mêmes (numéro,
  lignes, montants) sont dans la base. La copie des PDF existe pour la bascule :
  `clevercloud/scripts/copier-factures.mjs`.
- Les réglages de Supabase et de Vercel, et les secrets.

## Conservation

Supprimer les fichiers devenus inutiles : ce sont des données de santé.
Proposition à valider : une sauvegarde par semaine et une avant chaque migration
de production, gardées 3 mois.
