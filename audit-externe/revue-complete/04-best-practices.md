# Phase 4 : bonnes pratiques, CI/CD et exploitation

## Framework et langage

### Moyenne
- **B-1 Pas de validation de schéma à l'entrée des routes** (zod/valibot) : les handlers en `any` valident à la main. Recommandé : un schéma par route ou par type d'action d'`activite.ts`, partagé avec le front (`src/lib/patientApi.ts`).
- **B-2 Pas de bibliothèque de données côté client** (TanStack Query) : elle résoudrait d'un coup A-1/P-2 (cache, dédoublonnage, invalidation) et rendrait la pagination naturelle (P-1).
- **B-3 Trois bibliothèques PDF côté front** (`@react-pdf/renderer`, `jspdf`+`html2canvas`, `pdfmake`) plus `pdf-lib`, ce qui alourdit le précache PWA (P-5). Il faut converger vers une ou deux.
- **B-4 ESLint complet hors CI** : seul `lint:hooks` est bloquant (connu, point 8).

### Faible
- **B-5 Edge Function `analyser-seance`** : `deno.land/std@0.168.0` (`serve` obsolète) et `esm.sh`, alors que les autres fonctions utilisent `Deno.serve` et `deno.json`.
- **B-6 Icône PWA unique** (`icon-horizon.png.png`, double extension) déclarée en 192 et 512 (`vite.config.ts:43-45`).

## CI/CD et exploitation

### Points forts
CI complète : build, typecheck api/e2e, tests unitaires, knip, mesure du poids, gitleaks sur tout l'historique, `npm audit` bloquant, recherche de secrets dans `dist/`, harnais RLS qui échoue si un test est ignoré, répétition de la cible HDS (PostgreSQL 17 + PostgREST) et e2e sur le Preview du commit. Permissions du jeton GitHub en lecture par défaut.

### Moyenne
- **O-1 Production non conditionnée à la CI** : un push sur `main` déclenche directement le déploiement de production Vercel, et l'e2e ne tourne qu'ensuite, sur staging. Rien dans le dépôt n'oblige le déploiement à attendre les checks : cela dépend de la protection de branche, réglée hors du code (`docs/BRANCH_PROTECTION.md`, point 7 de SECURITE.md).
- **O-2 Migrations appliquées à la main** (`CHECKLIST_RELEASE.md`) : sans contrôle automatique de dérive entre le dépôt et la production (hors job de répétition), un écart passe inaperçu.
- **O-3 Accès de staging en variables non secrètes** : `E2E_PATIENT_CODE*` et `E2E_STRUCTURE_TOKEN` sont dans `vars` (`.github/workflows/ci.yml`, `security.yml`), donc non masqués dans les journaux. Ce sont des accès de staging (données fictives), mais ils devraient être en `secrets`.

### Faible
- **O-4 Actions épinglées par tag** (S-15).
- **O-5 Logs Vercel à rétention courte**, compensés par Sentry pour quelques signaux (rate limit). Il n'y a pas d'alerte sur les échecs du cron (statut 207), à vérifier côté Sentry.
