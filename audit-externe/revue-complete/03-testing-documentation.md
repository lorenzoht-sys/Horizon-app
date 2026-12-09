# Phase 3 : tests et documentation

## Tests

### État observé
- Unitaires (Vitest) : 73 fichiers dans `src/lib`, 15 dans `src/utils`, 21 dans `api/_lib`, 4 dans `api/` (handlers `_me`, `_seance`, admin), 5 dans les Edge Functions (modules purs).
- Base locale : 28 specs dans `tests/db` (facturation, triggers), lancées par le job `base-locale`.
- Harnais RLS : `tests/security/` (2 specs, 225 cas selon la doc) contre staging. Le résultat est vérifié par `scripts/verifier-resultat-harnais.mjs` : un test ignoré fait échouer le job.
- E2E (Playwright) : 33 entrées dans `e2e/` et 19 parcours mobiles, sur le Preview Vercel du commit testé.
- Bonne pratique : la logique est extraite en `_lib/` pur pour être testable sans HTTP.

### Élevée
- **T-1 Aucun test ne protège contre la troncature des listes** (P-1) : aucun jeu de plus de 1 000 séances, ni en `tests/db` ni en e2e. Le défaut est invisible sur les jeux de démo.
- **T-2 Routes qui contournent la RLS sans test dédié** : `api/seances/supprimer-planifiees.ts` (suppression en masse) n'a ni test unitaire ni test e2e (0 référence). `api/patient/push-subscribe.ts` et `api/patient/retour-seance.ts` n'en ont pas non plus (0 référence). Les handlers `activite.ts`, `claude.ts` et `structure/data.ts` ne sont couverts que par l'e2e, sur leurs chemins nominaux.

### Moyenne
- **T-3 Aucun test de composant ni de hook React** (pas de Testing Library) : `useAgenda`, `useParticipants` et les écrans de 1 000 lignes et plus ne sont vérifiés que par l'e2e.
- **T-4 Aucune mesure de couverture** : pas de `coverage` dans `vitest.config.ts` ni dans `package.json`, donc pas de seuil en CI.
- **T-5 Règle `retries: 0` non respectée** : `e2e/06-connexion-patient.spec.ts`, `e2e/07-seance-coche-exercice.spec.ts` et `e2e/11-rappels-patient.spec.ts` consomment une connexion patient via l'interface, sans `test.describe.configure({ retries: 0 })`, alors que `playwright.config.ts:45` fixe `retries: 1` en CI. C'est contraire à la règle de `CLAUDE.md` et ça augmente le risque de 429 en cascade. `e2e/09` (le test qui provoque volontairement le 429) n'a pas non plus `retries: 0`.
- **T-6 Les scénarios de sécurité négatifs ne sont pas testés** : jeton patient d'un bénéficiaire archivé, praticien banni qui appelle `/api/patient/session`, rafale parallèle sur le rate limit, `endpoint` push arbitraire.

### Faible
- **T-7 Nettoyage de `e2e/09` par fenêtre de temps** (`delete().gte('created_at', debut)`), sans filtre par IP. Il peut effacer les tentatives d'un autre run concurrent, ce qui est contraire à la règle « filtre explicite par identifiant » de `CLAUDE.md`.

## Documentation

### Points forts
Documentation abondante et à jour dans l'ensemble : `docs/ARCHITECTURE.md`, `docs/SECURITE.md` (points ouverts tenus à jour), `docs/CARTOGRAPHIE-DONNEES.md` (qui lit quelle table), `docs/SCHEMA.md`, `docs/FACTURATION.md`, `CHECKLIST_RELEASE.md`. Les commentaires expliquent le pourquoi et l'historique, comme le demande la convention.

### Moyenne
- **D-1 README inexact sur l'accès patient** : `README.md:47` décrit le code comme « prénom + année ». C'est faux : le code fait 8 caractères aléatoires (`src/utils/codeAcces.ts`). `README.md:58` cite une route `login`, fusionnée depuis dans `session.ts`.
- **D-2 Le flux ICS n'est pas documenté côté sécurité ni données** (S-3) : absent des tableaux « Accès » et « Points ouverts » de `docs/SECURITE.md`.
- **D-3 Aucune durée de conservation documentée** pour les IP et les journaux (S-8).

### Faible
- **D-4 `docs/SECURITE.md:69` cite `api/organisation`**, renommée `api/admin` le 2026-12-01.
- **D-5 Pas de contrat d'API** (schémas de requête et de réponse) pour les 12 routes : il faut lire chaque en-tête de fichier.
- **D-6 Commentaires très longs**, parfois plus longs que le code (par exemple `api/_lib/guard.ts`, `api/patient/me.ts`). Ils sont précieux pour l'historique, mais l'information devient difficile à retrouver : une partie gagnerait à passer en ADR.
