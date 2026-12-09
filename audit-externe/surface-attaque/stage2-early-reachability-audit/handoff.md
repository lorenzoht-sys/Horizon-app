# Handoff: stage 2 (early reachability audit) to stage 3

Leads to verify, not facts to republish. Evidence stays in findings/ and inventory.md.

## Target

- Horizon (package `mouvtrack`): React SPA, 12 Vercel functions (api/), hosted Supabase (Postgres, PostgREST, Auth, Storage, Realtime) and 4 Edge Functions. Health data.
- Pin: ac14828e30b5. Checkout: /home/user/Horizon-app.
- Not covered: clevercloud/ (inactive migration variant), scripts/, tests.

## Entry points (36)

- E1 POST /api/patient/session: api/patient/session.ts:24 (code login, or practitioner JWT for delegation)
- E2 GET /api/patient/me: api/patient/me.ts:123
- E3 POST /api/patient/seance: api/patient/seance.ts:25
- E4 POST /api/patient/retour-seance: api/patient/retour-seance.ts:11
- E5 POST /api/patient/activite (5 types): api/patient/activite.ts:51
- E6 POST/DELETE /api/patient/push-subscribe: api/patient/push-subscribe.ts:14
- E7 GET /api/structure/data: api/structure/data.ts:15
- E8 GET /api/planning/ics: api/planning/ics.ts:22
- E9 POST /api/claude: api/claude.ts:11
- E10 POST /api/admin: api/admin.ts:20
- E11 GET/POST /api/cron/rappels: api/cron/rappels.ts:96
- E12 POST /api/seances/supprimer-planifiees: api/seances/supprimer-planifiees.ts:16
- E13 SPA public routes: vercel.json:2-11, src/App.tsx:419-490
- E14 Auth signup: supabase/config.toml:176, :221
- E15 Auth password grant: src/pages/LoginPage.tsx:26
- E16 Auth recovery request: src/pages/ForgotPasswordPage.tsx:78
- E17 Auth link verification: src/lib/supabase.ts:38-98
- E18 Auth password update: src/pages/ResetPasswordPage.tsx:145
- E19 Auth OTP / magic link: supabase/config.toml:219-234 (on, unused)
- E20 Auth refresh / logout: supabase-js (third-party)
- E21 Auth admin API: api/admin.ts:142, :194, :201, :265
- E22 PostgREST tables: grants baseline :3539-3829; anon none (:3441-3445)
- E23 PostgREST RPC: 21 non-trigger functions executable by authenticated (inventory.md section 10)
- E24 GraphQL: supabase/config.toml:13 (extension presence unknown)
- E25 Storage `factures`: 20261010100000_facturation_pdf_stockage.sql:22-37
- E26 Realtime: supabase/config.toml:88 (empty publication, baseline :3252)
- E27 Edge analyser-seance: supabase/functions/analyser-seance/index.ts:78
- E28 Edge facturation-pdf: supabase/functions/facturation-pdf/index.ts:53
- E29 Edge facture-lien: supabase/functions/facture-lien/index.ts:38
- E30 Edge facturation-envoi: supabase/functions/facturation-envoi/index.ts:48
- E31 Push service worker `push`: public/push-sw.js:13
- E32 Push service worker `notificationclick`: public/push-sw.js:46
- E33 SPA auth fragment on load: src/lib/supabase.ts:38-40, :88-91
- E34 Patient page `?code=` / `?ptoken=`: src/pages/EspacePatient.tsx:32-41
- E35 Invoice validation → PDF (pg_net trigger): 20261010100000_facturation_pdf_stockage.sql:41-70
- E36 pg_cron → E11 (archive migration 20260912_cron_fusion_rappels_renouvellement.sql)

## Authentication boundary locations (one per mechanism)

- Patient code: api/_lib/patientSession.ts:41-58 (guard :32-37)
- Patient token: api/_lib/patientAuth.ts:35-45 (HS256, 30 days at :10)
- Delegated patient session: api/_lib/patientSession.ts:75-96
- Supabase session (practitioner): api/claude.ts:30; api/seances/supprimer-planifiees.ts:31; api/_lib/patientSession.ts:75; api/_lib/adminAuth.ts:51; analyser-seance/index.ts:126; facturation-envoi/index.ts:67; PostgREST auth.uid() policies. Configuration-created: with signup on and confirmation off (config.toml:176, :221, :226) no operator-held secret is needed.
- Admin role: api/_lib/adminAuth.ts:58-73
- Structure token: api/_lib/structureAuth.ts:30-48
- ICS token: api/_lib/planningIcs.ts:46-56
- Cron secret: api/cron/rappels.ts:101-113 → api/_lib/secrets.ts:35-39
- PDF webhook secret: supabase/functions/facturation-pdf/index.ts:56-60
- Invoice link token: supabase/functions/facture-lien/index.ts:50-62, lien.ts:72-78

## Implemented state machine (summary)

- No server-side session store; patient tokens and Supabase JWTs are stateless.
- States: anonymous → patient (code or delegation, same token); anonymous → practitioner (Supabase Auth: password, signup if on, OTP if on, recovery or invite link); practitioner → admin per request (role read in the database); per-request mechanisms with no session (structure, ICS, cron, PDF webhook, invoice link).
- "Link session, password not set" exists only in the browser (src/App.tsx:218-245, localStorage `horizon_recuperation`); "opened by the practitioner" exists only in the browser (src/pages/EspacePatient.tsx:39-41, sessionStorage).
- State variables written before a boundary: patient_login_attempts (patientAuth.ts:75) and append-only audit_logs (:119) on the login path; user_roles `praticien` on every new account (baseline :3867-3870).
- Dispatch: one route per file; method, then mechanism, then body, except session.ts:39-50 (code key vs bearer), admin.ts:25-31 (action read before authentication), activite.ts:64-69 (5 types after the token); Edge Functions check an Origin allow-list first (a client-set header, not identity).

## Security enforcement points (seed for stage 3)

- Patient login rate limit: api/_lib/patientAuth.ts:64-76 at patientSession.ts:32-37; not atomic; fails open on count error; keyed on the first X-Forwarded-For value (:55-60)
- Structure rate limit: api/_lib/structureAuth.ts:73-81 (fails open); structure token expiry NULL = never (:40)
- Claude rate limit: api/_lib/rateLimit.ts:21-36, recorded only after success (api/claude.ts:131)
- Patient activity rate limit: api/_lib/activiteRateLimit.ts (fails open)
- Origin allow-lists: analyser-seance/index.ts:42-69; facture-lien/index.ts:18-29; facturation-envoi/index.ts:31-42 (ORIGINES_AUTORISEES; empty closes)
- Edge gateway verify_jwt: supabase/config.toml:427-444
- Signup / confirmation / password length: supabase/config.toml:176, :221, :226, :182; role trigger baseline :151-163, :3867-3870
- Default privileges grant new functions to anon: baseline :3849 (each function revokes individually)
- participants insert/update policies: 20261201150000_retrait_organisations.sql:212-215 (do not constrain code_acces); unique index baseline :1875
- audit_logs append-only: baseline :173-193, :2055
- Storage read policies: 20261010100000_facturation_pdf_stockage.sql:30-37
- Logo intake: 20261023100000_facture_logo.sql:61-103
- Prompt guards: api/_lib/guard.ts:58, :70-76; analyser-seance/garde-prompt.ts
- Recovery / invite lock: src/App.tsx:218-245 (client only)
- Admin invite redirect origin: api/admin.ts:307-320 (APP_URL, else X-Forwarded-Host)
- Required-secret checks that refuse when unset: CRON_SECRET (rappels.ts:101-104), FACTURATION_WEBHOOK_SECRET (facturation-pdf/index.ts:56-57)

## Counts

- Inventory items: 22. Intended-early 19, unintended-early 3, unknown 0.
- Findings: 6, all unresolved (no independent check could be started): F201 (code test through the unique index), F202 (delegation not recorded), F203 (link session before password, missing guard), F204 (login rate-limit race), F205 (admin parse before check), F206 (self-signup crosses the practitioner boundary).

## Summary numbers

- Core: api/ + supabase/functions/ TypeScript, no tests: 4,221 code lines (6,967 physical).
- Code lines before any operator-held secret: 638 (15.1 %) with signup off; 3,321 (78.7 %, upper bound) with signup on (repository default).
- State-ordering findings by shape: missing guard 1, parse before check 1, out-of-order or repeated 0.

## Open items

- F201 (unresolved, likely vulnerability): any authenticated account can test patient codes through participants' unique index (baseline :1875), outside the login rate limit.
- F202 (unresolved): delegated patient token identical to the patient's; question: is the delegated view meant to allow writes?
- F203 (unresolved): servers accept a recovery or invite session before the password is set.
- F204 (unresolved): login rate limit check-then-record race.
- F205 (unresolved): /api/admin reads the body before authentication.
- F206 (unresolved): repository settings allow self-signup; question: is signup closed in the production and staging dashboards?
- U-01 (unproven): custom credential headers not in the error-report scrub list (api/_lib/sentry.ts:38-40).
- U-02 (unproven): rate-limit key from the first X-Forwarded-For value (api/_lib/patientAuth.ts:55-60).
- U-03 (unproven): GraphQL extension presence.
- Stage 1 leads still open (not re-claimed here): F102, F103, F104 (fixed demo codes in supabase/seeds/demo_compte_vitrine.sql), F105.
