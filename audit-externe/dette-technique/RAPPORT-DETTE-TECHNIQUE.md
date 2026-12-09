# Rapport de dette technique : Horizon (Mouv'APA, paquet `mouvtrack`)

Analyse menée en lecture seule le 2026-12-09 sur la copie de travail `/home/user/Horizon-app`
(dernier commit : `feat(facturation): marquer réglé sans envoyer, e-mail en option (#268)`, clone
superficiel de 68 commits). Aucun fichier du dépôt n'a été modifié. Aucun appel réseau, aucun
`npm install`.

**Limites de l'analyse.** `node_modules` est absent : ni `tsc`, ni `npm run lint`, ni Vitest, ni
`npm audit` n'ont pu tourner. Les mesures viennent de `wc`, `grep`, `find`, `git log` et de la
lecture du code. L'historique git est tronqué, donc la fréquence de modification des fichiers
n'est qu'indicative. Les estimations d'effort sont en heures de développement, pour une personne
qui connaît déjà le projet. Elles ne comptent pas la recette ni la revue.

---

## 1. Synthèse

Le projet est **bien outillé pour un dépôt de cette taille** : migrations idempotentes, toutes
avec un bloc de contrôle (sauf la baseline), harnais RLS, répétition de la migration HDS en CI,
knip bloquant, un garde-fou d'architecture testé, et des commentaires qui expliquent le *pourquoi*.
La dette se concentre surtout dans le **front** (83 259 lignes, 487 fichiers) :

1. **Un risque de troncature silencieuse des données** : des hooks chargent toutes les lignes
   d'une table sans pagination, alors que PostgREST plafonne à 1 000 lignes (§3, A3).
2. **TypeScript n'est pas en mode `strict` côté front**, contrairement à ce que dit `CLAUDE.md`
   (A1).
3. **Des composants géants** : 8 fichiers de plus de 800 lignes, dont un composant de 1 393
   lignes (C2).
4. **De la logique dupliquée entre desktop et mobile** (agenda, wizard de programme, appels à
   l'IA) et une gestion des dates éclatée, avec un risque de décalage UTC/Paris (C3 à C6).
5. **Environ 600 lignes de code mort** derrière un interrupteur figé à `false` depuis le
   2026-10-05 (C7).
6. **Aucun test de composant ni de hook** : 0 fichier `*.test.tsx`, 46 hooks non testés (T1).

Un **bug réel** a été trouvé en passant : `src/pages/ParticipantProfile.tsx:285`, l'expression
`/s+/g` (au lieu de `/\s+/g`) remplace les lettres « s » du nom de fichier du PDF de programme
(C1).

---

## 2. Tableau de bord des métriques (mesuré le 2026-12-09)

```yaml
taille:
  src:                 { fichiers: 487, lignes: 83259 }
  api:                 { fichiers: 60,  lignes: 8882, routes: 12/12 (plafond Vercel Hobby atteint) }
  supabase_functions:  { fichiers: 15,  lignes: 2778, fonctions: 4 }
  e2e:                 { fichiers: 49,  lignes: 5623, specs: 46 }
  migrations_sql:      52 (+ 98 archivées)

complexite_front:
  fichiers_plus_de_1000_lignes: 7    # dont 2 référentiels de données (src/data/)
  fichiers_plus_de_500_lignes: 28
  plus_gros_composant: "ParticipantProfile, 1393 lignes, 20 useState, 63 ternaires, 91 &&"
  styles_inline_style_attr: 2210      # style={{ … }}
  couleurs_hex_codees_en_dur: 1240

typage:
  strict_front: false                 # tsconfig.app.json ; true pour api/ et e2e/
  any_hors_tests: 105                 # dont mappers.ts 15, MarkdownRendu.tsx 13, api/patient/me.ts 12
  handlers_api_req_res_any: 13 fichiers
  client_supabase_type: false         # createClient sans générique Database
  eslint_disable: 12                  # dont 6 react-hooks/exhaustive-deps

duplication_reperee:
  handlers_agenda_desktop_mobile: ~110 lignes identiques
  appels_fetch_api_claude: 8 sites
  "aujourd'hui en UTC (toISOString().slice/split)": 63 occurrences dans 40 fichiers
  "new Date(x + 'T12:00')": 55 occurrences dans 34 fichiers
  "toLocaleDateString('fr-FR')": 84 occurrences
  dateCivileParis_reimplementee: 3 copies
  palette_AVATAR_COLORS: 5 copies (2 palettes différentes)

tests:
  src_lib: 74 fichiers de test pour 88 modules
  src_utils: 15 pour 31
  hooks_composants_pages: 0 test (46 hooks, 119 composants, 92 pages)
  couverture_mesuree: non (pas de --coverage)
  e2e_connexion_patient_sans_retries_0: 3 specs

dependances:
  bibliotheques_pdf_front: 4 (@react-pdf/renderer, jspdf, html2canvas, pdfmake) + pdf-lib serveur
  bibliotheques_icones: 2 (lucide-react : 115 fichiers, @tabler/icons-react : 10)
  bibliotheques_qr: 2 (qrcode, qrcode.react)
  hors_registre_npm: 1 (xlsx, tarball cdn.sheetjs.com, veille manuelle documentée)
  outil_non_declare_execute_en_CI: tsx (npx tsx, version non figée)
  montees_de_version_dependabot: désactivées (open-pull-requests-limit: 0)

journalisation:
  console_front: 150
  console_serveur: 75
```

---

## 3. Inventaire de la dette

**Barème.** Impact (I) de 1 à 5 : 5 = risque sur les données de santé, l'intégrité ou la
conformité ; 1 = cosmétique. Effort (E) de 1 à 5 : 1 = moins d'une demi-journée ; 5 = plus de
trois semaines. **Score = I × (6 − E)**, sur 25 : plus il est haut, plus l'élément mérite d'être
traité tôt. La colonne « h » donne l'effort estimé en heures.

### 3.1 Code

| ID | Dette | Emplacement | I | E | Score | h |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | **Bug** : la regex `/s+/g` (au lieu de `/\s+/g`) remplace les « s » du nom du programme dans le nom du fichier PDF (« seances » devient « -eance- »). | `src/pages/ParticipantProfile.tsx:285` | 2 | 1 | 10 | 0,5 |
| C2 | Composants géants : `ParticipantProfile` (1 506 l. ; composant de 1 393 l. ; 20 `useState` ; JSX à partir de la l. 506), `ParticipantForm` (1 381 l. ; composant l. 181-1371, JSX d'environ 980 l. à partir de la l. 388 ; 17 `useState`), `StatsPage` (1 371 l.), `ProgrammeWizard` (1 032 l. ; `ExercicePickerModal` de 224 l. à la l. 401), `AgendaV2Page` (1 029 l. ; composant de 888 l. à la l. 141), `AssistantPage` (883 l. ; composant de 765 l.), `ContratsTab` (881 l. ; composant de 670 l. à la l. 211), `ExercicesPage` (806 l. ; 24 `useState`). | voir colonne | 4 | 4 | 8 | 120 |
| C3 | Logique d'édition, de suppression, de restauration et de report des séances en série **copiée à l'identique** entre desktop et mobile (environ 110 lignes, mêmes toasts, même `toastConflitSerie`). Le commentaire mobile revendique « aucune divergence » : la parité tient donc à une discipline manuelle. | `src/pages/AgendaV2Page.tsx:282-585` ; `src/pages/mobile/ecrans/EcranAgenda.tsx:299-406` | 4 | 2 | 16 | 6 |
| C4 | Conversion du wizard en payload `createProgramme` et construction du programme IA (objectif, réponses, catalogue, dernier bilan) dupliquées. | `src/pages/ParticipantProfile.tsx:332-404` ; `src/pages/ProgrammePage.tsx:465-556` | 3 | 1 | 15 | 3 |
| C5 | Huit appels `fetch('/api/claude')` écrits à la main, avec trois gestions d'erreur différentes (`res.ok` vérifié, non vérifié, ou `data.error` lu sans statut). C'est aussi le point de sortie des données pseudonymisées vers l'IA. | `AssistantPage.tsx:380`, `EcranAssistant.tsx:65`, `ComparaisonPage.tsx:256`, `GenererCompteRenduModal.tsx:83`, `genererInterpretation.ts:118`, `reformulerMessageBeneficiaire.ts:22`, `genererProgrammeIA.ts:142` et `:335` | 4 | 2 | 16 | 6 |
| C6 | Dates : 63 calculs de « date du jour » en UTC (`toISOString().slice(0,10)` ou `split('T')[0]`) dans 40 fichiers, alors que l'application vit en Europe/Paris. Entre minuit et 1 h (2 h l'été), le jour affiché ou enregistré est celui de la veille. `dateCivileParis` existe déjà, mais en 3 copies. S'y ajoutent 55 `new Date(x + 'T12:00')` et 84 `toLocaleDateString('fr-FR')` écrits à la main. | ex. `ParticipantProfile.tsx` (`useContextesBilans(…, new Date().toISOString().slice(0, 10), …)`), `horaires.ts:199` ; copies : `src/lib/tarifsContrats.ts:50`, `api/_lib/rappels.ts:113`, `api/_lib/cronTaches.ts:63` | 4 | 3 | 12 | 24 |
| C6-bis | **Conséquence concrète de C6, risque de perte de données** : `ContratsTab` calcule `today` en UTC et l'envoie comme `dateMin` à `/api/seances/supprimer-planifiees`, qui supprime les séances `planifiee` dont `date >= dateMin`. Si l'on termine ou supprime un contrat entre minuit et 1 h à Paris (2 h l'été), les séances **de la veille** restées « planifiées » (non validées) sont supprimées. | `src/components/participant/ContratsTab.tsx:229`, `:336`, `:381`, `:427`, `:488` ; `api/seances/supprimer-planifiees.ts:60` | 5 | 1 | 25 | 1 |
| C7 | **Code mort derrière un interrupteur figé** : `EBAUCHE_FACTURATION_VISIBLE = false` depuis le 2026-10-05. Il désactive `SectionFactures` et `exportFacturePDF` (environ 400 l.), le bloc de facturation de la fiche structure, le hook `useFactures` (213 l.) et deux des trois usages de `jspdf`. `useFactures()` reste **monté** dans `StructureDetail`, ce qui déclenche une requête inutile à chaque ouverture. knip ne le voit pas, car le code reste référencé. | `src/lib/featuresFacturation.ts:16` ; `src/pages/StatsPage.tsx:89-487`, `:1254` ; `src/pages/StructureDetail.tsx:40`, `:80-140`, `:199-270` ; `src/hooks/useFactures.ts` ; test `src/lib/featuresFacturation.test.ts:63` | 3 | 1 | 15 | 4 |
| C8 | Petites constantes copiées-collées : `AVATAR_COLORS` en 5 copies avec 2 palettes différentes (même bénéficiaire, couleur différente selon l'écran) ; `avatarColor` en 2 copies ; libellés Borg et bien-être redéfinis localement. | `ParticipantProfile.tsx:65`, `ParticipantCard.tsx:29`, `CarteProchainsBilans.tsx:7`, `CarteProchainRendezVous.tsx:13`, `EcranAujourdhui.tsx:47` ; `ParticipantProfile.tsx:88-103` | 2 | 1 | 10 | 2 |
| C9 | 105 `any` hors tests : tous les `dbToX(row: any)` (`src/lib/mappers.ts`, 15) ; les handlers `(req: any, res: any)` de 13 fichiers `api/` ; `MarkdownRendu.tsx` (13) ; `api/patient/me.ts` (12). | voir colonne | 3 | 3 | 9 | 16 |
| C10 | Deux systèmes de style concurrents : Tailwind pour le desktop, objets de style inline pour le mobile et l'espace patient (2 210 `style={{`, 1 240 couleurs hex en dur, objet `C` dans `pages/mobile/ecrans/communs.tsx`, `inputStyle`/`btnPrimary` exportés par `ProgrammeWizard.tsx:159-241`). Deux bibliothèques d'icônes. | `EcranProgramme.tsx` (112 styles inline), `ProgrammeWizard.tsx` (97), `AssistantPage.tsx` (75)… | 3 | 4 | 6 | 60 |
| C11 | `npm run lint` remonte des erreurs pré-existantes et ne tourne pas en CI (seule la règle `rules-of-hooks` est bloquante). 6 `exhaustive-deps` désactivés à la main. | `.github/workflows/ci.yml:9-13`, `:156-157` ; `AssistantPage.tsx:169`, `:446` ; `ProgrammePage.tsx:454` ; `NewBilan.tsx:52` ; `ContratNouveauPage.tsx:92` ; `DicteePostSeance.tsx:230` | 3 | 2 | 12 | 10 |
| C12 | `console.log` du prompt complet laissé en commentaire, avec l'invitation « Décommenter pour débugger ». Le prompt contient des données de santé, même pseudonymisées. | `src/pages/AssistantPage.tsx:392` | 3 | 1 | 15 | 0,25 |

### 3.2 Architecture

| ID | Dette | Emplacement | I | E | Score | h |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | **Pas de `"strict": true` pour le front.** `tsconfig.app.json` n'active que `noUnusedLocals`/`noUnusedParameters`, donc ni `strictNullChecks` ni `noImplicitAny`. `CLAUDE.md:10` affirme pourtant « TypeScript (strict, …) ». `api/` et `e2e/` sont bien en `strict`. Sur 83 000 lignes qui manipulent des données de santé, les `undefined` non vérifiés sont la première source de plantage à l'écran. | `tsconfig.app.json:18-22` | 5 | 4 | 10 | 80 |
| A2 | Client Supabase **non typé** (`createClient` sans générique `Database`) et 27 fonctions de conversion snake_case/camelCase écrites à la main sur des `row: any`. `src/types/index.ts` fait 1 168 lignes et 95 types, et c'est l'un des fichiers les plus modifiés (14 commits sur 68). Une colonne renommée par migration ne casse aucune compilation. | `src/lib/supabase.ts:101` ; `src/lib/mappers.ts:42-692` ; `src/types/index.ts` | 4 | 3 | 12 | 24 |
| A3 | **Risque de troncature silencieuse.** `useAgenda` lit `seances` en `select('*')`, triées par date croissante, sans pagination. `useParticipants` lit tous les bénéficiaires avec **tous** leurs bilans et programmes imbriqués. PostgREST plafonne à `max_rows = 1000` (`supabase/config.toml:18` ; même valeur dans la CI, `PGRST_DB_MAX_ROWS=1000`). Au-delà de 1 000 séances par praticien (20 bénéficiaires × 1 séance par semaine sur un an), ce sont les séances **futures** qui disparaissent, sans erreur. Le plafond de production reste à vérifier. | `src/hooks/useAgenda.ts:39-42` ; `src/hooks/useParticipants.ts:38-41` | 5 | 2 | 20 | 8 |
| A4 | Aucune couche de cache ni de partage des données : chaque hook recharge sa table à chaque montage. `useParticipants()` est appelé 30 fois et `useAgenda()` 12 fois. `useAgenda` appelle lui-même `useParticipants`. Pour afficher **un** bénéficiaire, `ParticipantProfile` monte `useParticipants`, `useAgenda`, `useContrats`, `useCoursCollectifs` et `useStructures`, soit la totalité des données du praticien. C'est de la sur-collecte de données de santé, et la charge croît avec le nombre de bénéficiaires. | `src/pages/ParticipantProfile.tsx:114-137` ; `src/hooks/useAgenda.ts:35` | 4 | 4 | 8 | 60 |
| A5 | Le garde-fou de couches ne détecte que `.from(` et `.rpc(`. Il laisse donc passer `supabase.auth.*` dans des pages, `supabase.functions.invoke` dans un composant, et les `fetch('/api/…')` des pages et composants. | `src/lib/acces/couches.test.ts:10` ; `LoginPage.tsx:26`, `ForgotPasswordPage.tsx:78`, `ResetPasswordPage.tsx:145`, `DicteePostSeance.tsx:192` | 2 | 1 | 10 | 3 |
| A6 | Plafond de 12 fonctions Vercel : des routes « fourre-tout » multiplexées par un champ `type`. `activite.ts` traite 5 actions dans un seul handler de plus de 300 lignes à base de `if`. `cron/rappels.ts` porte 4 traitements sous un nom devenu trompeur. Les deux points sont documentés et assumés, mais le dispatch reste à la main. | `api/patient/activite.ts:11-17`, `:36`, `:89-362` ; `api/cron/rappels.ts:6-26` | 3 | 3 | 9 | 10 |
| A7 | Deux cibles d'infrastructure entretenues en parallèle : Vercel + Supabase en production, Clever Cloud (HDS) préparé, avec des couches de compatibilité `compatVercel.mjs`/`compatDeno.mjs`. C'est transitoire et testé en CI, mais chaque nouvelle route doit rester compatible avec les deux. | `clevercloud/README.md`, `clevercloud/serveur/` | 3 | 5 | 3 | (bascule) |
| A8 | Edge Functions : les en-têtes CORS et le helper `json()` sont copiés dans 3 fonctions, et `empreinteJeton` dans 2. `analyser-seance` utilise encore `serve` de `deno.land/std@0.168.0` et un import `esm.sh`, sans `deno.json`, alors que les 3 autres utilisent `Deno.serve` et un `deno.json`. Il n'y a pas de dossier `_shared/`. | `supabase/functions/analyser-seance/index.ts:21-76` ; `facturation-envoi/index.ts:31-46` ; `facture-lien/index.ts:18-33` ; `facturation-envoi/envoi.ts:66` ; `facture-lien/lien.ts:15` | 2 | 1 | 10 | 4 |
| A9 | Programmes V1 et V2 cohabitent : `useProgramme` (V1) et `useProgrammeV2`, rapprochement dans `programmeActifV2.ts`, longs commentaires de contournement dans la fiche. Ce point correspond au lot 4 de `docs/NETTOYAGE.md`. | `src/pages/ParticipantProfile.tsx:116-117`, `:227-234`, `:275-280` ; `src/lib/programmeActifV2.ts` | 3 | 3 | 9 | 16 |
| A10 | Identifiants des modèles d'IA codés en dur à 4 endroits, front compris. Changer de modèle demande de modifier 4 fichiers et de redéployer le front. | `api/claude.ts:91-94` ; `supabase/functions/analyser-seance/index.ts:176` ; `src/utils/reformulerMessageBeneficiaire.ts:25` ; `src/utils/genererProgrammeIA.ts:338` | 2 | 1 | 10 | 2 |

### 3.3 Dépendances et technologie

| ID | Dette | Emplacement | I | E | Score | h |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | Quatre bibliothèques PDF côté front : `@react-pdf/renderer` (10 fichiers), `jspdf` (3, dont 2 dans le code mort de C7), `html2canvas` (1) et `pdfmake` (1 : `markdownToPdf.ts`, 1,8 Mo selon `docs/NETTOYAGE.md`). S'y ajoute `pdf-lib` côté serveur. C'est le lot 5, déjà identifié, de `docs/NETTOYAGE.md`. **Changement visible sur desktop** (rendu des PDF). | `src/utils/exportRapportEvolutionPDF.ts:1-2` ; `src/utils/markdownToPdf.ts:1-2` ; `package.json` | 3 | 3 | 9 | 24 |
| D2 | Doublons fonctionnels : `qrcode` et `qrcode.react`, `lucide-react` et `@tabler/icons-react` (10 fichiers), `uuid` (19 fichiers) alors que `crypto.randomUUID` est disponible (déjà utilisé 2 fois). | `src/utils/exportPDF.ts:9` ; `src/pages/mobile/ecrans/*.tsx` | 2 | 2 | 8 | 8 |
| D3 | `xlsx` installé depuis un tarball du CDN SheetJS, donc invisible pour `npm audit` et Dependabot. La veille manuelle est documentée, mais rien ne la déclenche. | `package.json:84` ; `.github/dependabot.yml` | 3 | 2 | 12 | 2 (procédure) |
| D4 | `tsx` n'est pas déclaré dans `package.json`, mais il est exécuté par `npx tsx` en CI (avec la clé `service_role` de staging dans l'environnement) et dans 9 scripts. La version est téléchargée et non figée à chaque run, ce qui expose à une attaque par la chaîne d'approvisionnement. knip l'ignore explicitement. | `.github/workflows/ci.yml:333` ; `knip.json` (`ignoreBinaries`) | 3 | 1 | 15 | 0,5 |
| D5 | Dependabot ne propose aucune montée de version ordinaire (`open-pull-requests-limit: 0`), seulement les correctifs de sécurité. Le retard de version s'accumule sans être mesuré. Les actions GitHub sont épinglées par tag majeur (`@v4`) et non par SHA. Le runner e2e est figé sur `ubuntu-24.04` à cause de Playwright 1.60. | `.github/dependabot.yml` ; `.github/workflows/ci.yml` (job e2e) | 2 | 2 | 8 | 4 / mois |

### 3.4 Tests

| ID | Dette | Emplacement | I | E | Score | h |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | **Aucun test de hook ni de composant** : 0 `*.test.tsx`, et le motif `include` de Vitest ne couvre ni `src/hooks/`, ni `src/components/`, ni `src/pages/`. Les hooks qui écrivent en base (`useParticipants` 231 l., `useProgrammeV2` 388 l., `useAgenda` 231 l.) ne sont vérifiés que par l'e2e. | `vitest.config.ts` | 4 | 3 | 12 | 30 |
| T2 | Modules métier sans test voisin : `bibliothequeExercices.ts` (342 l.), `promptAssistant.ts` (333 l., couvert en partie par le test de non-fuite), `patientApi.ts` (297 l.), `analyse-tournee.ts` (214 l.), `settingsPraticien.ts` (203 l.), `anamnese.ts` (202 l.), `kmeans.ts`. | `src/lib/`, `src/utils/` | 3 | 2 | 12 | 16 |
| T3 | Pas de mesure de couverture (`vitest run` sans `--coverage`). On ne peut pas suivre l'objectif. | `package.json` (scripts) | 2 | 1 | 10 | 2 |
| T4 | **Règle du projet non respectée** : trois specs qui consomment une connexion patient (rate-limit partagé de 5 tentatives par 15 minutes) n'ont pas `test.describe.configure({ retries: 0 })`, alors que la CI rejoue une fois (`retries: process.env.CI ? 1 : 0`). | `e2e/06-connexion-patient.spec.ts`, `e2e/07-seance-coche-exercice.spec.ts:10`, `e2e/11-rappels-patient.spec.ts:10` ; `playwright.config.ts:45` | 3 | 1 | 15 | 1 |
| T5 | Hygiène de l'e2e : 6 `waitForTimeout` (dont 4 000 ms dans `mobile/35…:224`), des numéros de spec en double entre `e2e/` et `e2e/mobile/` (15, 16, 40), et un staging unique partagé qui sérialise tous les runs (`concurrency: e2e-staging`). | `e2e/18-agenda-desktop.spec.ts:257-269` ; `e2e/mobile/35-categories-bilans-auto-mobile.spec.ts:224` | 2 | 2 | 8 | 6 |

### 3.5 Documentation

| ID | Dette | Emplacement | I | E | Score | h |
| --- | --- | --- | --- | --- | --- | --- |
| Doc1 | Chiffres et affirmations périmés. `ARCHITECTURE.md:69` parle de « 62 tables, 31 migrations » : il y a aujourd'hui 52 migrations SQL, et 56 tables d'après le journal de `NETTOYAGE.md`. `clevercloud/README.md:34` parle de « 35 migrations, 62 tables, 135 politiques ». `NETTOYAGE.md:15` dit que knip tourne « sans bloquer », alors qu'il est bloquant (`ci.yml:163-166`). `ci.yml:22` cite « le Node 20 du job build », qui tourne en réalité en Node 22 (`ci.yml:152`). `CLAUDE.md:10` affirme « strict » (voir A1). | voir colonne | 2 | 1 | 10 | 3 |
| Doc2 | Fichiers obsolètes encore présents : `supabase/schema.sql` (470 l., marqué « OBSOLÈTE » en en-tête), deux dossiers de vérification aux rôles voisins (`supabase/verifications/` et `supabase/verifs/`), et `src/pages/RegisterPage.tsx`, conservé sans être importé. | voir colonne | 1 | 1 | 5 | 1 |
| Doc3 | Des journaux d'incidents occupent la tête de certains fichiers de code (environ 75 l. dans `AgendaV2Page.tsx:52-128`, 63 l. dans `api/cron/rappels.ts:1-63`). Ils sont précieux, mais ils se périment avec le code. Des ADR courts dans `docs/` liés depuis le code tiendraient mieux. | voir colonne | 2 | 2 | 8 | 6 |

### 3.6 Infrastructure et exploitation

| ID | Dette | Emplacement | I | E | Score | h |
| --- | --- | --- | --- | --- | --- | --- |
| I1 | Journalisation non structurée : 150 `console.*` côté front et 75 côté serveur, sans logger commun. Le filtrage des données de santé repose sur `sentryNettoyage.ts` et sur la vigilance de chacun. | `src/lib/sentryNettoyage.ts` ; `api/_lib/*.ts` | 2 | 2 | 8 | 8 |
| I2 | L'e2e dépend d'un staging unique et persistant : runs sérialisés, rate-limit partagé, remise à zéro par `staging-reset-etat-e2e.ts`. Le moindre état résiduel peut faire échouer un run (incidents datés dans `ci.yml`). | `.github/workflows/ci.yml` (job `e2e`) | 3 | 4 | 6 | 40 |

---

## 4. Analyse d'impact

### 4.1 Risques classés

| Niveau | Éléments | Pourquoi |
| --- | --- | --- |
| **Critique** | C6-bis | Suppression possible des séances de la veille quand on clôture un contrat entre minuit et 1-2 h. |
| **Critique** | A3 | Une perte silencieuse de séances futures affichées ou planifiées a un impact direct sur la prise en charge. Aucun message d'erreur. |
| **Élevé** | A1, C6, A4, C5 | Plantages sur des `undefined` non typés ; date du jour décalée entre minuit et 1-2 h (cron, saisies tardives, factures) ; sur-collecte de données de santé ; point de sortie vers l'IA non centralisé. |
| **Moyen** | C2, C3, C4, A2, T1, T4, C7, D4, C12 | Ralentissement des évolutions, régressions desktop/mobile, e2e instable, chaîne d'approvisionnement de la CI. |
| **Faible** | C1, C8, C10, D2, Doc1-3, A8, A10, T5 | Cohérence, lisibilité, poids. |

### 4.2 Coût estimé (ordres de grandeur, à confirmer avec l'équipe)

- **Duplication desktop/mobile (C3, C4, C5)** : chaque correctif sur l'agenda, le wizard ou
  l'IA doit être porté à 2 voire 8 endroits. Avec environ 2 interventions par mois sur ces zones
  (11 à 15 commits par fichier sur les 68 visibles), on perd environ 4 h par mois en double
  saisie et en vérification de parité. La duplication a aussi déjà produit des divergences : les
  3 gestions d'erreur différentes de `/api/claude`, les 2 palettes d'avatar.
- **Composants géants (C2)** : `ParticipantProfile.tsx` (12 commits) et `EcranAujourdhui.tsx`
  (15) sont parmi les plus modifiés. Une modification dans un composant de 1 400 lignes à 20
  `useState` coûte en relecture et en risque de régression. On estime 1 à 2 h perdues par
  intervention, soit environ 10 h par mois.
- **Absence de `strict` (A1) et de types de base (A2)** : chaque renommage de colonne se
  découvre à l'exécution, dans le meilleur cas par l'e2e. Le projet documente plusieurs
  incidents de ce type (colonnes créées dans Studio, `dateOnly` dans `ParticipantProfile.tsx:105-109`).
- **e2e (T4, T5, I2)** : chaque faux rouge d'e2e coûte 30 à 60 min de diagnostic, et le
  rate-limit patient partagé transforme une relance en cascade d'échecs.

---

## 5. Plan de remédiation priorisé

Le plan respecte les règles du projet : une PR par lot, CI verte, aucun merge, aucune migration
et aucune écriture en masse sans l'accord explicite de l'utilisateur, et un signalement séparé de
tout changement visible sur desktop.

### Sprint 1 : gains rapides (≈ 30 h)

| Ordre | Élément | Action | h | Visible sur desktop ? |
| --- | --- | --- | --- | --- |
| 0 | C6-bis | Dans `ContratsTab`, remplacer `today` par `dateCivileParis()` (`src/lib/tarifsContrats.ts:50`). Côté serveur, refuser un `dateMin` antérieur au jour civil de Paris. | 1 | **oui**, entre minuit et 1-2 h uniquement : les séances de la veille ne sont plus supprimées |
| 1 | A3 (mesure) | Compter en production le maximum de `seances` et de `participants` par praticien (requête en lecture, accord requis). Ajouter dans `useAgenda` et `useParticipants` un garde `count: 'exact'` qui remonte vers Sentry quand le résultat atteint le plafond. | 4 | non |
| 2 | C1 | Corriger `/s+/g` en `/\s+/g`. | 0,5 | **oui** : le nom du fichier PDF de programme change |
| 3 | C12 | Supprimer la ligne commentée `console.log` du prompt. | 0,25 | non |
| 4 | T4 | Ajouter `test.describe.configure({ retries: 0 })` à 06, 07 et 11. | 1 | non |
| 5 | D4 | Déclarer `tsx` en `devDependencies` (version exacte) et retirer `ignoreBinaries`. | 0,5 | non |
| 6 | C7 | Supprimer l'ébauche de facturation : `SectionFactures`, `exportFacturePDF`, le bloc de `StructureDetail`, `useFactures`, le drapeau et son test. Retirer `jspdf` de `StatsPage` et de `StructureDetail`. La table `factures_suivi` reste en place jusqu'après la bascule HDS. | 4 | non (déjà masqué), mais une requête de moins sur la fiche structure |
| 7 | C4 | Extraire `wizardVersPayload()` et `construireProgrammeIA()` dans `src/lib/`, avec des tests. | 3 | non |
| 8 | A5 | Étendre `couches.test.ts` aux motifs `supabase.auth.`, `supabase.functions.` et `fetch('/api/`, puis déplacer les 4 appels vers `src/lib/acces/`. | 3 | non |
| 9 | A8, A10 | Créer `supabase/functions/_shared/http.ts` (CORS, `json`, empreinte) ; passer `analyser-seance` à `Deno.serve` et à un `deno.json`. Centraliser les identifiants de modèles dans `api/claude.ts` : le front envoie un **usage** (`rapide` ou `programme`), pas un identifiant. | 6 | non |
| 10 | Doc1, Doc2 | Mettre à jour les chiffres, ou les générer avec `scripts/cartographie.mjs` ; supprimer `schema.sql` et fusionner `verifs/` dans `verifications/`. | 4 | non |
| 11 | T3 | Ajouter `@vitest/coverage-v8` et publier un résumé de couverture en CI, sans seuil au départ. | 2 | non |

### Mois 1 et 2 : consolidation (≈ 120 h)

| Élément | Action | h |
| --- | --- | --- |
| C3 | Créer le hook `useActionsSerieSeances()`, partagé par `AgendaV2Page` et `EcranAgenda` (détail dans `RECOMMANDATIONS-REFACTORISATION.md`). | 6 |
| C5 | Créer un client unique `appelerIA()` dans `src/lib/acces/ia.ts` (statut, erreur, pseudonymisation imposée par la signature). Le test `pseudonymiserIA.appelants.test.ts` continue de vérifier les 8 appelants. | 6 |
| C6 | Créer un module `src/lib/dates.ts` (`aujourdhuiParis()`, `dateLocale()`, `formaterDate(…, 'court' \| 'long' \| 'moisAnnee')`). Migrer les 63 calculs UTC par lots, en commençant par ceux qui **écrivent** en base. Ajouter une règle ESLint `no-restricted-syntax` sur `toISOString().slice(0, 10)`. | 24 |
| A2 | Générer `src/types/database.ts` (`supabase gen types` sur staging, accord requis) et typer `createClient<Database>`. Faire passer les mappers de `row: any` à `Tables<'participants'>`, etc. | 24 |
| A3 (correctif) | Charger l'agenda par fenêtre de dates (`gte`/`lte` sur la période affichée) et lire la fiche par identifiant (`useParticipant(id)`) au lieu de la liste complète. | 16 |
| C11 | Faire passer `npm run lint` à 0 erreur (en commençant par `exhaustive-deps`) et l'ajouter en CI en mode bloquant. | 10 |
| T1 | Ajouter `@testing-library/react` et `jsdom`, puis tester `useParticipants`, `useAgenda` et `useProgrammeV2` avec un faux client Supabase (le même que dans `api/_lib/*.test.ts`). | 30 |
| T2 | Écrire les tests de `patientApi.ts`, `anamnese.ts` et `settingsPraticien.ts`. | 16 |
| C8 | Créer `src/lib/avatar.ts` et `src/lib/libellesRessenti.ts`. Choisir **une** palette d'avatar. | 2 (**visible sur desktop** : la couleur d'avatar change sur la fiche) |

### Trimestre suivant : chantiers structurants (≈ 330 h)

| Élément | Action | h |
| --- | --- | --- |
| A1 | Passer progressivement en `strict` : activer d'abord `strictNullChecks` dans un `tsconfig.strict.json` limité à `src/lib/` et `src/utils/` (déjà testés), étendre dossier par dossier, puis activer `strict` dans `tsconfig.app.json` et corriger `CLAUDE.md`. | 80 |
| C2 | Découper les 8 composants géants selon le modèle déjà adopté (`fiche-beneficiaire/`, `espace-patient/`). Voir les recommandations détaillées. | 120 |
| A4 | Adopter une couche de cache, par exemple TanStack Query, ou à défaut un contexte `DonneesPraticien` partagé. Commencer par `participants` et `seances`. | 60 |
| D1 | Converger vers `@react-pdf/renderer` (lot 5 de `NETTOYAGE.md`) : remplacer `jspdf` + `html2canvas` (rapport d'évolution) et `pdfmake` (assistant). **Visible sur desktop** : à valider document par document. | 24 |
| A9 | Compter les programmes V1 actifs en production (lecture, accord requis), puis retirer le repli (lot 4). | 16 |
| C10, D2 | Créer des jetons de design Tailwind pour le mobile (palette `C` → `theme.extend.colors`), garder une seule bibliothèque d'icônes, une seule de QR et `crypto.randomUUID`. | 30+ |

### Après la bascule HDS

- A6 et A7 : une fois le plafond Vercel levé, éclater `activite.ts` et `cron/rappels.ts` en
  routes dédiées, et retirer `compatVercel` si Vercel n'est plus une cible.
- Fusionner les 4 tables de rate-limit et les 2 tables d'abonnements push (déjà identifiées
  dans `NETTOYAGE.md`).
- Supprimer la table `factures_suivi` après C7.

---

## 6. Stratégie de mise en œuvre

1. **Mesurer avant de corriger.** Le projet a la culture de la mesure (`npm run poids`, knip,
   comptages). On l'étend avec la couverture (T3) et un compteur de `any` et de `style={{`
   affiché dans le résumé CI, sur le modèle de « Poids du front ».
2. **Extraire avant de refactoriser.** Pour C3, C4 et C5, on extrait d'abord une fonction pure
   ou un hook testé, puis on remplace les copies une par une. Le comportement doit rester
   identique : les tests e2e desktop (18) et mobile (30, 34) en font foi.
3. **Faire monter le typage par cercles** (A1, A2) : les types générés d'abord, puis
   `strictNullChecks` sur `lib/`, puis `hooks/`, puis `components/`, puis `pages/`.
4. **Lots petits et réversibles** : une PR par élément, avec un message `refactor(scope): …` et
   un renvoi au numéro de cet inventaire.

---

## 7. Prévention

| Garde-fou | Où | Effet |
| --- | --- | --- |
| `npm run lint` bloquant | `ci.yml`, job `build` | arrête les nouveaux `any`, les `exhaustive-deps`, etc. |
| `no-restricted-syntax` sur `toISOString().slice(0, 10)` et sur `fetch('/api/claude'` hors `lib/acces/ia.ts` | `eslint.config.js` | empêche la réapparition de C5 et C6 |
| Extension de `couches.test.ts` | `src/lib/acces/couches.test.ts` | auth, functions et fetch hors couche |
| `max-lines` (600) en avertissement sur `src/pages` et `src/components` | `eslint.config.js` | signale les nouveaux composants géants |
| Seuil de couverture sur le code **nouveau** (`src/lib`, `src/hooks`) | `vitest.config.ts` | à fixer après la mesure du sprint 1 |
| Test « interrupteur mort » : tout `export const X_VISIBLE = false` daté de plus de 60 jours fait échouer la CI | `src/lib/*.test.ts` | évite un nouveau C7 |
| Revue mensuelle de `npm outdated` et de la veille SheetJS | `CHECKLIST_RELEASE.md` | D3, D5 |

---

## 8. Indicateurs de suivi

| Indicateur | Aujourd'hui | Cible à 3 mois | Cible à 6 mois |
| --- | --- | --- | --- |
| Fichiers de plus de 800 lignes dans `pages/` et `components/` | 8 | 4 | 0 |
| `any` hors tests | 105 | 40 | < 10 |
| `strict` front | non | `lib/` + `utils/` | tout `src/` |
| Calculs de date du jour en UTC | 63 | 0 en écriture | 0 |
| Appels `fetch('/api/claude')` directs | 8 | 1 | 1 |
| Tests de hooks | 0 | 3 hooks critiques | 10 |
| Couverture mesurée | non | publiée | seuil sur le code nouveau |
| Bibliothèques PDF front | 4 | 3 (après C7) | 1-2 |
| `npm run lint` en CI | non | bloquant | bloquant |

## 9. Retour sur investissement (estimation)

- **Sprint 1 (≈ 30 h)** : un bug corrigé, un risque de perte de données mesuré, environ 600
  lignes mortes supprimées, une dépendance CI figée, l'e2e moins fragile. L'effort est amorti en
  1 à 2 mois par la baisse des faux rouges d'e2e et des doubles corrections.
- **Mois 1-2 (≈ 120 h)** : le gain attendu est d'environ 15 h par mois (parité desktop/mobile
  automatique, typage qui détecte les renommages, tests de hooks), soit un amortissement en 8
  mois environ. La valeur principale est la **réduction du risque** sur les données de santé
  (A3, C6), qui ne se chiffre pas en heures.
- **Trimestre suivant (≈ 330 h)** : c'est un investissement de fond. Il se justifie surtout
  avant l'arrivée d'un prestataire ou d'un second développeur (prise en main), et avant la
  bascule HDS (moins de surface à porter).

## 10. Changements visibles sur desktop (à signaler séparément)

Aucun changement n'a été appliqué. Si le plan est suivi, les éléments suivants **modifieront le
comportement visible côté desktop** et doivent être annoncés à part dans leur PR :

- **C6-bis** : entre minuit et 1-2 h, terminer ou supprimer un contrat ne supprime plus les
  séances planifiées de la veille (correction).
- **C1** : le nom du fichier PDF de programme téléchargé depuis la fiche change (correction).
- **C8** : la couleur de l'avatar d'un bénéficiaire sur la fiche change si l'on unifie les
  palettes.
- **D1** : le rendu du rapport d'évolution et des PDF de l'assistant change.
- **A3 (correctif)**, **A4** : le temps de chargement de l'agenda et de la fiche change, et
  l'agenda peut afficher des séances qui étaient jusque-là tronquées.
- **C10** : de légères variations visuelles sont possibles si les jetons de couleur remplacent
  les hex en dur (concerne surtout le mobile et l'espace patient).
