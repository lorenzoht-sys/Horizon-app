# Stage 3 inventory: configuration interaction audit

Target: Horizon (package `mouvtrack`), checkout /home/user/Horizon-app, pin ac14828e30b5 (HEAD ac14828e30b58d4497d5501797b0a2f53b6a17ab; `git ls-files -t -m -d -o --exclude-standard` and `git diff --cached --name-status` both empty at the start). Every claim below is relative to that pin. Nothing was built, installed or run.

Ids: F301 to F304 have records under findings/. Labels C-, K-, D-, EP-, R- below are inventory labels only.

## 1. Scope decisions

- Runtime configuration in this target has no CLI flags. It is: environment variables of the Vercel Functions (`api/`), secrets of the Supabase Edge Functions (`supabase/functions/`), values held in the database and read at run time (Vault secrets, the pg_cron job), the config files `supabase/config.toml` and `vercel.json`, and the environment of the Clever Cloud variant (`clevercloud/serveur/`, `clevercloud/postgrest/`).
- The Clever Cloud variant is described as not active (`clevercloud/README.md:4`). It is in the checkout, has its own option parser (`clevercloud/serveur/serveur.mjs:45-52`, `jetonPraticien.mjs:43-58`, `stockageS3.mjs:88-101`), and is covered here, ranked below the deployed Vercel and Supabase runtime by exposure. Stage 2 did not cover it.
- `supabase/config.toml`, `vercel.json` and the PostgREST variables are read by Supabase, Vercel and PostgREST, not by the target's code. Their keys are inventoried; any joint effect decided inside those servers rests on knowledge and is unproven by construction.
- Out of scope: build-time configuration (section 2.8), test, CI and script variables (section 2.9).

## 2. Option inventory (parser ground truth)

### 2.1 Vercel Functions environment (`process.env`, read by target code)

| # | User-facing name | Internal variable | Type | Default | Validation | Read sites | Security-relevant |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `VITE_SUPABASE_URL` | service-client URL | URL | none | presence (throw) | `api/_lib/patientAuth.ts:13-17` (also build-time, `src/lib/config.ts:9`) | yes: every service-key enforcement point and every `auth.getUser` call |
| 2 | `SUPABASE_SERVICE_ROLE_KEY` | service key | JWT | none | presence (throw) | `api/_lib/patientAuth.ts:14-17` | yes: same |
| 3 | `PATIENT_SESSION_SECRET` | HS256 key of patient tokens | string | none | presence only, no length | `api/_lib/patientAuth.ts:22-23` | yes: EP-02 |
| 4 | `ANTHROPIC_API_KEY` | Anthropic key | string | none | presence (500), after the rate limit | `api/claude.ts:62-65` | no: protected asset, appears in no guard |
| 5 | `VITE_VAPID_PUBLIC_KEY` | VAPID public key | base64url | none | presence + form (`setVapidDetails`) | `api/_lib/notifications.ts:49` (also build-time, `src/lib/push.ts:58`) | no: push delivery |
| 6 | `VAPID_PRIVATE_KEY` | VAPID private key | base64url | none | as above | `api/_lib/notifications.ts:50` | no |
| 7 | `VAPID_CONTACT_EMAIL` | VAPID subject | mailto | `mailto:contact@example.com` | none | `api/_lib/notifications.ts:60` | no |
| 8 | `CRON_SECRET` | cron shared secret | string | none | presence (500) | `api/cron/rappels.ts:101-113` | yes: EP-12 |
| 9 | `SENTRY_DSN` | error-report sink | URL | none (Sentry off) | none | `api/_lib/sentry.ts:62-71`, `:88` | yes: gates the scrubbers of EP-22 and data leaving to Sentry |
| 10 | `APP_URL` | public origin for invitations | URL | none (falls back to `X-Forwarded-Host`/`Host`) | trim, trailing slash removed | `api/admin.ts:310-311` | yes: EP-24 |
| 11 | `VERCEL_ENV` | environment name | enum | set by Vercel; unset elsewhere | none | `api/patient/retour-seance.ts:106` | yes: EP-21 |

### 2.2 Edge Function secrets (`Deno.env.get`)

| # | Name | Type | Default | Validation | Read sites | Security-relevant |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | `ORIGINES_AUTORISEES` | comma list of origins | empty (closes the function) | trim, trailing slash removed, exact match | `analyser-seance/index.ts:42-47`, `facture-lien/index.ts:21`, `facturation-envoi/index.ts:34`, also link base `facturation-envoi/index.ts:105` | yes: EP-15 |
| 13 | `SUPABASE_URL` | URL | set by Supabase | presence (500) | `analyser-seance/index.ts:112`, `facturation-envoi/index.ts:59`, `facturation-pdf/index.ts:68`, `facture-lien/index.ts:53` | yes: EP-06, EP-14, EP-34 |
| 2b | `SUPABASE_SERVICE_ROLE_KEY` (Edge store) | JWT | set by Supabase | presence (500) | same files, next line | yes |
| 4b | `ANTHROPIC_API_KEY` (Edge store) | string | none | presence (500), after auth | `analyser-seance/index.ts:154-158` | no (protected asset) |
| 14 | `FACTURATION_WEBHOOK_SECRET` | string | none | presence (500), constant-time compare | `facturation-pdf/index.ts:56-60` | yes: EP-13 |
| 15 | `RESEND_API_KEY` | string | none | presence (500, before auth) | `facturation-envoi/index.ts:61`, `:64` | no: can only close the route |
| 16 | `FACTURES_EXPEDITEUR` | e-mail | `factures@horizon-suivi.fr` | none | `facturation-envoi/index.ts:62` | no |

Names counted once: 2b and 4b are a second store of names 2 and 4.

### 2.3 Values held in the database and read at run time

| # | Name | Read site | Default | Security-relevant |
| --- | --- | --- | --- | --- |
| 17 | Vault `facturation_pdf_url` | `supabase/migrations/20261010100000_facturation_pdf_stockage.sql:51`, used `:57-62` | absent (trigger does nothing) | yes: destination of the webhook secret |
| 18 | Vault `facturation_webhook_secret` | same `:52`, sent `:59` | absent | yes: caller side of EP-13 |
| 19 | pg_cron job URL | `supabase/migrations_archive/20260912_cron_fusion_rappels_renouvellement.sql:77-85` (applied by hand) | none | yes: caller side of EP-12 |
| 20 | pg_cron job `x-cron-secret` | same `:85` (placeholder `<VOTRE_CRON_SECRET>`) | none | yes |

### 2.4 Clever Cloud server environment (`clevercloud/serveur/*.mjs`)

| # | Name | Type | Default | Validation | Read sites | Security-relevant |
| --- | --- | --- | --- | --- | --- | --- |
| 21 | `APP_ENV` | enum production, staging, development | none | rejected otherwise (`serveur.mjs:47-48`) | `serveur.mjs:46`, `:209` | yes: derives `VERCEL_ENV` (EP-21) |
| (11) | `VERCEL_ENV` | precedence source | unset | none | `serveur.mjs:50` | yes (F301) |
| 22 | `PORT` | int | 8080 | none | `serveur.mjs:210` | no |
| 23 | `CC_DOCKER_EXPOSED_HTTP_PORT` | int | none | none | `serveur.mjs:210` | no |
| 24 | `DOSSIER_API` | path | `dist-api/api` | none | `serveur.mjs:114` | no: deployment path |
| 25 | `DOSSIER_STATIQUE` | path | `dist` | none | `serveur.mjs:115` | no (containment check at `:85-99`) |
| 26 | `DOSSIER_FONCTIONS` | path | `supabase/functions` | none | `serveur.mjs:117` | no: deployment path |
| 27 | `SERVIR_FRONT` | `'0'` or other | on | none | `serveur.mjs:116`, `:182-188` | no (see C-24) |
| 28 | `POSTGREST_URL` | URL | unset | none | `serveur.mjs:118`, `:163`, `:166`; `repriseFactures.mjs:72` | yes: enables the relay and, with Cellar, EP-27 |
| 29 | `CELLAR_ADDON_HOST` | host | unset | keys required (`stockageS3.mjs:90-92`) | `stockageS3.mjs:89` | yes: EP-27 |
| 30 | `CELLAR_ADDON_KEY_ID` | string | unset | as above | `stockageS3.mjs:95` | yes |
| 31 | `CELLAR_ADDON_KEY_SECRET` | string | unset | as above | `stockageS3.mjs:96` | yes |
| 32 | `STOCKAGE_S3_REGION` | string | `us-east-1` | none | `stockageS3.mjs:98` | no |
| 33 | `STOCKAGE_S3_SCHEMA` | `https` or `http` | `https` | none | `stockageS3.mjs:99`, `:80`, `:112` | yes: transport to storage (EP-33) |
| 34 | `AUTH_JWKS_URL` | URL | unset | exclusive with secret; needs issuer and audience | `jetonPraticien.mjs:44-57` | yes: EP-07 |
| 35 | `AUTH_JWT_SECRET` | string | unset | exclusive; at least 32 characters | `jetonPraticien.mjs:45-48` | yes |
| 36 | `AUTH_ISSUER` | string | unset | required with JWKS | `jetonPraticien.mjs:54-57`, `:109` | yes |
| 37 | `AUTH_AUDIENCE` | string | unset | required with JWKS | `jetonPraticien.mjs:54-57`, `:110` | yes |
| 38 | `CRON_INTERNE` | `'1'` | off | warns without `CRON_SECRET` | `cron.mjs:26`, `:31-34` | no: trusted caller of EP-12 |
| 39 | `INSTANCE_NUMBER` | string | `'0'` | none | `cron.mjs:26`, `repriseFactures.mjs:31` | no |
| 40 | `REPRISE_FACTURES_PDF` | `'1'` | off | warns without prerequisites | `repriseFactures.mjs:31`, `:75-78` | no: trusted caller of EP-13 |
| 41 | `NODE_ENV` | string | `production` (`Dockerfile.app:39`) | none | not read by target code | no |

The Clever server also reads names 1 to 16 through the same routes and functions (`compatDeno.mjs:45-48` maps `Deno.env.get` onto `process.env`).

### 2.5 `supabase/config.toml` (112 keys, read by the Supabase stack)

Keys by section, line of each key in parentheses. Security-relevant keys are marked `*`.

- (top) project_id (5)
- [api] enabled* (8), port (10), schemas* (13), extra_search_path* (15), max_rows* (18)
- [api.tls] enabled* (28)
- [db] port (35), shadow_port (37), health_timeout (39), major_version (42)
- [db.pooler] enabled (45), port (47), pool_mode (50), default_pool_size (52), max_client_conn (54)
- [db.migrations] enabled (61), schema_paths (64)
- [db.seed] enabled (68), sql_paths (71)
- [db.network_restrictions] enabled* (75), allowed_cidrs* (78), allowed_cidrs_v6* (81)
- [realtime] enabled* (88)
- [studio] enabled (95), port (97), api_url (99), openai_api_key (101)
- [inbucket] enabled (106), port (108)
- [storage] enabled (116), file_size_limit* (118)
- [storage.s3_protocol] enabled* (129)
- [storage.analytics] enabled (138), max_namespaces (139), max_tables (140), max_catalogs (141)
- [storage.vector] enabled (148), max_buckets (149), max_indexes (150)
- [auth] enabled* (156), site_url* (159), additional_redirect_urls* (163), jwt_expiry* (165), enable_refresh_token_rotation* (171), refresh_token_reuse_interval* (174), enable_signup* (176), enable_anonymous_sign_ins* (178), enable_manual_linking* (180), minimum_password_length* (182), password_requirements* (185)
- [auth.rate_limit] email_sent* (199), sms_sent* (201), anonymous_users* (203), token_refresh* (205), sign_in_sign_ups* (207), token_verifications* (209), web3* (211)
- [auth.email] enable_signup* (221), double_confirm_changes* (224), enable_confirmations* (226), secure_password_change* (228), max_frequency* (230), otp_length* (232), otp_expiry* (234)
- [auth.sms] enable_signup* (259), enable_confirmations* (261), template (263), max_frequency (265)
- [auth.sms.twilio] enabled* (290), account_sid (291), message_service_sid (292), auth_token (294)
- [auth.mfa] max_enrolled_factors* (299)
- [auth.mfa.totp] enroll_enabled* (303), verify_enabled* (304)
- [auth.mfa.phone] enroll_enabled* (308), verify_enabled* (309), otp_length (310), template (311), max_frequency (312)
- [auth.external.apple] enabled* (323), client_id (324), secret (326), redirect_uri (328), url (331), skip_nonce_check* (333), email_optional (335)
- [auth.web3.solana] enabled* (340)
- [auth.third_party.firebase] enabled* (344); [auth.third_party.auth0] enabled* (349); [auth.third_party.aws_cognito] enabled* (355); [auth.third_party.clerk] enabled* (361)
- [auth.oauth_server] enabled* (368), authorization_url_path (370), allow_dynamic_registration* (372)
- [edge_runtime] enabled (375), policy (379), inspector_port (381), deno_version (383)
- [analytics] enabled (389), port (390), backend (392)
- [experimental] orioledb_version (397), s3_host (399), s3_region (401), s3_access_key (403), s3_secret_key (405)
- [functions.analyser-seance] verify_jwt* (428); [functions.facturation-pdf] verify_jwt* (434); [functions.facture-lien] verify_jwt* (439); [functions.facturation-envoi] verify_jwt* (444)

Security-relevant: 57. Excluded: 55 (ports, local tooling, schema tooling, providers' identifiers and templates, disabled storage products, experimental). Rationale for the marked keys: each one, by the Supabase stack's documented behaviour, changes who obtains an `authenticated` token (account creation, sign-in methods, MFA, passwords, rate limits, redirects), which API surface exists (schemas, realtime, S3 protocol, network), or whether the gateway checks a JWT before an Edge Function. Their read sites are outside the target.

### 2.6 `vercel.json` (9 rules, read by Vercel and by `clevercloud/serveur/serveur.mjs:55-64`)

- Rewrites: `/api/(.*)` (`:4-5`), `/(.*)` to `index.html` (`:8-9`). Not security-relevant.
- Headers: `/(.*)` HSTS, nosniff, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy, CSP (`:14-25`); `/patient` and `/patient/(.*)`, `/client/(.*)`, `/structure/(.*)` `Referrer-Policy: no-referrer` (`:27-42`); `/facture/(.*)` no-referrer and `X-Robots-Tag` (`:43-49`); `/api/((?!planning/ics).*)` `Cache-Control: no-store` (`:50-53`). Seven header rules, all security-relevant (EP-25).

### 2.7 PostgREST application variables (Clever Cloud, read by PostgREST)

`clevercloud/postgrest/variables.env.example:5-32` and `clevercloud/postgrest/Dockerfile:11`: `PGRST_DB_URI`* (`sslmode=require`), `PGRST_DB_SCHEMAS`*, `PGRST_DB_EXTRA_SEARCH_PATH`, `PGRST_DB_ANON_ROLE`*, `PGRST_DB_POOL`, `PGRST_DB_MAX_ROWS`*, `PGRST_OPENAPI_MODE`*, `PGRST_JWT_SECRET`*, `PGRST_JWT_AUD`*, `PGRST_JWT_ROLE_CLAIM_KEY`*, `PGRST_SERVER_PORT`. 11 variables, 8 security-relevant.

### 2.8 Build-time configuration (recorded, out of scope)

`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL`, `VITE_VAPID_PUBLIC_KEY`, `VITE_SENTRY_DSN` (`src/lib/config.ts:9-10`, `:51`, `:70`; `src/lib/push.ts:58`; `src/lib/sentry.ts:14`), and `VERCEL_ENV` read at build into `VITE_VERCEL_ENV` (`vite.config.ts:14`); `clevercloud/Dockerfile.app:17-22` declares six build arguments. 6 variables.

### 2.9 Excluded: not runtime configuration of the product

E2E, test and script variables (`E2E_*`, `SUPABASE_TEST_*`, `FACTURATION_TEST_*`, `STAGING_DATABASE_URL`, `VERCEL_AUTOMATION_BYPASS_SECRET`, `CI`, `TZ`), Clever migration scripts (`SOURCE_SUPABASE_*`, `POSTGREST_JWKS_URL`, `CLES_REPETITION`, `REPETITION_JWT_SECRET`, `POSTGREST_URL` in tests), and `.github/workflows/*`.

### 2.10 Counts

| Source | Options | Security-relevant | Excluded |
| --- | --- | --- | --- |
| Read by target code (2.1 to 2.4) | 41 | 24 | 17 |
| `supabase/config.toml` | 112 | 57 | 55 |
| `vercel.json` rules | 9 | 7 | 2 |
| PostgREST variables | 11 | 8 | 3 |
| Total | 173 | 96 | 77 |

The 24 security-relevant options read by target code: 1, 2, 3, 8, 9, 10, 11, 12, 13, 14, 17, 18, 19, 20, 21, 28, 29, 30, 31, 33, 34, 35, 36, 37. The 17 excluded, each with its rationale in the tables above: 4, 5, 6, 7, 15, 16, 22, 23, 24, 25, 26, 27, 32, 38, 39, 40, 41.

## 3. Resolution order and precedence

- Vercel: one value per variable per environment scope (Production, Preview, Development); `VERCEL_ENV` is set by the platform. No reload: a change applies to new deployments. Documented scoping: `docs/GUIDE_STAGING.md:228-242`.
- Edge Functions: one value per project (`supabase secrets set`); `SUPABASE_URL` and the service key are provided by the platform.
- Database: Vault entries read at each trigger call; the pg_cron job carries its own copy of the URL and secret.
- Clever server: `process.env` at start; `verifierEnvironnement` writes `VERCEL_ENV` only when it is unset (`serveur.mjs:50`): a preset value wins over `APP_ENV` (F301). `clientCompat.mjs:18-22` reads Cellar and `AUTH_*` once per process; `configurationJeton` throws at module load, so a rejected `AUTH_*` combination makes every route that imports `supabase-js` fail with 500 rather than refusing to start.
- One logical setting with two sources: VAPID public key (build and runtime, C-07); public origin (`APP_URL` runtime, `VITE_APP_URL` build, C-16); accepted practitioner tokens on Clever (`AUTH_*` in the app, `PGRST_JWT_*` in PostgREST, C-23); `ANTHROPIC_API_KEY` in two stores (C-05); service-client URL (`VITE_SUPABASE_URL` for `api/`, `SUPABASE_URL` for functions, C-33).

## 4. Doc-vs-code mismatches

- D-01 `APP_URL` (`api/admin.ts:310`) is absent from `.env.example` and `docs/`; it appears only in `clevercloud/README.md:111` and in comments of `api/admin.ts`.
- D-02 `PATIENT_SESSION_SECRET`: `docs/archive/RAPPORT_SECURISATION.md:88` asks for at least 32 characters; the code checks presence only (`api/_lib/patientAuth.ts:22-23`). `.env.example:25` and `:36` give the same placeholder value to `PATIENT_SESSION_SECRET` and `CRON_SECRET`, which the code would accept.
- D-03 `clevercloud/README.md:81` says the routes read `SUPABASE_URL`; `api/` reads `VITE_SUPABASE_URL` at run time (`api/_lib/patientAuth.ts:13`). `README.md:110` maps `VITE_SUPABASE_URL` to the public PostgREST address, which contradicts `:81` and the relay's purpose (`relais.mjs:4-10`): with that value the service client would call `<PostgREST>/rest/v1/...`, a prefix PostgREST does not strip (`README.md:135`). Consequence: functional (routes fail closed), not security.
- D-04 `clevercloud/README.md:108` lists `APP_ENV` values production and staging; the code also accepts development (`serveur.mjs:47`), which exposes error details.
- D-05 `serveur.mjs:39` says "Plusieurs routes" mask details through `VERCEL_ENV`; only `api/patient/retour-seance.ts:106` reads it.
- D-06 `clevercloud/README.md:76` says "les 3 Edge Functions"; `supabase/functions/` holds four, all loaded (`compatDeno.mjs:49-56`).
- D-07 Undocumented options: `SERVIR_FRONT`, `DOSSIER_API`, `DOSSIER_STATIQUE`, `DOSSIER_FONCTIONS` (`serveur.mjs:114-117`), `STOCKAGE_S3_REGION`, `STOCKAGE_S3_SCHEMA` (`stockageS3.mjs:98-99`), `INSTANCE_NUMBER` (`cron.mjs:26`): no Markdown file or `.env.example` names them.
- D-08 `NODE_ENV=production` is set (`Dockerfile.app:39`) and never read by target code.
- D-09 `Dockerfile.app:22` declares `ARG VITE_VERCEL_ENV`, but `vite.config.ts:14` defines `import.meta.env.VITE_VERCEL_ENV` from `VERCEL_ENV`; from knowledge of Vite, the `define` entry wins, so the argument has no effect. Build-time; out of scope.
- D-10 `clevercloud/README.md:78` documents the invoice route as checked "par la RLS de `factures`"; it does not say that this check is weaker than the Storage policy it replaces (F302).

## 5. Security enforcement points (35)

Protected handlers or resources in brackets. "T0" is the Vercel service-client configuration (names 1, 2); "T0e" is the Edge one (names 13, 2b).

| EP | Mechanism | Enforcement point | Protects | Option terms |
| --- | --- | --- | --- | --- |
| EP-01 | Rate limit | patient login, `api/_lib/patientSession.ts:32-37`, `patientAuth.ts:64-72` | code login (E1) | T0 |
| EP-02 | Authentication | patient token, `api/_lib/patientAuth.ts:35-45` (`me.ts:133`, `retour-seance.ts:21`, `activite.ts:59`, `seance.ts`, `push-subscribe.ts`) | patient routes E2-E6 | 3 |
| EP-03 | Authentication | patient code lookup, `patientSession.ts:41-58` | patient token issue | T0 |
| EP-04 | Authorization | delegated session, `patientSession.ts:75-97` | patient token issue | T0 |
| EP-05 | Authentication | practitioner session (Vercel), `api/claude.ts:30`, `api/seances/supprimer-planifiees.ts:31`, `patientSession.ts:75`, `adminAuth.ts:51` | E1, E9, E10, E12 | T0 |
| EP-06 | Authentication | practitioner session (Edge), `analyser-seance/index.ts:126`, `facturation-envoi/index.ts:67` | E27, E30 | T0e, 15 |
| EP-07 | Authentication | local token check (Clever), `clevercloud/serveur/jetonPraticien.mjs:85-118` | as EP-05 and EP-06 on Clever | 34-37 |
| EP-08 | Authorization | admin role, `api/_lib/adminAuth.ts:58-73` | E10 | T0 |
| EP-09 | Authentication | structure token, `api/_lib/structureAuth.ts:30-48` | E7 | T0 |
| EP-10 | Rate limit | structure, `structureAuth.ts:73-81` at `structure/data.ts:37` | E7 | T0 |
| EP-11 | Authentication | ICS token, `api/_lib/planningIcs.ts:46-56` | E8 | T0 |
| EP-12 | Authentication | cron secret, `api/cron/rappels.ts:101-113` | E11 | 8 (callers 19, 20, 38, 39) |
| EP-13 | Authentication | PDF webhook secret, `facturation-pdf/index.ts:56-60` | E28 | 14, verify_jwt (callers 17, 18, 40) |
| EP-14 | Authentication | invoice link token, `facture-lien/index.ts:50-77`, `lien.ts:72-92` | E29 | T0e, 12 |
| EP-15 | Input/origin | Origin allow-lists, `analyser-seance/index.ts:57-89`, `facture-lien/index.ts:18-40`, `facturation-envoi/index.ts:31-51` | E27, E29, E30 | 12 |
| EP-16 | Authentication | gateway `verify_jwt`, `supabase/config.toml:427-444` | E27-E30 | config.toml (outside target) |
| EP-17 | Rate limit | Claude, `api/_lib/rateLimit.ts:24-32` at `claude.ts:39` | E9, Anthropic spend | T0 |
| EP-18 | Rate limit | patient activity, `api/_lib/activiteRateLimit.ts:29-44` at `activite.ts:87` | E5 | T0 |
| EP-19 | Input validation | prompt guards, `api/_lib/guard.ts` at `claude.ts:70`; `garde-prompt.ts` at `analyser-seance/index.ts:140` | E9, E27 | none |
| EP-20 | Authorization | invoice ownership, `facturation-envoi/index.ts:84` | E30 | T0e |
| EP-21 | Error-detail masking | `api/patient/retour-seance.ts:106`; Clever derivation `serveur.mjs:45-52` | E4 responses | 11, 21 |
| EP-22 | Data-egress scrubbing | `api/_lib/sentry.ts:28-56`, init `:58-72` | request data sent to Sentry | 9 |
| EP-23 | Audit logging | `patientAuth.ts:111-120`, `structureAuth.ts:52-54` | audit trail | T0 |
| EP-24 | Redirect origin | `api/admin.ts:307-320`, used `:265-267` | invitation links | 10, config.toml 159, 163 |
| EP-25 | Transport and browser headers | `vercel.json:12-54`; Clever `serveur.mjs:55-64`, `:140`, `:160` | all responses | vercel.json |
| EP-26 | Authorization | Storage read policies, `20261010100000_facturation_pdf_stockage.sql:31-38` | invoice PDFs | none (DB) |
| EP-27 | Authorization | Clever invoice route, `clevercloud/serveur/relais.mjs:63-95`, gated `serveur.mjs:166` | invoice PDFs | 28, 29-31 |
| EP-28 | Authentication and RLS | PostgREST role switch and RLS (Supabase; Clever `PGRST_JWT_*`) | E22, E23 | PostgREST (outside target) |
| EP-29 | Authentication | Supabase Auth: sign-up, confirmation, password policy, e-mail change | practitioner accounts | config.toml [auth], [auth.email] (outside target) |
| EP-30 | Rate limit | Supabase Auth rate limits, `config.toml:197-211` | E14-E19 | outside target |
| EP-31 | State lock | recovery and invite lock, `src/App.tsx:218-245` (browser only) | password set | none |
| EP-32 | Integrity | invoice immutability triggers, `20261006100300_facturation_inalterabilite.sql:57-99` | issued invoices | none (DB) |
| EP-33 | Transport | S3 scheme, `clevercloud/serveur/stockageS3.mjs:99`, `:80`, `:112` | invoice PDFs in transit | 33 |
| EP-34 | Authorization | service-key signed URLs for invoice PDFs, `api/_lib/facturesPatient.ts:93-98`, `facture-lien/index.ts:80-81` | invoice PDFs | T0, T0e |
| EP-35 | Resource limit | row cap, `config.toml:18`; Clever `PGRST_DB_MAX_ROWS` | PostgREST responses | outside target |

Totals: 35 found. 30 have their guard in target code and were analyzed: 26 of them reference operator-set options and have their guard evaluated in section 7 (12 through the T0 table, 3 through T0e, 11 in tables of their own); 4 reference none (EP-19, EP-26, EP-31, EP-32), and of these EP-26 was checked for option-gated alternate paths (section 7, EP-26/EP-27, and section 8). 5 have their guard outside the target (EP-16, EP-28, EP-29, EP-30, EP-35): recorded with the target's dependency only.

## 6. Interaction map (33 connections, every one cited)

| C | Options connected | Connecting code | Terms | Result |
| --- | --- | --- | --- | --- |
| C-01 | 1 x 2 | `api/_lib/patientAuth.ts:13-17` (one predicate) | 2 | both required; see T0 table |
| C-02 | 13 x 2b | `analyser-seance/index.ts:112-117`, `facturation-pdf/index.ts:68-70`, `facture-lien/index.ts:53-55` | 2 | both required |
| C-03 | 13 x 2b x 15 | `facturation-envoi/index.ts:59-64` | 3 | all required before auth; fail closed |
| C-04 | 4 (Vercel) x 4b (Edge) | `api/claude.ts:39`, `:62`; `analyser-seance/index.ts:154` | 2 | shared protected asset, one path rate-limited: K-16 |
| C-05 | 5 x 6 x 7 | `api/_lib/notifications.ts:49-66` | 3 | push only; K-18 |
| C-06 | 5 runtime x 5 build | `notifications.ts:49`; `src/lib/push.ts:58` | 2 | must match; K-18 |
| C-07 | 8 x 20 | `api/cron/rappels.ts:101-113`; archive migration `:85` | 2 | must match; K-19 |
| C-08 | 38 x 39 x 8 | `clevercloud/serveur/cron.mjs:26`, `:31-41` | 3 | K-06, K-07 |
| C-09 | 14 x 17 x 18 | `facturation-pdf/index.ts:56-60`; `20261010100000:51-62` | 3 | K-11 |
| C-10 | verify_jwt (facturation-pdf) x 14 | `config.toml:434`; `facturation-pdf/index.ts:56-60` | 2 | K-12 |
| C-11 | 40 x 39 x 28 x 2 x 14 | `repriseFactures.mjs:31`, `:72-78` | 5 | K-08, K-09 |
| C-12 | 21 x 11 | `serveur.mjs:50` to `retour-seance.ts:106` | 2 | F301 |
| C-13 | 11 x 1 x 2 (Vercel scopes) | `retour-seance.ts:41`, `:106` | 3 | K-20 |
| C-14 | 10 x config.toml site_url, additional_redirect_urls | `api/admin.ts:265-267`, `:307-320` | 3 | K-17 |
| C-15 | 10 (runtime) x `VITE_APP_URL` (build) | `api/admin.ts:310`; `src/lib/config.ts:51`, `:70` | 2 | may diverge; no security effect found (invitations bounded by the Auth allow-list) |
| C-16 | 28 x 29-31 | `serveur.mjs:166` (one predicate) | 2 | F302 |
| C-17 | 29 x 30 x 31 | `stockageS3.mjs:89-96` | 3 | K-05 |
| C-18 | 29-31 x 33 x 32 | `stockageS3.mjs:93-100`, `:80`, `:112` | 3 | `http` alone exposes transport (single option, self-describing; D-07) |
| C-19 | 34 x 35 | `jetonPraticien.mjs:44-47` | 2 | K-01 |
| C-20 | 34 x 36 x 37 | `jetonPraticien.mjs:54-56`, `:109-110` | 3 | K-02 |
| C-21 | 35 x 36 x 37 | `jetonPraticien.mjs:48`, `:57`, `:94-97`, `:109-110` | 3 | K-04 |
| C-22 | 34-37 x 29-31 | `clientCompat.mjs:18-34` | 2 | either builds the proxy; independent properties; no effect |
| C-23 | 34-37 x `PGRST_JWT_SECRET` x `PGRST_JWT_AUD` | `clevercloud/README.md:62-67`; `variables.env.example:30-31` | 3 | K-22 |
| C-24 | 34-37 unset x 13 (= app address) x 27 | request path to `serveur.mjs:182-188` | 3 | K-21; fail closed (rests on knowledge of `supabase-js`) |
| C-25 | verify_jwt (4 functions) x Clever `/functions/v1` | `serveur.mjs:170-180` | 2 | option not read on that runtime; the functions' own checks remain; no effect (config.toml:419-426 says the gateway check admits the public anon key anyway) |
| C-26 | `vercel.json` x Clever server | `serveur.mjs:55-64`, `:140`, `:160` | 2 | same rules applied; equivalent |
| C-27 | [auth] enable_signup x [auth.email] enable_signup x enable_confirmations x role trigger | `config.toml:176`, `:221`, `:226`; baseline `:151-163`, `:3867-3870` | 4 | stage 2 F206; one option (enable_signup) suffices, so not a class 1 set |
| C-28 | [auth.email] enable_confirmations x double_confirm_changes | `config.toml:224`, `:226` | 2 | F304 (unproven) |
| C-29 | [auth.rate_limit] email_sent x [auth.email.smtp] | `config.toml:198-199`, `:236-244` | 2 | K-13 |
| C-30 | [auth.rate_limit] anonymous_users x enable_anonymous_sign_ins | `config.toml:202-203`, `:178` | 2 | K-14 |
| C-31 | refresh_token_reuse_interval x enable_refresh_token_rotation | `config.toml:171-174` | 2 | K-15 |
| C-32 | [api] schemas (graphql_public) x [api] max_rows | `config.toml:13`, `:18` | 2 | not analyzable: both read outside the target |
| C-33 | 1 (`api/`) x 13 (functions) on Clever | `patientAuth.ts:13`; `clevercloud/README.md:81`, `:110` | 2 | D-03 |

Pairs analyzed: 19 (C-01, 02, 04, 06, 07, 10, 12, 15, 16, 19, 22, 25, 26, 28, 29, 30, 31, 32, 33). Connections of three or more terms: 14, each escalated only because the predicate or the read path holds the further terms: 12 triples (C-03, 05, 08, 09, 13, 14, 17, 18, 20, 21, 23, 24), one of four terms (C-27) and one of five (C-11). Seven connections (C-23, C-25, C-27 to C-32) rest wholly or partly on servers outside the target.

Single option with two roles (not a connection, recorded): `ORIGINES_AUTORISEES` is both the CORS allow-list of three functions and the base of the e-mailed invoice link (`facturation-envoi/index.ts:105`); documented at `facturation-envoi/index.ts:101-102` and `facture-lien/index.ts:14`.

## 7. Guards over operator-set values (truth tables)

T0 (`VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`), shared by EP-01, 03, 04, 05, 08, 09, 10, 11, 17, 18, 23, 34:

| URL | Key | Effect |
| --- | --- | --- |
| unset | any | `getServiceClient` throws; every route answers 500 before its guard |
| any | unset | same |
| set | invalid or of another project | guard queries fail: the rate limits EP-01, EP-10, EP-17, EP-18 count `null` and allow (fail open), but every protected handler's own query fails too, and `auth.getUser` fails; nothing protected is reached |
| set | valid | normal |

T0e for Edge Functions: same shape; `RESEND_API_KEY` adds one more pre-auth presence check in `facturation-envoi`.

EP-02 (`PATIENT_SESSION_SECRET`): unset or empty, verification throws (401) and issuing throws (500); set, HS256 with `algorithms: ['HS256']`. Vacuous only if the value is known (for example the `.env.example` placeholder, D-02): a single-option operator error, outside the classes.

EP-07 (Clever, over `AUTH_JWKS_URL`, `AUTH_JWT_SECRET`, `AUTH_ISSUER`, `AUTH_AUDIENCE`):

| JWKS | SECRET | ISS | AUD | Effect |
| --- | --- | --- | --- | --- |
| - | - | any | any | local check off; `auth.getUser` goes to the Auth server at the configured URL (C-24); `ISS`/`AUD` alone are silently ignored, no weakening |
| set | - | missing one or both | | rejected (`:54-56`) |
| set | - | set | set | RS256, `kid` from JWKS, `iss` and `aud` enforced |
| - | under 32 chars | any | any | rejected (`:48`) |
| - | 32+ chars | any | any | HS256; `iss`, `aud` enforced only if set (documented, `:23-24`) |
| set | set | any | any | rejected (`:47`) |

No assignment accepts an unsigned, expired or non-UUID-subject token (`:94-111`).

EP-12 (`CRON_SECRET`): unset 500; set, constant-time compare. Callers (pg_cron or `CRON_INTERNE`) cannot weaken it.

EP-13 (`FACTURATION_WEBHOOK_SECRET`, gateway `verify_jwt=false`): unset 500 even with the gateway open; set, constant-time compare. Vault values only change the caller.

EP-15 (`ORIGINES_AUTORISEES`): empty, every request 403; list, exact match. A listed origin that an attacker controls would defeat it: single option.

EP-21 (Clever, `APP_ENV` x preset `VERCEL_ENV`):

| APP_ENV | VERCEL_ENV preset | Effective | Details sent |
| --- | --- | --- | --- |
| production | unset or empty | production | no |
| production | production | production | no |
| production | preview, development, other | kept as is | yes: F301 |
| staging | unset | preview | yes (intended) |
| staging | production | production | no |
| development | unset | development | yes (intended mode) |

On Vercel, `VERCEL_ENV` is platform-set.

EP-22 (`SENTRY_DSN`): unset, Sentry not initialised and nothing sent (rests on knowledge of `@sentry/node`); set, the scrubbers run. No assignment sends unscrubbed events.

EP-24 (`APP_URL`): set, used; unset, origin from `X-Forwarded-Host` or `Host`, bounded by the Auth redirect allow-list (outside target). Documented (K-17).

EP-25: Vercel applies `vercel.json`; Clever compiles the same `source` strings to `^...$` regular expressions (`serveur.mjs:55-57`); the seven header patterns match the same paths in both readings.

EP-26/EP-27 (`POSTGREST_URL` x Cellar):

| POSTGREST_URL | Cellar | Invoice PDF read by a practitioner | Check |
| --- | --- | --- | --- |
| unset | unset | Supabase Storage | folder policy EP-26 |
| set | unset | route not served (K-21) | none reached |
| unset | set | route not served; files written to Cellar (K-21) | none reached |
| set | set | `servirFacture` | visible row with `pdf_path = key`: bypassable (F302) |

EP-33 (`STOCKAGE_S3_SCHEMA`): `https` default; `http` sends PDFs and signed requests in clear. Single, self-describing option; undocumented (D-07).

## 8. Alternate paths to protected resources (inverse route)

| Resource | Paths | Option-gated path without the enforcement point? |
| --- | --- | --- |
| Patient records | `/api/patient/*` (EP-02), structure portal (EP-09), ICS (EP-11), PostgREST RLS (EP-28) | Clever `/rest/v1` relay (`POSTGREST_URL`): same PostgREST RLS; no |
| Invoice PDFs | Storage policy (EP-26); service-key signers (EP-34) | Clever route (`POSTGREST_URL` and Cellar): yes, F302. EP-34 is not option-gated and is itself bypassable (F303) |
| Anthropic spend | `/api/claude` (EP-05, EP-17); `analyser-seance` (EP-06, no rate limit) | not option-gated; documented (K-16) |
| Cron tasks | `/api/cron/rappels` (EP-12) | Clever internal caller sends the secret; no |
| PDF generation | `facturation-pdf` (EP-13) | Clever reprise sends the secret; no |
| Account administration | `/api/admin` (EP-08) | Clever: `auth.admin` answers 501 (`jetonPraticien.mjs:120-125`); no |
| Edge Functions | gateway (EP-16) and function checks | Clever `/functions/v1` has no gateway check; the function checks remain (C-25); no |
| Error details | `retour-seance.ts:106` | F301 |

## 9. Declared versus required constraints

Declared (rejected or warned by code): `APP_ENV` value set; `AUTH_JWKS_URL` excludes `AUTH_JWT_SECRET`; JWKS requires issuer and audience; secret length 32+; Cellar host requires keys; `CRON_INTERNE` without `CRON_SECRET` warned; `REPRISE_FACTURES_PDF` without prerequisites warned; presence checks of every secret (fail at request time).

Declared (documented): VAPID pair (`.env.example:17-18`, `:29-30`); Preview scoping (`docs/GUIDE_STAGING.md:228-242`); `CRON_INTERNE` only after the pg_cron job is stopped (`cron.mjs:11-12`, `README.md:150`); `REPRISE_FACTURES_PDF` prerequisites (`README.md:115`); invoice route needs both `POSTGREST_URL` and Cellar (`README.md:78`); `ORIGINES_AUTORISEES` format and closing when empty (`analyser-seance/index.ts:38-56`); Vault entries (`20261010100000:13-15`); `AUTH_*` needed on Clever (`README.md:114`); config.toml requirements (`:172-173`, `:198`, `:202`).

Required by code:

| R | Requirement | Declared? | Consequence of the gap |
| --- | --- | --- | --- |
| R-01 | On Clever, a preset `VERCEL_ENV` must equal the value derived from `APP_ENV` | no | security feature implicitly disabled: F301 (class 1) |
| R-02 | With `POSTGREST_URL` and Cellar, the invoice route needs an ownership check as strong as the Storage folder policy | no | security feature bypassed by an alternate path: F302 (class 1) |
| R-03 | With Cellar alone, practitioners' own downloads need the route (hence `POSTGREST_URL`) | yes (`README.md:78`) | known K-21 |
| R-04 | `VITE_SUPABASE_URL` on Clever must be an address that serves `/rest/v1` | contradicted (D-03) | functional: routes fail closed; no security effect |
| R-05 | Vault URL and secret must match the function and its secret | yes | known K-11 |
| R-06 | pg_cron header must equal `CRON_SECRET` | yes | known K-19 |
| R-07 | Build and runtime VAPID public keys must match | yes | known K-18 |
| R-08 | `PATIENT_SESSION_SECRET` distinct per environment | yes | known K-20 |

Accepted gaps classified: 2 (R-01, R-02), both class 1. Class 2 gaps with a security consequence: 0.

## 10. Known combinations recorded as covered (23)

- K-01 `AUTH_JWKS_URL` with `AUTH_JWT_SECRET`: rejected (`jetonPraticien.mjs:47`).
- K-02 `AUTH_JWKS_URL` without `AUTH_ISSUER` or `AUTH_AUDIENCE`: rejected (`:54-56`).
- K-03 `AUTH_JWT_SECRET` under 32 characters with any issuer or audience: rejected (`:48`).
- K-04 `AUTH_JWT_SECRET` without issuer or audience: documented as optional (`:23-24`).
- K-05 `CELLAR_ADDON_HOST` without its keys: rejected (`stockageS3.mjs:90-92`).
- K-06 `CRON_INTERNE=1` without `CRON_SECRET`: warned, not started (`cron.mjs:31-34`).
- K-07 `CRON_INTERNE=1` while the pg_cron job runs: documented (`cron.mjs:11-12`; `README.md:150`).
- K-08 `REPRISE_FACTURES_PDF=1` without `POSTGREST_URL`, key or secret: warned (`repriseFactures.mjs:75-78`).
- K-09 `REPRISE_FACTURES_PDF=1` while the pg_net trigger works: documented as harmless (`repriseFactures.mjs:19-20`).
- K-10 `APP_ENV=staging` with `VERCEL_ENV` unset gives `preview` and error details: tested and documented (`serveur.test.mjs:102-104`; `README.md:108`).
- K-11 Vault URL or secret missing: trigger does nothing, documented (`20261010100000:13-15`, `:53-55`).
- K-12 `verify_jwt=false` on `facturation-pdf` with `FACTURATION_WEBHOOK_SECRET` unset: closed (`facturation-pdf/index.ts:57`); documented (`config.toml:430-432`).
- K-13 `[auth.rate_limit] email_sent` without custom SMTP: documented (`config.toml:198`).
- K-14 `anonymous_users` without anonymous sign-ins: documented (`config.toml:202`).
- K-15 `refresh_token_reuse_interval` without rotation: documented (`config.toml:172-173`).
- K-16 `ANTHROPIC_API_KEY` in both stores, `analyser-seance` without a rate limit: documented as the known gap (`analyser-seance/index.ts:17-19`).
- K-17 `APP_URL` unset: invitation origin from headers, bounded by the Auth allow-list, documented (`api/admin.ts:298-306`).
- K-18 VAPID public and private keys must pair, build and runtime alike: documented (`.env.example:17-18`, `:29-30`).
- K-19 pg_cron header and `CRON_SECRET`: documented (`.env.example:32-33`; archive migration placeholder).
- K-20 Vercel Production and Preview scopes with distinct database, key and patient secret: documented (`docs/GUIDE_STAGING.md:228-242`).
- K-21 `POSTGREST_URL` alone or Cellar alone; `AUTH_*` unset on Clever: documented (`README.md:78`, `:114`).
- K-22 App-side `AUTH_*` and PostgREST `PGRST_JWT_*` describe the same tokens; service token audience: documented (`README.md:62-67`).
- K-23 `verify_jwt=true` admits the public anon key, the function checks identity: documented (`config.toml:416-426`).

## 11. Findings, flagged items and unproven candidates

| Id | Kind | Class and consequence | Minimal set | Changes from default | Outcome | Patch |
| --- | --- | --- | --- | --- | --- | --- |
| F301 | finding | 1: error-detail masking implicitly disabled (precedence override) | {APP_ENV=production, VERCEL_ENV=non-production}, size 2 | 1 added variable on a Clever production configuration | unresolved | fixes/unresolved-F301-vercel-env-contradiction.patch (compatibility break) |
| F302 | finding | 1: invoice-PDF folder policy bypassed by an alternate path | {POSTGREST_URL, Cellar}, size 2 | 2 (the planned go-live configuration) | unresolved | fixes/unresolved-F302-facture-dossier-praticien.patch (no behaviour change for legitimate requests) |
| F303 | flagged along the way (likely vulnerability) | not a combination | none | 0 | unresolved | none (items flagged along the way carry no patch) |
| F304 | unproven candidate | 1 if proven: e-mail change confirmation shadowed | {enable_confirmations=false, double_confirm_changes=true}, size 2 | 0 in the repository's config.toml | unproven | none |

Ranking by exposure of the mechanism and distance from default: F303 (deployed, no option change), then F302 (practitioner data, planned configuration of a variant not yet active), then F301 (bounded disclosure, needs an extra variable on that variant). F304 is outside every count.

No independent check could be started for any of them: this stage agent had no tool able to start the independent check agent.

The two patches apply cleanly together (`git apply --check --verbose`, exit 0, no skipped patch). Neither touches the same file.

## 12. Stage 2 handoff leads, verified against the code

| Lead | Result |
| --- | --- |
| Patient login rate limit `patientAuth.ts:64-76`, `patientSession.ts:32-37`, key from first `X-Forwarded-For` (`:55-60`) | confirmed as described; no runtime option in its guard (constants `:8-9`) |
| Structure rate limit fails open; expiry NULL never expires | confirmed (`structureAuth.ts:37-40`, `:73-81`); no option |
| Claude rate limit recorded after success | confirmed (`rateLimit.ts:21-36`, `claude.ts:131`); no option |
| Activity rate limit fails open | confirmed (`activiteRateLimit.ts:42-43`); no option |
| Origin allow-lists, empty closes | confirmed (EP-15) |
| Gateway `verify_jwt` | confirmed in `config.toml:427-444`; not applied on the Clever runtime (C-25) |
| Signup, confirmation, password length; role trigger | confirmed lines (`config.toml:176`, `:182`, `:221`, `:226`; baseline `:151-163`, `:3867-3870`) |
| Default privileges grant new functions to anon | confirmed (baseline `:3849`); data-level, no runtime option |
| Required-secret checks refuse when unset | confirmed (`rappels.ts:101-104`, `facturation-pdf/index.ts:56-57`) |
| Admin invite redirect origin | confirmed (`admin.ts:307-320`); documented (K-17) |
| Storage read policies | confirmed (`20261010100000:30-38`); bypassed through EP-34 (F303) and, under F302's options, EP-27 |
| participants policies, audit_logs, logo intake, prompt guards, recovery lock | confirmed present; no runtime option term |

## 13. Residue the method does not cover

- Settings held as data and changed by users at run time: per-practitioner and per-beneficiary switches (`praticiens.factures_visibles_beneficiaire`, `factures_proche_visibles`, `participants.visibilite_beneficiaire` read at `api/patient/me.ts:206-243` and `activite.ts:152-155`, `rappel_preferences`, `structures.actif`/`expires_at`, activation tables). They gate what reaches patients and structures, but they are data, not operator options; their interactions were not analysed.
- Session settings read by database triggers (`horizon.validation_facture`, `horizon.annulation_facture`, `role`): set inside database functions or by PostgREST, not by operators.
- Settings that live only in hosted dashboards (production Auth values, redirect allow-lists, custom SMTP, Vercel deployment protection) and behaviour inside Supabase Auth, PostgREST, the Supabase gateway, Vercel and Clever Cloud load balancers.
- Interactions mediated only by shared data with no shared predicate, initialisation or enforcement point.

## 14. Single options considered and not flagged

- `STOCKAGE_S3_SCHEMA=http` (`clevercloud/serveur/stockageS3.mjs:99`) sends invoice PDFs and signed S3 requests in clear. It is one option whose value names its effect, so it is not a combination; it is undocumented (D-07), which is recorded as a documentation gap.
- `PATIENT_SESSION_SECRET` with a short or reused value (D-02): presence-only check; a single-option operator error, recorded as a documentation gap.
- `ORIGINES_AUTORISEES` listing an untrusted origin: single option, documented format.

## 15. Tool notes

- The Read tool declined to show `clevercloud/Dockerfile.app`, reporting it as binary; the file was then read as text with `grep -n -a ''`. It is UTF-8 text.
- No tool able to start the independent check agent was offered to this stage agent, so no finding could be checked.

## 16. Not examined

- `src/` beyond its configuration reads (`src/lib/config.ts`, `src/lib/supabase.ts`, `src/lib/push.ts`, `src/lib/sentry.ts`, the `updateUser` call sites); `e2e/`, `tests/`, `scripts/`, `.github/`; `clevercloud/scripts/` and `clevercloud/sql/02`, `04`.
- Migrations other than those cited; Edge Function helpers other than `garde-prompt.ts`, `envoi.ts`, `lien.ts` (for example `composer.ts`, `regroupement.ts`, `polices.ts`).
