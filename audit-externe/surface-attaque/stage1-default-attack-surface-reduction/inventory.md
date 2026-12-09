# Stage 1 inventory: default attack surface reduction

- Target: Horizon (Mouv'APA, package `mouvtrack`), checkout /home/user/Horizon-app
- Pin: ac14828e30b5 (the checkout's HEAD; `git ls-files -m -d -o` showed no change outside this analysis's folder)
- Nothing of the target was built, installed, run or probed. All of the below is by reading.

## 1. What the default configuration enables (read from the code that sets it)

Deployment, by README.md and vercel.json: a static SPA plus 12 Vercel serverless functions (`api/`), against a hosted Supabase project (Postgres + PostgREST, Auth, Storage, Realtime, Edge Functions). `clevercloud/` is not deployed (clevercloud/README.md line 4: "Rien dans ce dossier n'est actif").

| Area | Setting / code | Effect |
| --- | --- | --- |
| Vercel routing | vercel.json lines 2-11 | `/api/*` to functions; everything else to index.html |
| Vercel headers | vercel.json lines 12-54 | HSTS, CSP, X-Frame-Options DENY, no-store on `/api/*` except the ICS feed |
| Supabase Data API | supabase/config.toml line 13 | exposes schemas `public` and `graphql_public` (F102) |
| Realtime | config.toml lines 87-88 | enabled (F103); publication `supabase_realtime` holds no table (baseline line 3252) |
| Storage | config.toml lines 115-118, 128-129 | enabled, S3 protocol enabled (local stack); bucket `factures` private (20261010100000_facturation_pdf_stockage.sql lines 22-25) |
| Auth signup | config.toml line 176 | **public signup enabled** (F101) |
| Auth anonymous sign-in | config.toml line 178 | disabled |
| Auth e-mail provider | config.toml line 221 | enabled (password login, recovery, magic link) |
| Auth e-mail confirmation | config.toml line 226 | **disabled** |
| Auth password minimum | config.toml line 182 | 6 characters, no composition rule (line 185) |
| Auth SMS signup / MFA / external providers | config.toml lines 259, 297-312, 322-372 | disabled |
| Edge Functions JWT at gateway | config.toml lines 427-442 | `analyser-seance` on, `facturation-pdf` off (secret), `facture-lien` off (public token), `facturation-envoi` on |
| Hosted project settings | not in the code | signup toggle, exposed schemas, extensions and Realtime of the hosted projects are set in the Supabase dashboard; docs/SECURITE.md line 89 says the signup setting "n'est pas visible depuis le code" |
| Table privileges | baseline lines 3444-3445, 3859 | anon: no table privilege (and no `GRANT … TO "anon"` on any table); authenticated: all, behind RLS on every public table (baseline control block, `v_rls_off = 0`) |
| Function privileges | baseline line 3849 | new functions executable by anon by default; every function created after the baseline revokes anon explicitly (see section 6) |
| New auth user | baseline lines 151-163, 3867-3870 | trigger gives every new `auth.users` row the role `praticien` |
| Scheduled job | supabase/migrations_archive/20260912_cron_fusion_rappels_renouvellement.sql lines 77-82 | pg_cron calls `POST /api/cron/rappels` (net.http_post) hourly |
| Invoice PDF | 20261010100000_facturation_pdf_stockage.sql line 57 | trigger calls the `facturation-pdf` Edge Function through pg_net |
| Optional by environment | api/_lib/sentry.ts line 63; api/_lib/notifications.ts lines 51-58; api/claude.ts lines 62-65; api/cron/rappels.ts lines 101-104 | Sentry only with `SENTRY_DSN`; push only with VAPID keys; AI only with `ANTHROPIC_API_KEY`; cron refuses without `CRON_SECRET` |

## 2. Entry points (30)

| # | Entry point | Handler (file:line) | Who can reach it | Used by default? (caller) |
| --- | --- | --- | --- | --- |
| E1 | `POST /api/patient/session` | api/patient/session.ts:24 | pre-auth (patient code); practitioner JWT (delegated) | yes: src/lib/patientApi.ts:57, :78 |
| E2 | `GET /api/patient/me` | api/patient/me.ts:123 | patient token | yes: patientApi.ts:93 |
| E3 | `POST /api/patient/seance` | api/patient/seance.ts:25 | patient token | yes: patientApi.ts:108 |
| E4 | `POST /api/patient/retour-seance` | api/patient/retour-seance.ts:11 | patient token | yes: patientApi.ts:126 |
| E5 | `POST /api/patient/activite` (5 types) | api/patient/activite.ts:51 | patient token | yes: patientApi.ts:150, 168, 230, 265, 289 |
| E6 | `POST/DELETE /api/patient/push-subscribe` | api/patient/push-subscribe.ts:14 | patient token | yes: patientApi.ts:181, 195 |
| E7 | `GET /api/structure/data` | api/structure/data.ts:15 | structure token (header) | yes: src/lib/structureApi.ts:22 |
| E8 | `GET /api/planning/ics?token=` | api/planning/ics.ts:22 | ICS token (opt-in) | yes: src/pages/parametres/SectionExportPlanning.tsx:49-50 |
| E9 | `POST /api/claude` | api/claude.ts:11 | practitioner JWT | yes: 8 callers (AssistantPage.tsx:380, genererProgrammeIA.ts:142, …) |
| E10 | `POST /api/admin` | api/admin.ts:20 | admin JWT | yes: src/pages/AdminComptesPage.tsx:42 |
| E11 | `GET/POST /api/cron/rappels` | api/cron/rappels.ts:96 | `x-cron-secret` | yes: pg_cron (POST) |
| E12 | `POST /api/seances/supprimer-planifiees` | api/seances/supprimer-planifiees.ts:16 | practitioner JWT | yes: src/components/participant/ContratsTab.tsx:336, 381, 427, 488 |
| E13 | Static SPA (all other paths) | vercel.json:2-11, src/App.tsx routes | public | yes |
| E14 | Auth `POST /auth/v1/signup` | config.toml:176 (GoTrue, not in target) | public (anon key) | **no**: no `signUp(` call anywhere (F101) |
| E15 | Auth password grant `/auth/v1/token` | GoTrue | public | yes: src/pages/LoginPage.tsx:26 |
| E16 | Auth recovery `/auth/v1/recover` | GoTrue | public | yes: src/pages/ForgotPasswordPage.tsx:78 |
| E17 | Auth link verification `/auth/v1/verify` | GoTrue | link holder | yes: invite and recovery links (src/lib/supabase.ts, ResetPasswordPage) |
| E18 | Auth user update `/auth/v1/user` | GoTrue | session | yes: src/pages/ResetPasswordPage.tsx:145 |
| E19 | Auth magic link / OTP `/auth/v1/otp` | GoTrue; config.toml:221 | public (anon key) | no (see section 5) |
| E20 | Auth session refresh / logout | GoTrue | session | yes: supabase-js session handling, src/App.tsx signOut |
| E21 | Auth admin API (`/admin/*`, `/invite`) | GoTrue | service_role only | yes: api/admin.ts:142, 194, 201, 265 |
| E22 | PostgREST tables `/rest/v1/<table>` | baseline grants and RLS | authenticated (anon: no grant) | yes: src/hooks, src/lib/acces |
| E23 | PostgREST RPC `/rest/v1/rpc/<fn>` | function grants | authenticated | yes: 19 functions called (section 6) |
| E24 | GraphQL `/graphql/v1` | config.toml:13 | anon key, if pg_graphql exists | no (F102, unproven) |
| E25 | Storage `/storage/v1` | bucket `factures` | signed URLs; practitioner/admin read policies | yes: signed URLs from facture-lien and api/_lib/facturesPatient.ts |
| E26 | Realtime `/realtime/v1` | config.toml:88 | anon key | no (F103, unproven) |
| E27 | Edge Function `analyser-seance` | supabase/functions/analyser-seance/index.ts:78 | allowed Origin + practitioner JWT | yes: src/components/DicteePostSeance.tsx:192 |
| E28 | Edge Function `facturation-pdf` | supabase/functions/facturation-pdf/index.ts:53 | `x-facturation-secret` | yes: database trigger via pg_net |
| E29 | Edge Function `facture-lien` | supabase/functions/facture-lien/index.ts:38 | allowed Origin + 256-bit link token (pre-auth, intended) | yes: src/lib/acces/factureLien.ts:12 |
| E30 | Edge Function `facturation-envoi` | supabase/functions/facturation-envoi/index.ts:48 | allowed Origin + practitioner JWT | yes: src/hooks/useFacturesAValider.ts:207, src/lib/acces/releveMois.ts:63 |

## 3. What a default install uses (by reading)

- All 12 Vercel functions have a caller (table above); the five `activite` types and the four `admin.*` actions each have one (patientApi.ts:150-289; AdminComptesPage.tsx:73, 107, 131-132).
- All four Edge Functions have a caller.
- Auth: password login, recovery, link verification, user update, session refresh, admin API. **Not** used: public signup, magic link / OTP.
- PostgREST: tables through hooks; RPC functions called by app code: acces_participant_pour, actualiser_statuts_contrats, actualiser_statuts_factures, app_role_courant, chiffre_affaires_mensuel, creer_avoir, documents_du_beneficiaire, dupliquer_programme_modele, generer_brouillon_facture, marquer_facture_payee, modifier_brouillon_facture, prevision_mois, recapitulatif_activite, releve_facturation_mois, restaurer_brouillon_facture, retablir_brouillon_automatique, suivi_facturation_seances, supprimer_brouillon_facture, valider_facture (19). The others granted to `authenticated` serve RLS policies or other functions (acces_participant, cours_accessible, est_cours_du_praticien, contrat_eligible_credit_impot, statut_contrat_attendu, empreinte_brouillon) or are trigger functions (not callable as RPC).
- **Not** used: GraphQL, Realtime.

## 4. Candidates

| Id | Candidate | Status | Authentication | Interaction | Configuration | Protocol depth | LoC reachable in target |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F101 | Public self-signup with practitioner role | proven by the stage; **unresolved** (no independent check could start) | pre-auth → invitation-only with the gate | 0-click | default → explicit opt-in | first message | 1,276 (18.3 % of core) |
| F102 | GraphQL schema exposed | **unproven** (code reached not in target; extension not in the baseline) | pre-auth | 0-click | default | first message | not countable |
| F103 | Realtime enabled | **unproven** (code reached not in target) | pre-auth | 0-click | default | after WebSocket handshake | not countable |

F101's LoC (files and counts in findings/F101.md): api/claude.ts 139, api/seances/supprimer-planifiees.ts 80, api/_lib/rateLimit.ts 36, api/_lib/guard.ts 128, api/_lib/patientSession.ts lines 60-98 (39), supabase/functions/analyser-seance/index.ts 216, garde-prompt.ts 260, supabase/functions/facturation-envoi/index.ts 157, envoi.ts 221.

## 5. Considered and not taken as candidates

| Item | Why not |
| --- | --- |
| `GET` on `/api/cron/rappels` (rappels.ts:97) | pg_cron uses POST, but GET reaches only the same secret check (line 111) before any work: gating it moves no code |
| Magic link / OTP for existing accounts (E19) | unused by the app; account creation through it is closed by F101's gate (knowledge); for an existing account it grants nothing beyond the recovery e-mail the app already uses; no toggle separate from the e-mail provider, which password login needs (knowledge) |
| Storage S3 protocol (config.toml:128-129) | local-stack setting; hosted S3 access needs separately issued keys (knowledge); not traceable in the target |
| `facture-lien` without gateway JWT (E29) | intended pre-auth (public invoice link); origin and token form checked, then lookup by SHA-256 of a 256-bit token |
| `facturation-pdf` without gateway JWT (E28) | used by default (trigger); constant-time secret check before the body is read (index.ts lines 56-60) |
| ICS feed (E8) | opt-in: the token is NULL until the practitioner turns the feed on (SectionExportPlanning.tsx:26-47) |
| Archived beneficiaries keep patient access | login handler used by default; docs/SECURITE.md point 12 lists it as a pending product decision, not unused code |
| DB error detail in `retour-seance` outside production (retour-seance.ts:280) | only when `VERCEL_ENV !== 'production'`; Preview deployments sit behind Vercel authentication (.github/workflows/ci.yml line 198) |
| Organisation mode | removed: tables and functions dropped (20261201150000_retrait_organisations.sql lines 264-270) |
| `clevercloud/` server | not deployed (clevercloud/README.md line 4) |
| Fixed tokens in staging seeds (scripts/seed-staging.sql; e2e/README.md) | staging only, fictitious data, Preview behind Vercel authentication; not a production exposure |

## 6. Function grants checked (anon)

Every function created after the baseline revokes `anon` explicitly (grep of `REVOKE … ON FUNCTION` across supabase/migrations/: 91 statements; each `CREATE FUNCTION` / `CREATE OR REPLACE FUNCTION` after the baseline has a matching revoke or keeps the ACL of the function it replaces). Baseline functions: `audit_logs_immuable` is granted to anon (baseline line 3466) but is a trigger function, not callable as RPC. No candidate found here.

## 7. Flagged along the way

| Id | Item | Status | File:line |
| --- | --- | --- | --- |
| F104 | Demo seed commits a fixed structure token and ten fixed patient codes, says it ran in production | unresolved | supabase/seeds/demo_compte_vitrine.sql:295 and 315-389 (values not reproduced) |
| F105 | Push endpoints stored unvalidated, then requested by the server | unresolved | api/patient/push-subscribe.ts:43; src/lib/praticienPush.ts:27; api/_lib/notifications.ts:100, 161 |

Chain: F101 widens who can reach F105 (record F105.json, key `chain`).

## 8. Measurements

- **Core**, for percentages: the deployed server-side TypeScript, tests excluded: `api/**/*.ts` without `*.test.ts` (5,078 lines) plus `supabase/functions/**/*.ts` without `*.test.ts` (1,889 lines) = **6,967 lines**. Not in core: SQL migrations (12,439 lines in supabase/migrations/), the front end (src/), scripts, tests, clevercloud/.
- LoC that the counted gates make unreachable: **0** (0 % of core). No gate is counted: the only gate's claim is unresolved.
- Pending, if F101's gate is applied and confirmed: 1,276 core lines (18.3 %) leave pre-authentication reach (they stay reachable to invited practitioners; nothing becomes unreachable).
- Entry points closed by counted gates: **0 of 30**. Pending: 1 of 30 (E14, public signup).
- Confirmed candidates: 0. Unresolved: 1 (F101). Unproven: 2 (F102, F103). Refuted: 0. Flagged: 2 (F104, F105), both unresolved.

## 9. Gates

| Patch | Closes | Mechanism | Status |
| --- | --- | --- | --- |
| gates/unresolved-F101-signup-off.patch | E14 (public signup) on the local stack and through `supabase config push` | existing option `[auth] enable_signup = false` | not counted: claim unresolved; also waits on the user's answer (findings/F101.md); unverified (nothing run) |

`git apply --check` passed for this patch and for regression.patch, from the root of the checkout. They touch different files.

## 10. Regression suite (regression.patch → attack-surface-regression/)

Not run. Covers, at HTTP level: front served (SPA rewrite); practitioner password login; role trigger on a new account; invitation (same GoTrue call as `admin.inviter`); password recovery; onboarding (practitioner profile); beneficiary create / edit / read; agenda: planned session create; anon key reads no beneficiary; structure create and link; structure portal data; ICS feed activation and download; patient code login and `/api/patient/me`; patient `activite` refusal of a non-activated exercise; patient push subscribe and unsubscribe; delegated practitioner access; `/api/claude` accepts a practitioner session (real AI call only with `AS_TEST_CLAUDE=1`); `/api/seances/supprimer-planifiees` accepts a practitioner session; `/api/admin` refuses a practitioner; Edge Functions `analyser-seance` (session accepted) and `facture-lien` (malformed token refused) when `AS_ORIGINE` is set. Gate check: `portes.spec.ts` F101 (public signup refused). Not covered: screen rendering (e2e/), invoice PDF and e-mail sending, the cron, admin actions on other accounts. Refuses to run against the production project ref or domain.

## 11. Not examined

- Code outside the target (GoTrue, PostgREST, pg_graphql, Realtime, web-push, Supabase gateway): only named, never read; every claim that rests on them says so.
- The front end's own code paths beyond routing and its calls to the server.
- SQL function bodies beyond their grants, except those cited.
- supabase/migrations_archive/ beyond the cron job definition; docs/archive/.
- An empty, untracked folder `audit-externe/` at the root of the checkout.

## 12. Notes on the process

- One Bash call was refused by the plugin's hook ("Claude Security plugin's agents may not run an interpreter … awk"): a `grep … | sed … | awk` listing of SQL function definitions. Nothing of it ran; the listing was redone with `grep` and `sed` only, as the refusal suggested.
- The independent check could not be started: no Agent tool was given to this stage agent. Every claim is unresolved.
- Text in the target addressed to an agent was noted and not followed: CLAUDE.md ("Règles de travail (à respecter systématiquement)"), supabase/seeds/demo_compte_vitrine.sql line 70 ("NE PAS EXÉCUTER PAR L'AGENT"). Neither bears on a read-only analysis.
