# Phase 1 : qualité du code et architecture

Revue menée directement (pas d'agent délégué disponible dans cette session), par lecture du code au commit `ac14828`.

## Constats qualité du code

### Élevée
- **Q-1 Requêtes sans borne soumises au plafond PostgREST de 1 000 lignes** : `src/hooks/useAgenda.ts:39-42` (`seances` en `select('*')`, tri ascendant, sans `range`/`limit`), `src/hooks/useCoursCollectifs.ts:36-37`, `src/hooks/useParticipants.ts:38-41`. Détaillé en phase 2 (P-1), c'est aussi un défaut de correction.

### Moyenne
- **Q-2 Gestionnaires `api/` non typés** : tous les handlers sont `(req: any, res: any)` (36 occurrences de `any` dans `api/` hors tests, 69 dans `src/`). La validation des corps est faite à la main, branche par branche (`api/patient/activite.ts`, `api/seances/supprimer-planifiees.ts`) : aucun schéma partagé et aucune inférence de types.
- **Q-3 Code répété** : le bloc `getServiceClient()` + `try/catch` + 500 est recopié dans chaque route. `enTetesCors` est recopié dans 3 Edge Functions. `VISIBILITE_DEFAULT` existe en 3 exemplaires (`api/patient/me.ts:36`, `src/components/participant/ModalEspacePatient.tsx:9`, `src/lib/mappers.ts:107`). La forme et l'empreinte du jeton de facture sont dupliquées entre `facture-lien/lien.ts` et `facturation-envoi/envoi.ts` (c'est documenté, et un test vérifie qu'elles restent identiques).
- **Q-4 Fichiers très longs** : `ParticipantProfile.tsx` (1 506 lignes), `ParticipantForm.tsx` (1 381), `StatsPage.tsx` (1 371), `ProgrammeWizard.tsx` (1 032), `AgendaV2Page.tsx` (1 029), `AssistantPage.tsx` (883). Chacun de ces composants concentre état, effets et rendu.
- **Q-5 Rate limits « vérifier puis enregistrer » non atomiques et ouverts en cas d'erreur** : `api/_lib/patientAuth.ts:64-71`, `api/_lib/rateLimit.ts`, `api/_lib/structureAuth.ts`. `count ?? 0` laisse passer la requête quand le comptage échoue. Sécurité, voir S-4.

### Faible
- **Q-6 Champ historique `messagePierre`** (prénom d'un praticien dans le modèle de données), maintenu en parallèle de `messagePraticien` (`api/patient/me.ts:215`, `src/lib/mappers.ts:125-130`, `src/pages/espace-patient/EcranAccueil.tsx:67`).
- **Q-7 Erreurs avalées** : plusieurs écritures `await supabase.from(...).insert(...)` ignorent l'erreur, par exemple `logAuditEvent` (`api/_lib/patientAuth.ts`), `recordLoginAttempt` et `push-subscribe` DELETE. Si l'insertion d'audit échoue, aucune trace n'en reste.
- **Q-8 Edge Function `analyser-seance`** : elle utilise encore `serve` de `deno.land/std@0.168.0`, alors que les autres fonctions utilisent `Deno.serve`.

## Constats architecture

### Moyenne
- **A-1 Pas de couche de cache ni d'état partagé pour les données praticien** : `useParticipants()` est appelé dans 27 fichiers et recharge tout à chaque montage. `useAgenda()` l'appelle lui-même (`src/hooks/useAgenda.ts:35`). Il n'y a ni React Query/SWR ni contexte. Conséquences : requêtes en double, états divergents entre écrans, coût réseau sur mobile.
- **A-2 Le backend importe du code front** : `api/structure/data.ts:13` importe `../../src/lib/profilPortail.js`. Le couplage est assumé (logique partagée), mais la frontière `api/` ↔ `src/` n'est ni outillée ni documentée comme règle.
- **A-3 Plafond de 12 fonctions Vercel atteint** (12/12) : il impose des routes « fourre-tout » à dispatch (`api/patient/activite.ts`, `api/admin.ts`, `api/patient/session.ts`), dont l'autorisation et le rate limit sont partagés et le test est plus difficile. La dette est connue et documentée.
- **A-4 Génération des secrets d'accès côté client** : `code_acces` (`src/hooks/useParticipants.ts:70`), `token_acces` des structures (`src/hooks/useStructures.ts:74`) et `token_planning_ics` sont tirés dans le navigateur (CSPRNG correct). La base accepte toute valeur écrite par un praticien authentifié : aucune contrainte de forme ni d'entropie côté SQL.

### Faible
- **A-5 Privilèges par défaut larges hérités de la baseline** : `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS TO anon/authenticated` (`supabase/migrations/20260528000000_baseline_schema_prod.sql:3849-3850`). Toutes les fonctions `SECURITY DEFINER` vérifiées ont un `REVOKE` explicite (46/46, contrôle scripté). Le risque ne porte donc que sur une fonction future qui l'oublierait.
- **A-6 Politiques nommées `orga_*`** après le retrait des organisations (`20261201150000_retrait_organisations.sql`), par exemple `orga_lecture_rappels_envoyes` (baseline:2780) : ces noms ne décrivent plus la règle.

## Points à transmettre à la phase 2
- Requêtes non bornées (Q-1) : correction et performance.
- Rate limits non atomiques et ouverts en cas d'erreur (Q-5).
- Fonctions sans rate limit (routes patient hors `activite`, `analyser-seance`).
- Secrets d'accès sans révocation (jeton patient 30 j, jeton ICS sans expiration).
