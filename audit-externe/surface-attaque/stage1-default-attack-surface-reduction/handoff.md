# Handoff: stage 1 (default attack surface reduction) to stage 2

Leads to verify, not facts to republish. Evidence stays in findings/ and inventory.md.

## Target

- Name: Horizon (Mouv'APA, package `mouvtrack`): React SPA + 12 Vercel functions (`api/`) + hosted Supabase (Postgres/PostgREST/RLS, Auth, Storage, Realtime, 4 Edge Functions). Health data.
- Pin: ac14828e30b5
- Checkout: /home/user/Horizon-app
- Not deployed: `clevercloud/` (inactive), `scripts/`, tests.

## Entry points (30)

- E1 `POST /api/patient/session`: api/patient/session.ts:24 (pre-auth patient code; or practitioner JWT for delegated access)
- E2 `GET /api/patient/me`: api/patient/me.ts:123 (patient token)
- E3 `POST /api/patient/seance`: api/patient/seance.ts:25 (patient token)
- E4 `POST /api/patient/retour-seance`: api/patient/retour-seance.ts:11 (patient token)
- E5 `POST /api/patient/activite` (5 types): api/patient/activite.ts:51 (patient token)
- E6 `POST/DELETE /api/patient/push-subscribe`: api/patient/push-subscribe.ts:14 (patient token)
- E7 `GET /api/structure/data`: api/structure/data.ts:15 (structure token header)
- E8 `GET /api/planning/ics?token=`: api/planning/ics.ts:22 (opt-in ICS token)
- E9 `POST /api/claude`: api/claude.ts:11 (any Supabase user)
- E10 `POST /api/admin`: api/admin.ts:20 (admin role read from user_roles)
- E11 `GET/POST /api/cron/rappels`: api/cron/rappels.ts:96 (`x-cron-secret`)
- E12 `POST /api/seances/supprimer-planifiees`: api/seances/supprimer-planifiees.ts:16 (any Supabase user)
- E13 static SPA: vercel.json:2-11; routes in src/App.tsx (public: /login, /forgot-password, /reset-password, /patient, /patient/:id, /structure/:token, /facture/:jeton, legal pages)
- E14 Auth signup `/auth/v1/signup`: supabase/config.toml:176 (enabled; unused by the app)
- E15 Auth password grant: used by src/pages/LoginPage.tsx:26
- E16 Auth recovery: src/pages/ForgotPasswordPage.tsx:78
- E17 Auth link verification (invite, recovery): src/lib/supabase.ts, ResetPasswordPage
- E18 Auth user update: src/pages/ResetPasswordPage.tsx:145
- E19 Auth magic link / OTP: e-mail provider on, supabase/config.toml:221 (unused)
- E20 Auth session refresh / logout: supabase-js
- E21 Auth admin API (service_role): api/admin.ts:142, 194, 201, 265
- E22 PostgREST tables: authenticated behind RLS; anon has no table grant (baseline 3444-3445)
- E23 PostgREST RPC: functions granted to authenticated (19 called by the app; list in inventory.md section 3)
- E24 GraphQL `/graphql/v1`: supabase/config.toml:13 exposes `graphql_public` (extension presence unknown)
- E25 Storage: private bucket `factures` (20261010100000_facturation_pdf_stockage.sql:22-25), signed URLs
- E26 Realtime: supabase/config.toml:88 (no table in the publication)
- E27 Edge `analyser-seance`: supabase/functions/analyser-seance/index.ts:78 (Origin check, then getUser at :126)
- E28 Edge `facturation-pdf`: supabase/functions/facturation-pdf/index.ts:53 (shared secret, gateway JWT off)
- E29 Edge `facture-lien`: supabase/functions/facture-lien/index.ts:38 (pre-auth by design: Origin + 256-bit token, gateway JWT off)
- E30 Edge `facturation-envoi`: supabase/functions/facturation-envoi/index.ts:48 (Origin, then getUser at :67)

## What the default configuration actually enables

- supabase/config.toml (local stack; hosted settings live in the dashboard and are not in the code):
  - Data API schemas public + graphql_public (:13)
  - Realtime on (:88); Storage and its S3 protocol on (:116, :129)
  - **Public signup on (:176), e-mail confirmation off (:226)**; anonymous sign-in off (:178); password minimum 6 (:182); SMS, MFA, external providers off
  - Edge gateway JWT: on for analyser-seance and facturation-envoi, off for facturation-pdf and facture-lien (:427-442)
- Every new auth.users row gets role `praticien` (trigger, baseline :151-163, :3867-3870); practitioner RLS keys on `auth.uid()`, not on the role.
- RLS on every public table; anon: no table privilege; functions created after the baseline revoke anon.
- pg_cron → `POST /api/cron/rappels` hourly; invoice validation trigger → `facturation-pdf` via pg_net.
- Environment-dependent: Sentry (SENTRY_DSN), push (VAPID keys), AI (ANTHROPIC_API_KEY), cron (CRON_SECRET).

## Confirmed candidates

None. The independent check could not be started in stage 1 (no Agent tool was available), so no claim was confirmed.

Unconfirmed, with their axis movement if the gate is applied:
- F101 public signup with practitioner role: pre-authentication → invitation-only; default-reachable → explicit opt-in; 0-click; first message. **Unresolved.**

## Gates designed

- gates/unresolved-F101-signup-off.patch: `[auth] enable_signup = false` in supabase/config.toml (local stack only; hosted projects need the dashboard toggle). Not counted: claim unresolved, and it waits on the user's answer. Unverified.

## Regression suite

- regression.patch adds attack-surface-regression/ (Playwright, HTTP only): `fonctionnel.spec.ts` (default functionality, must pass before and after gates), `portes.spec.ts` (F101 check). Not run. Refuses production targets.

## Summary numbers

- Entry points: 30. Closed by counted gates: 0 (pending: 1, E14).
- Core = api/ + supabase/functions/ TypeScript without tests = 6,967 lines. Made unreachable by counted gates: 0 (0 %). Pending with F101's gate: 1,276 lines (18.3 %) leave pre-auth reach.
- Candidates: 0 confirmed, 1 unresolved (F101), 2 unproven (F102, F103), 0 refuted. Flagged: 2 (F104, F105), unresolved.

## Open items

- F101 (unresolved): public signup open in config.toml:176; any self-created account becomes a practitioner. Question: is signup off in the production/staging dashboards, and does anything still use public signup?
- F102 (unproven): `graphql_public` exposed (config.toml:13); pg_graphql presence in production not in the code. Question: is pg_graphql enabled?
- F103 (unproven): Realtime enabled and unused (config.toml:88). Question: does anything use Realtime?
- F104 (unresolved, flagged): fixed structure token and ten fixed patient codes in supabase/seeds/demo_compte_vitrine.sql (:295, :315-389), file says it ran in production; credentials, cite by line only. Question: are the demo rows still in production and is the repo public?
- F105 (unresolved, flagged): push endpoints stored unvalidated (api/patient/push-subscribe.ts:43; src/lib/praticienPush.ts:27) and requested by the server (api/_lib/notifications.ts:100, 161). F101 widens who can reach it.
- Leads for stage 2: the pre-auth patient code login (E1) and structure token (E7) paths; `analyser-seance`'s Origin check runs before authentication and is a client-set header; `facture-lien` is pre-auth by design.
