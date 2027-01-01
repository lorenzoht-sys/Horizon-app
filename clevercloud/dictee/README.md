# Moteur de dictée

Transcrit la voix du praticien **sur notre serveur**. Aucun son ni texte ne part vers un prestataire, rien n'est conservé.

```
téléphone → /api/dictee (vérifie le praticien) → ce moteur → texte → rangé dans les champs par src/lib/rangerDictee.ts
```

- Modèle : Whisper large-v3-turbo (OpenAI, modèle ouvert, licence MIT), exécuté par `sherpa-onnx` (Apache 2.0). Choisi le 30/12/2026 contre Parakeet v3 : plus lent, mais il ne perd pas de phrases dans le bruit.
- Besoins mesurés sur 2 cœurs : environ 2,9 Go de mémoire, et la moitié de la durée parlée quand la machine ne fait rien d'autre. Prendre au moins 4 Go.
- `essai.webm` : phrase inventée, voix de synthèse Piper « siwis » (jeu de données SIWIS, CC BY 4.0). Sert au contrôle `dictee.yml`.

## Installer sur Clever Cloud

1. Créer une application **Docker**, taille **M** (4 Go), une seule instance. Avec de vraies données : zone `parhds`, contrat HDS signé.
2. Variables : `CC_DOCKERFILE=clevercloud/dictee/Dockerfile`, `DICTEE_SECRET` (`openssl rand -hex 32`).
3. Sur l'application Horizon (Vercel aujourd'hui) : `DICTEE_URL` (adresse du moteur) et le même `DICTEE_SECRET`. Jamais de préfixe `VITE_`.

Sans ces deux variables, le bouton « Dicter » n'apparaît pas et le compte rendu se remplit à la main.

Tests : `node --test clevercloud/dictee/*.test.mjs`.
