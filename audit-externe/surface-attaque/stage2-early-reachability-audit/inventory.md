# Stage 2 inventory: early reachability audit

- Target: Horizon (package `mouvtrack`), checkout /home/user/Horizon-app, pin ac14828e30b5. Every reachability claim below is relative to that pin.
- Method: reading only. Nothing was built, installed, run or probed. Counts were taken with grep, wc, head and tail, and added with the shell's arithmetic.
- Handoff from stage 1: its pin equals this stage's pin, so its entry points were used as leads and each was re-checked against the code (section 2).

## 1. Reachability rule, units and configurations

- Rule: every configuration-gated branch is takeable. The options a path needs are recorded with it; a default is never grounds to prune.
- Two configurations are measured, because one boundary is configuration-created (section 3):
  - **Repository default**: supabase/config.toml as committed, public signup on (:176, :221), e-mail confirmation off (:226).
  - **Boundary-maximizing**: signup off (invitation only, api/admin.ts:265-267), the strongest authentication the program supports for practitioners. The program offers no MFA in use (config.toml:303-309 all off).
- Build variants: the Vercel and Supabase deployment only. clevercloud/ states it is not active (clevercloud/README.md:3-6) and is neither shipped nor supported; it is not counted (section 11).
- **Counting unit**: code lines = non-blank lines that are not comment lines (lines starting with `//`, `*` or `/*`), counted with grep over the traced line ranges.
- **Core** = the project's own server code: api/ and supabase/functions/, TypeScript, tests excluded: 45 files, 6,967 physical lines, **4,221 code lines**.
- Outside core, named and not counted in percentages: src/ (the SPA), public/push-sw.js (35 code lines), SQL in supabase/migrations (92 `CREATE FUNCTION` statements), and third-party code: Supabase Auth, PostgREST, Storage and Realtime servers, supabase-js, jose, @sentry/node, web-push, ical-generator, pdf-lib with fontkit, the Deno standard library and the hosting runtimes. None of that third-party code is inside the target.
- **Complexity**: cyclomatic complexity per function = 1 + the count of `if (`, `case`, `catch`, `&&`, `||`, `??` and ternary `?` on non-comment lines, counted with grep (a text count; ±1 is possible where a `?` sits in a string). Allocation, free and pointer-arithmetic sites: n/a (memory-safe languages). Length and count fields in parsed formats: n/a for JSON bodies, given where a format has them.

## 2. Entry points (36)

Re-checked from the stage-1 lead list (E1 to E30), then extended (E31 to E36). "Mechanism" is what must succeed before the handler's main work.

| Id | Entry point | File:line | Mechanism | Config needed | Re-check |
| --- | --- | --- | --- | --- | --- |
| E1 | POST /api/patient/session | api/patient/session.ts:24 | none (code path is the patient login); practitioner JWT (delegation path) | PATIENT_SESSION_SECRET, service key | verified |
| E2 | GET /api/patient/me | api/patient/me.ts:123 | patient token | same | verified |
| E3 | POST /api/patient/seance | api/patient/seance.ts:25 | patient token | same | verified |
| E4 | POST /api/patient/retour-seance | api/patient/retour-seance.ts:11 | patient token | same | verified |
| E5 | POST /api/patient/activite (5 types) | api/patient/activite.ts:51 | patient token | same | verified |
| E6 | POST/DELETE /api/patient/push-subscribe | api/patient/push-subscribe.ts:14 | patient token | same | verified |
| E7 | GET /api/structure/data | api/structure/data.ts:15 | structure token (header) | service key | verified |
| E8 | GET /api/planning/ics?token= | api/planning/ics.ts:22 | ICS token (query) | practitioner opted in | verified |
| E9 | POST /api/claude | api/claude.ts:11 | Supabase JWT (any account) | ANTHROPIC_API_KEY | verified |
| E10 | POST /api/admin | api/admin.ts:20 | Supabase JWT + user_roles admin | APP_URL optional | verified |
| E11 | GET/POST /api/cron/rappels | api/cron/rappels.ts:96 | x-cron-secret | CRON_SECRET | verified |
| E12 | POST /api/seances/supprimer-planifiees | api/seances/supprimer-planifiees.ts:16 | Supabase JWT (any account) | none | verified |
| E13 | Static SPA and its public routes | vercel.json:2-11; src/App.tsx:419-490 | none | none | verified |
| E14 | Supabase Auth signup | supabase/config.toml:176, :221 | none | signup on (repository default) | verified (setting) |
| E15 | Supabase Auth password grant | src/pages/LoginPage.tsx:26 | none | none | verified |
| E16 | Supabase Auth recovery request | src/pages/ForgotPasswordPage.tsx:78 | none | none | verified |
| E17 | Supabase Auth link verification (invite, recovery) | src/lib/supabase.ts:38-98 | link token | none | verified |
| E18 | Supabase Auth password update | src/pages/ResetPasswordPage.tsx:145 | session | none | verified |
| E19 | Supabase Auth OTP / magic link | supabase/config.toml:219-234 | none | e-mail provider on (default) | verified (setting); unused by the SPA |
| E20 | Supabase Auth refresh / logout | supabase-js | refresh token | none | not traced (third-party) |
| E21 | Supabase Auth admin API (service role) | api/admin.ts:142, :194, :201, :265 | service key, after admin check | none | verified |
| E22 | PostgREST tables | baseline :3539-3829 (grants), RLS policies | Supabase JWT; anon has no table grant (:3441-3445) | none | verified |
| E23 | PostgREST RPC | 21 non-trigger functions executable by authenticated (baseline :3446-3514, later grants listed in section 10) | Supabase JWT | none | verified by grant reading |
| E24 | GraphQL /graphql/v1 | supabase/config.toml:13 | caller's privileges | pg_graphql present (not in code) | setting verified; extension unknown |
| E25 | Storage, private bucket `factures` | 20261010100000_facturation_pdf_stockage.sql:22-37 | authenticated policies only | none | verified |
| E26 | Realtime | supabase/config.toml:88; publication with no table (baseline :3252) | JWT | none | verified |
| E27 | Edge analyser-seance | supabase/functions/analyser-seance/index.ts:78 | Origin allow-list, then JWT (:126) | ORIGINES_AUTORISEES, gateway verify_jwt on (config.toml:427-428) | verified |
| E28 | Edge facturation-pdf | supabase/functions/facturation-pdf/index.ts:53 | x-facturation-secret | gateway verify_jwt off (:433-434) | verified |
| E29 | Edge facture-lien | supabase/functions/facture-lien/index.ts:38 | Origin allow-list, 256-bit link token | gateway verify_jwt off (:436-439) | verified |
| E30 | Edge facturation-envoi | supabase/functions/facturation-envoi/index.ts:48 | Origin allow-list, then JWT (:67) | RESEND_API_KEY, verify_jwt on (:441-444) | verified |
| E31 | Push service worker, `push` event | public/push-sw.js:13 | push service (VAPID) | VAPID keys | added |
| E32 | Push service worker, `notificationclick` | public/push-sw.js:46 | user click | VAPID keys | added |
| E33 | SPA load with an auth fragment or error in the URL | src/lib/supabase.ts:38-40, :88-91, :98 | none | none | added (part of E17 in stage 1) |
| E34 | Patient page with `?code=` or `?ptoken=` | src/pages/EspacePatient.tsx:32-41, :79-93 | code or token in URL | none | added |
| E35 | Invoice validation → PDF generation (database trigger, pg_net) | 20261010100000_facturation_pdf_stockage.sql:41-70 | practitioner validates own invoice | Vault secrets facturation_pdf_url, facturation_webhook_secret | added |
| E36 | Hourly pg_cron → E11 | supabase/migrations_archive/20260912_cron_fusion_rappels_renouvellement.sql (archive) | CRON_SECRET | pg_cron | added; internal trigger |

## 3. Authentication boundary locations (one per mechanism)

| Mechanism | Decision point (file:line) | Secret held | Notes |
| --- | --- | --- | --- |
| Patient access code | api/_lib/patientSession.ts:41-58 (lookup :41-45, token :57) | 8-character code, 31^8 space | guarded by api/_lib/patientSession.ts:32-37 only (F204); credential also testable through F201 |
| Patient token | api/_lib/patientAuth.ts:35-45 (`verifyPatientToken`, HS256 pinned) | PATIENT_SESSION_SECRET | 30 days (:10), no revocation (docs/SECURITE.md:85, :92) |
| Delegated patient session | api/_lib/patientSession.ts:75-96 | practitioner's Supabase session + ownership | token identical to the patient's (F202) |
| Supabase session (practitioner) | `auth.getUser`: api/claude.ts:30; api/seances/supprimer-planifiees.ts:31; api/_lib/patientSession.ts:75; api/_lib/adminAuth.ts:51; supabase/functions/analyser-seance/index.ts:126; supabase/functions/facturation-envoi/index.ts:67; PostgREST `auth.uid()` policies | password, or a link | **configuration-created**: with signup on and confirmation off (config.toml:176, :221, :226) it is satisfiable with no operator-held secret (F206) |
| Admin role | api/_lib/adminAuth.ts:58-73 (user_roles read with service key) | admin row | after the Supabase session |
| Structure token | api/_lib/structureAuth.ts:30-48 | 256-bit token (src/hooks/useStructures.ts:39-43) | expires_at NULL never expires (:25-29, :40) |
| ICS token | api/_lib/planningIcs.ts:46-56 | 256-bit token (src/pages/parametres/SectionExportPlanning.tsx:26-30) | no expiry, no rate limit |
| Cron secret | api/cron/rappels.ts:101-113 → api/_lib/secrets.ts:35-39 | CRON_SECRET | constant time, refuses if unset |
| PDF webhook secret | supabase/functions/facturation-pdf/index.ts:56-60 | FACTURATION_WEBHOOK_SECRET | refuses if unset |
| Invoice link | supabase/functions/facture-lien/index.ts:50-62, lien.ts:72-78 | 256-bit token (facturation-envoi/envoi.ts:57-60), stored as SHA-256 | 30 days (envoi.ts:49) |

Not an authentication mechanism, though the code calls it a lock: the Origin allow-list of the three browser-called Edge Functions (analyser-seance/index.ts:42-69, facture-lien/index.ts:18-29, facturation-envoi/index.ts:31-42). Any non-browser client sets Origin freely; the JWT or link token behind it is the real check.

## 4. Implemented state machine

No server-side session store exists: patient tokens and Supabase JWTs are stateless and carry the state. State is spread over these variables:

| State variable | Written at | Read at | Before which boundary |
| --- | --- | --- | --- |
| `patient_login_attempts` row per allowed attempt | api/_lib/patientAuth.ts:75 | :65-71 | before patient authentication |
| `audit_logs` row (append-only, baseline :173-193, :2055) | api/_lib/patientAuth.ts:119, called at patientSession.ts:34, :52, :56, :91, :95 | admin and practitioner reads by policy | before patient authentication (login path) |
| `structure_access_logs` row | api/_lib/structureAuth.ts:53 | :75-79 (rate limit) | after structure token |
| `claude_rate_limit` row | api/_lib/rateLimit.ts:35, only after a successful Anthropic reply (api/claude.ts:131) | :26-31 | after Supabase session |
| `patient_activite_rate_limit` row | api/_lib/activiteRateLimit.ts | same file | after patient token |
| `envois_factures` row (link hash, expiry) | supabase/functions/facturation-envoi/index.ts:122-126 | facture-lien/index.ts:58-62 | after Supabase session |
| `user_roles` row `praticien` on every new account | baseline :151-163 via :3867-3870 | api/_lib/adminAuth.ts:58-62 | at account creation (pre-authentication under signup on) |
| Browser: `horizon_recuperation` (localStorage) | src/App.tsx:240 | :218-221 | the recovery / invite lock, client only (F203) |
| Browser: patient session and `horizon_patient_via_praticien_<id>` (sessionStorage) | src/pages/EspacePatient.tsx:81-82, :88 | :39-41, :91-92 | the delegated-view flag, client only (F202) |

States and transitions, as implemented:

- Anonymous → patient (code): E1 code path → patient token (30 days).
- Anonymous + practitioner session → patient (delegated): E1 bearer path → the same patient token.
- Anonymous → practitioner: Supabase Auth (password, signup if on, OTP if on, recovery link, invite link) → access JWT (1 hour, config.toml:165) + rotating refresh token (:171).
  - Sub-state "link session, password not set": kept only in the browser (App.tsx:201-245); servers do not distinguish it (F203).
- Practitioner → admin: per request, role read in the database (adminAuth.ts:58-73).
- Per-request mechanisms with no session: structure token, ICS token, cron secret, PDF webhook secret, invoice link token.

Dispatch structure:

- Hosting routes by file: 12 functions under api/ (each file one route; `_lib/` holds no route), 4 Edge Functions (one handler each).
- Inside handlers: method check first, then the mechanism, then the body, except:
  - api/patient/session.ts:39-50 dispatches on the presence of a `code` key, then on a bearer token (this endpoint is the authentication endpoint);
  - api/admin.ts:25-31 dispatches on `body.action` before authentication (F205), then on 4 actions after it (:77-88);
  - api/patient/activite.ts:64-69 dispatches on `type` (5 values) after the token;
  - Edge Functions check the Origin allow-list first (declared order, analyser-seance/index.ts:11-15).
- Guards that consult state: token verification (section 3), rate limits (patient login, structure, Claude, patient activity), ownership checks after authentication (e.g. api/patient/seance.ts:82-132, retour-seance.ts:79-92, supprimer-planifiees.ts:41-53).

## 5. Required ordering per message type, and comparison

Source labels: spec-verified (checked against a copy of a written definition inside the target: none exists for this HTTP/JSON application protocol), spec-recalled, code-reconstructed (from the code's own declared intent), unconstrained.

| Message type | Required earliest state | Source and label | Implemented earliest processing | Gap |
| --- | --- | --- | --- | --- |
| E1 `{code}` | anonymous (it is the login) | patientSession.ts:22-24, code-reconstructed | anonymous, after rate limit | none in order; guard race F204 |
| E1 bearer `{participantId}` | practitioner session + ownership | session.ts:6-8, patientSession.ts:61-64, code-reconstructed | as required | crossing not recorded, F202 |
| E2-E6 bodies | patient token | me.ts:1-5, seance.ts:1-4, retour-seance.ts:1-3, activite.ts:20, push-subscribe.ts:6-9, code-reconstructed | token verified before the body is read | none |
| E7 | valid structure token | data.ts:1-7, code-reconstructed | as required | none |
| E8 | valid ICS token | ics.ts:9-16, code-reconstructed | as required | none |
| E9 body (prompt) | practitioner session | claude.ts:1-4, code-reconstructed | session (:30) before body (:70) | none |
| E10 body (action) | admin session | admin.ts:1-7, :9-11; adminAuth.ts:37-41, code-reconstructed | body read and dispatched at :25-28, before the session check at :70 | **parse before check, F205** |
| E11 | cron secret | rappels.ts:29-31, code-reconstructed | secret (:101-113) before work | none |
| E12 body | practitioner session | supprimer-planifiees.ts:1-4, code-reconstructed | session (:31) before body (:35) | none |
| E27 body | Origin, then practitioner session | analyser-seance/index.ts:11-15, code-reconstructed | Origin, session (:126), body (:135) | none |
| E28 body | webhook secret | facturation-pdf/index.ts:5-8, code-reconstructed | secret (:58) before body (:64) | none |
| E29 body | none (the link is the authorization) | facture-lien/index.ts:5-7, code-reconstructed | body, then token | none |
| E30 body | Origin, then practitioner session | facturation-envoi/index.ts:8-10, code-reconstructed | session (:67) before body (:72) | none |
| Any practitioner request with a link session | password set first | src/App.tsx:201-212, code-reconstructed | servers process it in any state | **missing state guard, F203** |
| Patient write requests with a delegated token | unconstrained as to read or write (no declared intent); the delegation should be recorded | session.ts:6-8, EspacePatient.tsx:315-325 (viewing language), code-reconstructed for the record only | processed as the patient's own | bookkeeping, F202 |
| Supabase Auth messages (signup, OTP, recovery, verify) | third-party protocol | spec-recalled at most; not traced (outside the target) | n/a | not examined |
| Repeated E1 calls | unconstrained (no declared limit on sessions per patient or device) | none | allowed | none |

State-ordering findings by shape: missing guard 1 (F203), parse before check 1 (F205), out-of-order or repeated transition 0.

## 6. Ranked audit inventory (22 items)

Sensitivity properties: P1 parses attacker-controlled input; P2 cryptography on attacker-supplied material; P3 allocation or indexing by attacker lengths (n/a in these languages unless stated); P4 credential handling or the authentication decision; P5 cross-request state written; P6 privileged, filesystem, storage or outbound-network operation driven by input; P7 runs with the service key (bypasses row-level security).

Ranking: by exposure (boundaries the item is early against, pre-authentication 0-click first), then by the number of sensitivity properties, then by code lines. "0-click": runs on receipt of attacker input with no victim action; every server path is 0-click for the peer that sends it.

### Tier A: pre-authentication (boundary-maximizing configuration) and 0-click

| Rank | Item | Entry | Trace | Config | Props | Code lines | Complexity | Intent |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | I-08 Public invoice link | E29 | facture-lien/index.ts:38-87 → lien.ts:15-18 (SHA-256 of token), :72-93 → DB reads envois_factures by hash (:58-62), factures (:66-73) → signed URL (:80-81) | verify_jwt off, ORIGINES_AUTORISEES | P1 P2 P4 P6 P7 (5) | 120 before the decision, about 8 after | handler cc 20, evaluerLien cc 12, CORS cc 4; 2 DB reads; 1 storage call | intended-early: index.ts:5-7 |
| 2 | I-01 Patient code login | E1 | session.ts:24-41 → patientSession.ts:25-58 → patientAuth.ts:64-72, :74-76, lookup :41-45, :111-120, :27-33 | PATIENT_SESSION_SECRET | P1 P4 P5 P7 (4) | 98 (+58 shared wrapper) | handler cc 6, connexionParCode cc 6; dispatch 2 paths; state written before the boundary: 2 tables (patient_login_attempts per allowed attempt; audit_logs per refused, failed or successful attempt, append-only, so refused requests keep adding rows without bound) | intended-early: patientSession.ts:22-24, patientAuth.ts:104-110. Hosts F204; F201 bypasses its guard |
| 3 | I-03 Patient token verification | E2-E6 | prologues me.ts:128-136, seance.ts:30-38, retour-seance.ts:16-24, activite.ts:54-62, push-subscribe.ts:19-27 → patientAuth.ts:47-53, :35-45 (jose, HS256) | none | P1 P2 P4 (3) | 58 prologues + 15 helpers | prologue cc 4-5 each, verify cc 3, extract cc 5; 5 endpoints, 8 message types after the boundary (activite 5, push 2) | intended-early |
| 4 | I-04 Structure token | E7 | data.ts:15-33 → structureAuth.ts:15-19, :30-48 | none | P1 P4 P7 (3) | 35 | handler part cc 5, validate cc 6; nothing written for an invalid token (structureAuth.ts:64-66) | intended-early: data.ts:1-7 |
| 5 | I-11 analyser-seance prologue | E27 | index.ts:79-89 (Origin), :104-111, :112-129 (getUser) | ORIGINES_AUTORISEES | P1 P4 P7 (3) | 58 | prologue cc 11, CORS cc 3 | intended-early; no rate limit after it (documented :17-19) |
| 6 | I-12 facturation-envoi prologue | E30 | index.ts:49-69 | RESEND_API_KEY | P1 P4 P7 (3) | 33 | cc 13 | intended-early |
| 7 | I-05 ICS token | E8 | ics.ts:22-39 → planningIcs.ts:46-56 | practitioner opted in | P1 P4 P7 (3) | 24 | cc 6, cc 4; no expiry, no rate limit | intended-early: ics.ts:9-16 |
| 8 | I-02 Delegation, pre-authentication part | E1 bearer | session.ts:44-47 → patientSession.ts:65-78 → auth.getUser (third-party) | none | P1 P4 P7 (3) | 13 | accesViaPraticien cc 7 | intended-early. Post-authentication part hosts F202 |
| 9 | I-09 Practitioner and admin token prologues | E9, E10, E12 | claude.ts:11-33; supprimer-planifiees.ts:16-32; admin.ts:60-73 → adminAuth.ts:42-54 | none | P4 P7 (2) | 54 | cc 6, 6, 3, 7 | intended-early |
| 10 | I-06 Cron secret | E11 | rappels.ts:96-113 → secrets.ts:35-39 | CRON_SECRET | P2 P4 (2) | 18 | cc 7, 1 | intended-early |
| 11 | I-07 PDF webhook secret | E28 | facturation-pdf/index.ts:53-60, :31-37 | FACTURATION_WEBHOOK_SECRET | P2 P4 (2) | 33 (with helpers) | cc 5, 3; the comparison loop runs max(length) times | intended-early |
| 12 | I-14 Supabase Auth endpoints | E14-E20 | third-party server; settings config.toml:155-234 | signup and OTP on by default | P1 P2 P4 P5 (4) | 0 in the target | n/a (outside the target) | intended-early (authentication endpoints) |
| 13 | I-15 Data API, GraphQL, Storage, Realtime with the anon key | E22-E26 | anon: no table or sequence grant (baseline :3441-3445); every function revoked from anon (section 10); storage policies only for authenticated (20261010100000:30-37); no table in the Realtime publication | none | P1 (1) | 0 project code lines reached | n/a | intended-early (platform) |
| 14 | I-13 Error wrapper on every route | E1-E12 | sentry.ts:104-117 → :58-72; on error :17-56 | SENTRY_DSN for sending | P1 (1) | 58 | cc 3, 3, 3, 5, 4 | intended-early; see U-01 |
| 15 | I-10 Admin body read before authentication | E10 | admin.ts:20-32 | none | P1 (1) | 10 | cc 5; 4 actions after the boundary | **unintended-early: F205** |

### Tier B: early against the patient boundary, behind the practitioner boundary (or behind none with signup on), 0-click

| Rank | Item | Entry | Trace | Config | Props | Size | Intent |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | I-17 Patient-code existence test | E22 (PostgREST insert or update on participants) | grant baseline :3674 → policy 20261201150000:212-215 → triggers baseline :2011, :2059 (neither touches code_acces) → unique index :1875 → error back to the writer (pattern relied on at src/hooks/useParticipants.ts:76) → code usable at patientSession.ts:41-58 | any authenticated account | P4 (1) | SQL: 1 index, 2 trigger functions (11 and 20 lines), 2 policies | **unintended-early: F201** |

### Tier C: configuration-created (pre-authentication only with signup on)

| Rank | Item | Entry | Trace | Config | Props | Size | Intent |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | I-16 All practitioner-gated code | E14 then E9, E12, E1 bearer, E22-E25, E27, E30, E35 | signup (config.toml:176, :221, :226) → role trigger (baseline :3867-3870) → token-only checks (section 3) | signup on (repository default) | P1 P2 P4 P5 P6 P7 (6) | 3,321 code lines reachable before any operator-held secret (upper bound), that is 2,683 more than with signup off | **unintended-early: F206** (intent src/App.tsx:425-434, docs/SECURITE.md:89) |
| 18 | I-22 Invoice PDF composer, run after validation | E35 | valider_facture (RPC) → factures_snapshot_logo (20261023100000:61-103: data URL decoded, magic bytes, at most 1 MiB) → declencher_pdf_facture (20261010100000:41-70) → facturation-pdf/index.ts:62-168 → composer.ts:424-433 (pdf-lib embedPng / embedJpg on the practitioner's logo bytes), fonts :411-416 | Vault secrets set | P1 P6 P7 (3) | 484 code lines (composer, regroupement, polices) + 93 in index.ts:61-169 after the secret; image format: PNG chunk lengths and JPEG segment lengths parsed by third-party code | intended (practitioner's own logo); pre-authentication only under signup on |

### Tier D: client side (interaction boundary)

| Rank | Item | Entry | Trace | Interaction | Props | Size | Intent |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 19 | I-18 Push handler | E31 | push-sw.js:13-44: `event.data.json()`, shows title, body, url and tag; payload built by the server (api/_lib/notifications.ts:93, :145-150) | 0-click | P1 (1) | 35 code lines (file) | intended-early: push-sw.js:1-11 |
| 20 | I-20 Patient page URL credentials | E34 | EspacePatient.tsx:32-41, :79-93: `?code=` sent to E1; `?ptoken=` stored as the patient session unverified until /api/patient/me | 1-click (open a link) | P1 P4 P5 (3) | 51 code lines (EspacePatient.tsx:26-93) | intended-early (QR code and delegation flows). The 30-day delegated token travels in the URL (ParticipantProfile.tsx:464) |
| 21 | I-19 Auth fragment on page load | E33 | supabase.ts:34-40, :71-91, then the client reads and clears the fragment (knowledge of supabase-js) | 1-click (open a link) | P1 P4 P5 (3) | 27 code lines (supabase.ts:22-98) | intended-early |
| 22 | I-21 Patient text into the practitioner's assistant | E3 (stored) → AssistantPage | seance.ts:142 (bounded to 5,000 characters, api/_lib/saisiePatient.ts:16, :30) → AssistantPage.tsx:266-269 (quoted into the prompt) → E9 with system framing (api/_lib/guard.ts:70-76) and cleanup (:100-128) → MarkdownRendu.tsx:33-38 (react-markdown, no raw HTML option set) | the practitioner opens the assistant; no action on the text itself | P1 (1) | guard 26 code lines | intended: the assistant analyses patient data; the system message is the defense |

## 7. Measurements

### Pre-authentication union, boundary-maximizing configuration (signup off)

| Range | Code lines |
| --- | --- |
| api/patient/session.ts:24-51 | 23 |
| api/_lib/patientSession.ts:25-59 | 27 |
| api/_lib/patientSession.ts:65-78 | 13 |
| api/_lib/patientAuth.ts:12-76 | 53 |
| api/_lib/patientAuth.ts:111-120 | 10 |
| api/_lib/sentry.ts:17-72 | 44 |
| api/_lib/sentry.ts:104-117 | 14 |
| api/structure/data.ts:15-33 | 15 |
| api/_lib/structureAuth.ts:15-48 | 20 |
| api/planning/ics.ts:22-39 | 15 |
| api/_lib/planningIcs.ts:46-56 | 9 |
| api/cron/rappels.ts:96-113 | 13 |
| api/_lib/secrets.ts:35-39 | 5 |
| api/admin.ts:20-32 | 10 |
| api/admin.ts:60-73 | 12 |
| api/_lib/adminAuth.ts:42-54 | 12 |
| api/claude.ts:11-33 | 17 |
| api/seances/supprimer-planifiees.ts:16-32 | 13 |
| api/patient/me.ts:123-136 | 12 |
| api/patient/seance.ts:25-38 | 12 |
| api/patient/retour-seance.ts:11-24 | 12 |
| api/patient/activite.ts:51-62 | 10 |
| api/patient/push-subscribe.ts:14-27 | 12 |
| supabase/functions/facture-lien/index.ts:15-77 | 54 |
| supabase/functions/facture-lien/lien.ts:9-93 | 66 |
| supabase/functions/analyser-seance/index.ts:21-129 | 66 |
| supabase/functions/facturation-envoi/index.ts:26-68 | 36 |
| supabase/functions/facturation-pdf/index.ts:20-60 | 33 |
| **Total** | **638 (15.1 % of 4,221)** |

### Repository default (signup on)

Core minus the ranges that need the admin role or the cron secret (a self-registered account has neither):

| Excluded range | Code lines |
| --- | --- |
| api/admin.ts:74-320 | 155 |
| api/cron/rappels.ts:114-386 | 190 |
| api/_lib/cronTaches.ts (whole) | 45 |
| api/_lib/renouvellementContrats.ts (whole) | 202 |
| api/_lib/facturationMensuelle.ts (whole) | 202 |
| api/_lib/statutsContrats.ts (whole) | 11 |
| api/_lib/participantsArchives.ts (whole) | 28 |
| api/_lib/rappels.ts:17-47, :81-91, :129-141 | 37 |
| api/_lib/notifications.ts:79-124 | 30 |
| **Excluded** | **900** |

Reachable before any operator-held secret with signup on: 4,221 − 900 = **3,321 code lines (78.7 %)**, an upper bound (whole files counted for the modules reached). Includes the 1,032 code lines of the patient endpoints and their libraries (reached through delegation for self-created participants) and the PDF path (through the validation trigger).

### Other boundaries

- Interaction (0-click), server: every one of the 4,221 core code lines runs without victim action for the peer that holds the relevant mechanism; for an attacker holding none, the two figures above apply. Client 0-click: 35 code lines (push-sw.js), outside core.
- Protocol state:
  - Before the admin check: 10 code lines (admin.ts:20-32) plus the platform's body parse (F205).
  - Before the password-set step of a link session: all code a practitioner session reaches, 4,221 − 745 cron-only code lines = 3,476 (82.4 %), upper bound (F203).
  - In a delegated session, the patient write handlers: 492 code lines (seance, retour-seance, activite, push-subscribe) (F202).

### Items and findings

- Entry points inventoried: 36 (30 re-checked from stage 1, 6 added).
- Inventory items: 22. Intended-early 19 (I-01 to I-09, I-11 to I-15, I-18 to I-22). Unintended-early 3 (I-10 → F205, I-16 → F206, I-17 → F201). Unknown 0.
- Items per boundary: early against authentication 15 with signup off (Tier A), plus I-17 against the patient boundary, plus I-16 and I-22 with signup on; 0-click 18 (all server items) plus I-18 on the client; 1-click 2 (I-19, I-20); one unrelated practitioner action 1 (I-21); early against a protocol-state transition 1 item (I-10), with 2 further state gaps recorded as findings (F203, F202).
- Findings (all 6 unresolved; 0 confirmed, 0 refuted):
  - Unintended-early, by boundary: authentication 2 (F201 on the patient mechanism, F206 configuration-created on the practitioner mechanism); protocol state 1 (F205); interaction 0.
  - State-ordering gaps, by shape: missing guard 1 (F203), parse before check 1 (F205, counted once), out-of-order or repeated 0.
  - Boundary bookkeeping, by boundary: authentication 1 (F202).
  - Under its own description: 1 (F204, a race in the pre-authentication login guard).
- Unproven: 3 (section 9). Not counted anywhere above.

## 8. Findings index

| Id | Title | Shape | Rating before check | Outcome |
| --- | --- | --- | --- | --- |
| F201 | Patient-code existence test through the unique index on participants.code_acces | own description (credential testable outside its guard) | MEDIUM | unresolved |
| F202 | Delegated patient session not recorded | boundary bookkeeping | LOW | unresolved |
| F203 | Link session processed by servers before the password is set | missing state guard | LOW | unresolved |
| F204 | Login rate limit: check, then record | own description (guard race) | LOW | unresolved |
| F205 | /api/admin parses and dispatches before authentication | parse before check | LOW | unresolved |
| F206 | Self-signup crosses the practitioner boundary (repository settings) | unintended-early, configuration-created | MEDIUM | unresolved |

## 9. Unproven items (excluded from every count)

- U-01 Credential headers in error reports. sentry.ts:38-40 removes only `authorization` and `cookie` headers from error events; `x-structure-token` (E7), `x-cron-secret` (E11) are not in that list. Blocked: whether events captured in `withSentry` (:110) carry request headers at all depends on @sentry/node, which is not in the target.
- U-02 Client-chosen rate-limit key. `getClientIp` takes the first `X-Forwarded-For` value (api/_lib/patientAuth.ts:55-60) as the key of the login rate limit. Blocked: whether a client can set that value depends on the hosting platform, not in the target.
- U-03 GraphQL with the anon key (E24). Blocked: whether pg_graphql is installed in the hosted projects is not in the code; with no anon grant, nothing of the project's is expected to be reachable.

## 10. Security enforcement points (seed for stage 3)

1. Patient login rate limit: api/_lib/patientAuth.ts:64-76, used at api/_lib/patientSession.ts:32-37; 5 per 15 minutes per IP; not atomic (F204); fails open when the count query errors (`count` ignored error, :66-71).
2. Patient token: api/_lib/patientAuth.ts:35-45 (HS256 pinned), lifetime :10 (30 days).
3. Delegation ownership: api/_lib/patientSession.ts:83-93 → `acces_participant_pour` (20261201150000_retrait_organisations.sql:79-91).
4. Supabase session checks: api/claude.ts:30; api/seances/supprimer-planifiees.ts:31; api/_lib/patientSession.ts:75; api/_lib/adminAuth.ts:51; analyser-seance/index.ts:126; facturation-envoi/index.ts:67.
5. Admin role: api/_lib/adminAuth.ts:58-73.
6. Structure token: api/_lib/structureAuth.ts:30-48 (actif, expires_at; NULL never expires); rate limit :73-81 (60 per minute per structure; fails open).
7. ICS token: api/_lib/planningIcs.ts:46-56 (no expiry, no rate limit).
8. Cron secret: api/cron/rappels.ts:101-113 (refuses if CRON_SECRET unset).
9. PDF webhook secret: supabase/functions/facturation-pdf/index.ts:56-60 (refuses if unset).
10. Invoice link: supabase/functions/facture-lien/index.ts:50-62, lien.ts:72-78 (form, hash lookup, `resultat = envoye`, expiry).
11. Origin allow-lists (not identity checks): analyser-seance/index.ts:42-69, facture-lien/index.ts:18-29, facturation-envoi/index.ts:31-42; empty list closes the function (analyser-seance :52-56).
12. Claude rate limit: api/_lib/rateLimit.ts:21-36 (100 per hour per account; recorded only after success, api/claude.ts:131; check and record not atomic).
13. Patient activity rate limit: api/_lib/activiteRateLimit.ts (10 per 10 minutes per participant and type; fails open on error).
14. Prompt guards: api/_lib/guard.ts:58 (60,000 characters), :70-76 (system framing), :100-128; supabase/functions/analyser-seance/garde-prompt.ts.
15. Signup and confirmation settings: supabase/config.toml:176, :221, :226; default role trigger baseline :151-163, :3867-3870.
16. Edge gateway JWT verification: supabase/config.toml:427-444 (on: analyser-seance, facturation-envoi; off: facturation-pdf, facture-lien).
17. Database privileges: anon has no table or sequence privilege (baseline :3441-3445); default privileges still grant every new function to anon (:3849), so each migration revokes per function (all functions created after the baseline do; the 4 re-created in 20261201150000 keep their baseline privileges, asserted at :294-299).
18. Row policies keyed on `auth.uid()`; `participants_insert` / `participants_update` (20261201150000:212-215) do not constrain `code_acces` (F201).
19. Unique index on `participants.code_acces`: baseline :1875 (F201).
20. Audit log append-only: baseline :173-193, trigger :2055.
21. Storage `factures` bucket: private, read policies for the owner's folder and admins (20261010100000_facturation_pdf_stockage.sql:20-37).
22. Recovery / invite lock: client only, src/App.tsx:218-245 (F203).
23. Logo intake: 20261023100000_facture_logo.sql:61-103 (magic bytes, 1 MiB), table without policies (:25-45).

RPC functions executable by `authenticated` (non-trigger, 21): acces_participant, app_role_courant, dupliquer_programme_modele, est_cours_du_praticien (baseline :3446-3486); valider_facture, generer_brouillon_facture, contrat_eligible_credit_impot, chiffre_affaires_mensuel, suivi_facturation_seances, marquer_facture_payee, creer_avoir, cours_accessible, statut_contrat_attendu, releve_facturation_mois, recapitulatif_activite, prevision_mois, empreinte_brouillon, modifier_brouillon_facture, retablir_brouillon_automatique, supprimer_brouillon_facture, restaurer_brouillon_facture (grants in the migrations listed by `GRANT EXECUTE … TO authenticated`).

## 11. Not examined

- clevercloud/ (1,713 lines of server code, inactive migration variant): not traced. Its compatVercel.mjs states it keeps the last X-Forwarded-For address (clevercloud/README.md:14), which would change U-02 if it ever ships.
- Third-party servers and libraries (Supabase Auth, PostgREST, Storage, Realtime, pg_graphql, supabase-js, jose, @sentry/node, web-push, pdf-lib, fontkit, ical-generator): outside the target; their early code is named, not traced.
- Row-level security policies one by one: only the ones on the traced paths were read; a full policy audit belongs to a vulnerability scan.
- The SPA beyond its public routes and the client paths in Tier D.
- scripts/, tests/, e2e/, .github/ workflows: not deployed request handlers.

## 12. Refusals

- One Bash call was refused by the plugin's hook because it used `awk` to add numbers; no part of it ran. The same counts were redone with grep and the shell's arithmetic.
