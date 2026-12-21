# Backlog de nettoyage et de fiabilisation

Source : audit de structure et de qualité de décembre 2026 (front `src/`,
routes `api/`, tests). Ce fichier se consomme avec `/chantier <identifiant>`.

Règles du backlog :

- Un lot = une branche `claude/<identifiant>` = une PR. Le skill ne fusionne
  jamais ; la fusion reste une décision humaine (`CHECKLIST_RELEASE.md`).
- Les lots **sans changement de comportement** passent en premier.
- Chaque lot pose son filet de tests **avant** de toucher au code, et
  prouve qu'un test peut échouer.
- `Visibilité` : tout lot marqué visible doit le signaler dans une section
  à part du rapport de PR (règle de `CLAUDE.md`).
- `Accord` : un lot marqué « accord requis » s'arrête avant toute migration
  appliquée ou toute décision métier, et attend l'utilisateur.
- Les correctifs de sécurité ne figurent pas ici : le dépôt est public. Ils
  sont suivis hors dépôt.
- Statuts : `à faire`, `en cours (branche)`, `en revue (branche, date)`,
  `fusionné`. Un lot sans ligne `Statut` est `à faire`.

Contrainte technique : Vitest tourne en environnement `node` et n'inclut que
`src/lib/**`, `src/utils/**`, `api/**`, `supabase/functions/**`. Hooks,
composants et pages ne sont pas testables tels quels : on **extrait la logique
dans `src/lib/`** et on la teste là.

---

## Étape 0 : garde-fous (aucun changement de comportement)

### Q-01 : étendre le test de couches
- Agent : `testeur`. Statut : en revue (`claude/q-01-test-couches`, 2026-12-11).
- Périmètre : `src/lib/acces/couches.test.ts`.
- Ajouter la détection, dans `src/pages/` et `src/components/`, de
  `supabase.(auth|functions|storage|channel)`, de `fetch('/api/…')` et de
  l'import de `lib/supabase` ; et des imports `hooks/ → components/` et
  `utils/ → components/`. Chaque règle a une liste blanche **gelée** des
  violations actuelles. Le test échoue sur toute nouvelle violation et sur
  toute entrée devenue obsolète.
- Critère de fin : test vert ; preuve d'échec avec une violation ajoutée
  temporairement.
- Visibilité : aucune.

### Q-02 : garde en cliquet contre les dates UTC
- Agent : `testeur`. Statut : en revue (`claude/q-02-garde-dates-utc`, 2026-12-11).
- Périmètre : nouveau `src/lib/dates.garde.test.ts`.
- Échoue sur tout nouveau `toISOString().slice(0, 10)`,
  `toISOString().split('T')` ou `new Date(a, m, 0).toISOString` hors liste
  blanche (64 occurrences actuelles, classées : écrites en base, affichage,
  correctes, à vérifier).
- Visibilité : aucune.

### Q-03 : `strict: true` dans `tsconfig.app.json`
- Agent : `nettoyeur`. Statut : en revue (`claude/q-03-strict-front`, 2026-12-11).
- Vérifié : `tsc --strict` donne 0 erreur sur le front aujourd'hui.
- Critère de fin : `npm run build` vert.
- Visibilité : aucune.

### Q-04 : cliquet ESLint dans la CI
- Agent : `nettoyeur`. Statut : en revue (`claude/q-04-cliquet-lint-ci`, 2026-12-11).
  Dépend du commit d'outillage `.claude/` (à fusionner avant).
- Périmètre : `package.json` (script `lint:cliquet` qui appelle
  `.claude/scripts/lint-cliquet.mjs`) et `.github/workflows/ci.yml`.
- Référence : `.claude/qualite/lint-reference.json` (213 erreurs).
- Critère de fin : CI verte ; une nouvelle erreur la fait échouer.
- Visibilité : aucune.

### Q-05 : `retries: 0` sur les e2e qui consomment une connexion patient
- Agent : `nettoyeur`. Statut : en revue (`claude/q-05-e2e-retries`, 2026-12-11).
- Périmètre : `e2e/06-connexion-patient`, `07-seance-coche-exercice`,
  `09-rate-limit-connexion-patient`, `11-rappels-patient` :
  `test.describe.configure({ retries: 0 })`. Ne pas toucher
  `playwright.config.ts`.
- Visibilité : aucune.

### Q-06 : outillage des agents utilisable depuis un worktree
- Agent : `nettoyeur`. Statut : en revue (`claude/q-06-outillage-worktree`, 2026-12-11).
- `.claude/scripts/verifier.sh` et `lint-cliquet.mjs` se placent à la racine
  du dépôt qui les contient, pas du dossier courant : lancés depuis un
  worktree, ils vérifient le checkout principal. Utiliser
  `git rev-parse --show-toplevel` du dossier courant.
- `eslint.config.js` : ajouter `.claude/worktrees` à `globalIgnores`, sinon
  le cliquet lancé depuis le checkout principal compte les worktrees des
  agents et échoue à tort (constaté le 2026-12-11).
- Mettre à jour le commentaire d'en-tête de `ci.yml` (Node 22, cliquet).
- Visibilité : aucune.

---

## Étape 1 : rangements (déplacements purs)

### Q-10 : imports inversés
- Agent : `refactoriseur`. Statut : en revue (`claude/q-10-imports-inverses`, 2026-12-18). Après Q-01.
- Déjà fait avant le lot : `EMPTY_WIZARD`/`WizardData` dans
  `src/lib/programmeWizard.ts` (#292) et `EMPTY_CONFIG_IA`/`ConfigIA` dans
  `src/lib/configProgrammeIA.ts` ; la liste blanche hooks/ → components/
  était déjà vide.
- Reste traité : `utils/exportPDF.ts`, `utils/exportDossierPDF.ts`,
  `utils/exportContratPDF.ts` et `utils/pdfALaDemande.ts` vers
  `components/export/` (ils rendent des composants React-PDF) ;
  `src/programme/ExerciceCard.tsx` vers `components/exercices/` ;
  `usePraticienSettings` de `mobile/ecrans/communs.tsx` vers
  `src/hooks/usePraticienSettings.ts`. `utils/exportRapportEvolutionPDF.ts`
  (jsPDF, aucun composant importé) reste dans `utils/`.
- Critère de fin : liste blanche utils/ → components/ de
  `src/lib/acces/couches.test.ts` vide ; référence lint resserrée si
  `react-refresh/only-export-components` baisse.
- Visibilité : aucune.

### Q-11 : découpage mécanique des gros fichiers
- Agent : `refactoriseur`. Statut : à faire.
- `StatsPage.tsx` (sections vers `pages/stats/`), `ContratsTab.tsx` (deux
  modales), `ProgrammeWizard.tsx` (étapes et sous-composants vers
  `components/programme/wizard/`), `ExercicesPage.tsx` (`DossierModal`,
  `DossierChip`).
- Couper/coller uniquement ; `git diff -M` doit voir des déplacements.
- Tests avant : e2e `18-agenda-desktop`, `15-edition-programme-modele`,
  `05-creation-programme`, `10-creation-contrat` verts sur le Preview.
- Visibilité : aucune.

---

## Étape 2 : extraire la logique pure vers `src/lib/` avec tests

Pour chaque lot : copier la fonction telle quelle dans `lib/`, la tester,
puis remplacer l'appel. Aucun changement de valeur.

### Q-20 : formulaire bénéficiaire
- `validerIBAN`, `formatIBAN`, `computeCompletion` (`ParticipantForm.tsx`)
  vers `lib/formulaireBeneficiaire.ts`.

### Q-21 : interprétation des tests physiques
- Seuils de `Step2_Physical.tsx` vers `lib/interpretationTestsPhysiques.ts`,
  **valeurs identiques**, tests aux bornes. Prépare Q-90 sans le trancher.

### Q-22 : patients à relancer
- `patientsARelancer` (`useAgenda.ts`) en fonction pure dans
  `lib/tableauDeBord.ts`, puis retirer `useParticipants()` de `useAgenda`
  (un chargement complet en moins sur 12 écrans).

### Q-23 : code mort de l'agenda
- Supprimer `seancesDeSemaine` (`useAgenda.ts`), exportée et jamais
  utilisée (agent `nettoyeur`).

### Q-24 : synthèse d'accueil commune
- `Dashboard.tsx` et `EcranAujourdhui.tsx`, **sans toucher** au filtre
  « à confirmer » (voir Q-91).

Visibilité de l'étape : aucune.

---

## Étape 3 : dates

### Q-30 : helper de dates unique (sans changement de comportement)
- Statut : en revue (`claude/q-30-helper-dates`, 2026-12-20).
- `src/lib/dates.ts` : `aujourdhui()`, `dernierJourDuMois`,
  `lundiDeLaSemaine`, `ajouterMois`, `jourLocal` ; fusion des formateurs
  dupliqués. Tests avec `TZ=Europe/Paris` et `vi.setSystemTime` : 00 h 30
  l'hiver, 01 h 30 l'été, 31 décembre 23 h 30, février bissextile,
  changement d'heure.
- Fait : seules les copies identiques au caractère près ont été fusionnées.
  Les exports existants restent en place, réexportés depuis `dates.ts`.
  - `jourLocal` (portailStructure) et `moisLocal` (copies dans
    `VueSeances.tsx` et `useChiffreAffaires.ts`).
  - `moisDecale` (statistiques) et `ajouterMois` (chiffreAffaires, qui ne
    s'en distinguait que par « -01 ») ; `dernierJourDuMois` (statistiques,
    tableauDeBord).
  - Libellés `fr-FR` lus à `T12:00` : `jourMoisAbregeAnnee` (agendaCommun
    `formatDate`, ContratsTab, SectionTarifContrat), `jourMoisAnnee`
    (ficheBeneficiaire, assistantContexte), `jourMoisAnneeSouple`
    (promptAssistant, buildCompteRenduStructureContext),
    `jourSemaineMoisAbrege` (CarteJournalSeance, CarteStats),
    `jourMoisAbrege` (mobile `communs.tsx`, StatsPage).
  - `moisCourantParis` réutilise `dateCivileParis` (même `Intl`, à
    l'identique).
  - `aujourdhui()` et `lundiDeLaSemaine` ne sont pas créés : il n'en
    existait aucune copie strictement équivalente (knip refuse les exports
    inutilisés).
- Laissé volontairement (pas strictement équivalent) :
  - `jourLocal` de `coursPatient.ts` et `ParticipantProfile.tsx:305`
    (`toLocaleDateString('sv-SE')`, dépend des données ICU) ;
  - `lundiDe`/`ajouterJours` (statistiques) contre
    `lundiDeLaSemaine`/`ajouterJoursCalendaires` (horaires) : `Date.UTC`
    décale les années 0 à 99 et normalise les dates invalides, ce que ne
    fait pas l'analyse d'une chaîne ISO ;
  - `fmt` des deux PDF de bilan (`new Date(d)` lit un jour seul en UTC,
    relève de Q-32) ; `dateLongue`/`dateCourte` du portail (`slice(0, 10)`
    de l'entrée) ; `ArchivesPage`, `DocumentsTab`, `AdminComptesPage`
    (garde contre une date invalide) ; `getMondayISO` (liste blanche,
    Q-32) ; `plusMois` (tableauDeBord, seul de son espèce) ;
  - toutes les occurrences de la liste blanche de `dates.garde.test.ts`.
    Seuls quatre numéros de ligne indicatifs y ont été décalés (ContratsTab,
    statistiques, tableauDeBord, assistantContexte).
- Visibilité : aucune.

### Q-31 : dates écrites en base
- Après Q-02 et Q-30. Une seule PR.
- Reprendre le classement de la liste blanche de Q-02 (relecture du
  2026-12-11) : `useFactures.ts:91` et `:142` relèvent de ce lot (statut
  enregistré en base) ; `excelImport.ts:300` n'est qu'un nom de fichier ;
  `ContratNouveauPage.tsx:107` relève de Q-32. Consentement, création de contrat,
  programmes, séance autonome, imports Excel, etc. (liste au §4.1 de
  l'audit).
- **Visibilité : desktop et mobile, entre 0 h et 1 h/2 h** (la date du jour
  devient juste).

### Q-32 : dates d'affichage et de décision
- `TODAY` de `agendaCommun.ts` calculé à l'appel, statut « en retard » des
  factures, bornes `min`/`max` des champs date ; `ContratsTab` (`dateMin`).
- **Visibilité : desktop et mobile, la nuit.**

---

## Étape 4 : factorisations

### Q-40 : gestionnaires d'agenda communs
- `src/lib/actionsSeance.ts` (orchestration pure, rappels injectés) et
  `src/hooks/useActionsSeance.ts`, partagés par `AgendaV2Page.tsx` et
  `EcranAgenda.tsx`. Environ 95 lignes dupliquées en moins.
- Tests avant : séance isolée, série « unique » et « toutes les
  suivantes », conflit, report.
- e2e : `18-agenda-desktop`, `mobile/30-agenda-mobile`,
  `mobile/17-cours-collectifs-mobile`.
- Visibilité : aucune.

### Q-41 : client API praticien unique
- `src/lib/acces/api.ts` (`appelerApi`, `appelerClaude`) ; migration des 9
  `fetch('/api/…')` de pages et composants et des 4 de `utils/`.
- **Visibilité : mobile** (l'assistant affiche un vrai message d'erreur) ;
  libellés d'erreur possiblement modifiés côté desktop : à signaler.

### Q-42 : authentification dans `lib/session.ts`
- Les appels `supabase.auth` des pages de connexion et de mot de passe
  passent par `lib/session.ts`. Aucun changement de comportement. Le
  correctif éventuel de `needsOnboarding` en cas d'erreur réseau est un
  lot à part (Q-43, **visible**).

---

## Étape 5 : écritures fiables

### Q-50 : vérifier le résultat de chaque écriture
- Environ 30 écritures Supabase sans contrôle d'erreur, dont trois toasts
  de succès affichés même en cas d'échec (`ProgrammePage.tsx`,
  `ModelesProgrammePage.tsx`). Helper testé `executerEcriture` dans `lib/`.
- **Visibilité : desktop et mobile** (un toast d'erreur remplace un faux
  succès).

### Q-51 : mises à jour atomiques de programme et de modèle
- `useProgrammeV2.ts` et `useProgrammesModeles.ts` font select, delete puis
  réinsertion : programme vidé si le réseau coupe, et contraire à la règle
  « jamais de select suivi de delete ». RPC transactionnelle via agent
  `redacteur-migration`.
- **Accord requis** (migration). Visibilité : aucune en nominal.
- Fait : programmes par `enregistrer_programme` (PR #289, migration
  20261214100000) ; modèles par `enregistrer_modele` (migration
  20261216100000, `src/lib/acces/modelesProgramme.ts`).

### Q-52 : zones
- `useZones.ts` : filtre explicite par praticien et par identifiants,
  contrôle d'erreur, RPC éventuelle (**accord requis** si RPC).

### Q-53 : garde de la page Paramètres
- `SettingsPage.tsx` : interdire l'enregistrement si la lecture a échoué
  (comme l'écran mobile).
- **Visibilité : desktop et mobile** (bandeau et bouton désactivé en cas
  de panne).

---

## Étape 6 : lectures robustes

### Q-60 : helper de pagination
- Statut : en revue (`claude/q-60-pagination`, 2026-12-18).
- `lib/acces/pagination.ts` `lireToutesLesPages` (boucle sur `.range()`).
  Tests : 0, 999, 1000, 2500 lignes, erreur à la 2ᵉ page (échec global).

### Q-61 : appliquer la pagination
- Statut : en revue (`claude/q-61-pagination-hooks`, 2026-12-18).
- `useAgenda`, `useCoursCollectifs`, `useContrats`, `useEvenementsAgenda`,
  `useParticipants`. PostgREST plafonne à 1000 lignes : au-delà, les
  séances les plus récentes disparaissent aujourd'hui sans erreur.
- Visibilité : aucune sous 1000 lignes ; au-delà, des données manquantes
  réapparaissent (à signaler).

### Q-62 : états d'erreur des lectures
- Les hooks exposent `erreur` ; bandeau « données indisponibles » au lieu
  d'une liste vide.
- **Visibilité : desktop et mobile.**

---

## Étape 7 : structure

### Q-70 : état partagé des données praticien (risque élevé)
- Un fournisseur unique au lieu de 28 montages de `useParticipants` et 12
  de `useAgenda`. Après Q-61. e2e complet et compteur de requêtes avant et
  après.

### Q-71 : découpage logique des gros composants
- `ParticipantProfile.tsx` (1506 lignes), `ParticipantForm.tsx`,
  `AssistantPage.tsx`, `ExercicesPage.tsx`. Objectif : aucun composant au-
  dessus de 600 lignes, `react-hooks` à 0 sur les fichiers touchés. Après
  Q-11, Q-2x et Q-40.

### Q-72 : tests des routes `api/` non couvertes
- Agent `testeur`. Une route par lot, fichier `_xxx.test.ts` (préfixe
  obligatoire pour ne pas créer de fonction Vercel).
- api/structure/data.ts : en revue (`claude/q-72-tests-structure-data`, 2026-12-18).
- Statut `seances/supprimer-planifiees` et `planning/ics` : en revue
  (`claude/q-72-tests-seances-planning`, 2026-12-18).

---

## Étape 9 : décisions métier (accord requis, non délégables)

### Q-90 : seuils cliniques
- Trois sources divergentes (`Step2_Physical.tsx`, `DossierPDF.tsx`,
  `data/norms.ts`) pour TUG, lever de chaise, Hand Grip, équilibre. Choisir
  une source unique. **Visible**, impact sur les PDF remis.

### Q-91 : « à confirmer »
- Desktop et mobile ne déclenchent pas au même moment. Aligner ou
  documenter. **Visible.**

### Q-92 : code de facturation dormant
- Environ 450 à 600 lignes derrière `EBAUCHE_FACTURATION_VISIBLE = false`
  (`StatsPage.tsx`, `StructureDetail.tsx`) : supprimer, ou corriger avant
  toute réactivation (`dernierJourMois` faux).

### Q-93 : format de `dateCreation` des bénéficiaires
- Horodatage complet en mobile, date seule en desktop.

---

## Ordre recommandé

```
Q-01 … Q-06                  garde-fous, indépendants
Q-10 → Q-11                  après Q-01
Q-20 … Q-24                  indépendants
Q-30 → Q-31 → Q-32           après Q-02 ; Q-31/Q-32 visibles la nuit
Q-40                         après Q-11
Q-41 → Q-42 (→ Q-43)         Q-41 visible mobile
Q-50, Q-53                   visibles
Q-51, Q-52                   accord requis (migration)
Q-60 → Q-61 → Q-62           Q-62 visible
Q-70, Q-71, Q-72             après les précédents
Q-90 … Q-93                  sur décision
```
