# Stage 2 report: early reachability audit

## Flagged immediately

- **F201, likely vulnerability, `supabase/migrations/20260528000000_baseline_schema_prod.sql:1875`.** Any logged-in Supabase account can test whether a patient access code exists in any practitioner's patient list. It does this by writing candidate codes into its own `participants` rows through PostgREST, and it bypasses the 5-attempts-per-15-minutes login limit. A code found this way opens that patient's space (`api/_lib/patientSession.ts:41-58`).
  - Treat the details as sensitive. Any reporting or disclosure is yours to do. Details are under "Unresolved findings" below and in `findings/F201.md`.

## Questions for you

1. **F201 and F206:** is public signup closed in the production and staging Supabase dashboards, and does anything still rely on it?
   - If it is closed, only existing practitioner accounts can run F201's code test, and F206 affects only the repository's local configuration.
   - If it is open, anyone can create the account that F201 needs, and every practitioner-gated path can be reached without any credential you issued.
2. **F202:** is "Voir l'espace patient" meant to let the practitioner act as the patient (validate sessions, report absences, record effort), or only to view?
   - If view only, the patient write handlers should refuse a delegated token.
   - If acting is intended, each act should still record the practitioner.

## Target, scope and method

- **Target:** Horizon (package `mouvtrack`), checkout `/home/user/Horizon-app`, pin **ac14828e30b5**. It is a React SPA, 12 Vercel functions under `api/`, and a hosted Supabase project (Postgres, PostgREST, Auth, Storage, Realtime) with 4 Edge Functions. It handles health data.
- **Scope:** sensitive or complex code that runs before authentication, without any action by the victim, or before the protocol step that should gate it. Every configuration-gated branch counts as reachable, and the options each path needs are recorded with it.
- **Method:** reading only. Nothing in the target was built, installed, run or probed, and no network access happened. Counts were taken with grep, wc, head and tail, with sums done in shell arithmetic.
- **Stage-1 handoff:** its pin matches this stage's pin, so its 30 entry points served as leads. Each was re-checked against the code, and 6 were added. The state machine, required orderings and enforcement points were derived from the code here, because the handoff does not carry them.
- **The independent check could not be started.** This stage had no tool for starting the separate checking agent; the Agent tool was neither listed nor surfaced. All 6 findings are therefore **unresolved**: no reader other than me confirmed or refuted any of them.
- **One refused call:** a Bash call that used `awk` to add numbers was refused by the plugin's hook, and none of it ran. The counts were redone with grep and shell arithmetic.
- **Not examined:**
  - `clevercloud/` (an inactive migration variant, 1,713 lines of server code);
  - third-party servers and libraries (Supabase Auth, PostgREST, Storage, Realtime, pg_graphql, supabase-js, jose, @sentry/node, web-push, pdf-lib, fontkit, ical-generator);
  - a full policy-by-policy review of row-level security (only the policies on traced paths were read);
  - the SPA beyond its public routes and the client paths listed in the inventory;
  - `scripts/`, tests and CI workflows.

## Boundaries recovered from the code

**Authentication decision points, one per mechanism** (full table in `inventory.md` section 3):

| Mechanism | Decision point |
| --- | --- |
| Patient access code | `api/_lib/patientSession.ts:41-58`, guarded only by `:32-37` |
| Patient token | `api/_lib/patientAuth.ts:35-45` (HS256, valid 30 days) |
| Practitioner opening a patient's space (delegation) | `api/_lib/patientSession.ts:75-96` |
| Supabase session | `auth.getUser` in `api/claude.ts:30`, `api/seances/supprimer-planifiees.ts:31`, `api/_lib/patientSession.ts:75`, `api/_lib/adminAuth.ts:51`, `analyser-seance/index.ts:126`, `facturation-envoi/index.ts:67`, plus PostgREST policies on `auth.uid()` |
| Admin role | `api/_lib/adminAuth.ts:58-73` |
| Structure token | `api/_lib/structureAuth.ts:30-48` |
| Calendar (ICS) token | `api/_lib/planningIcs.ts:46-56` |
| Cron secret | `api/cron/rappels.ts:101-113` |
| PDF webhook secret | `supabase/functions/facturation-pdf/index.ts:56-60` |
| Invoice link token | `supabase/functions/facture-lien/index.ts:50-62` |

- **The practitioner boundary depends on configuration.** With the repository's `supabase/config.toml`, signup is on (`:176`, `:221`) and e-mail confirmation is off (`:226`). Under those settings the boundary is crossed without any secret held by the operator (F206).
- **Implemented state machine:** there is no server-side session store; patient tokens and Supabase JWTs carry the state.
  - Two states exist only in the browser:
    - "session opened by a recovery or invite link, password not yet set" (`src/App.tsx:218-245`);
    - "patient space opened by the practitioner" (`src/pages/EspacePatient.tsx:39-41`).
  - State written before a boundary:
    - one `patient_login_attempts` row per allowed login attempt;
    - one row in the append-only `audit_logs` table for each refused, failed or successful attempt (refused requests keep adding rows);
    - a `praticien` role row for every new account.
- **Dispatch:** one route per file. Each handler checks the method, then the mechanism, then the body, with two exceptions:
  - `api/admin.ts:25-31` reads the body before authentication (F205);
  - the three browser-called Edge Functions check an Origin allow-list first. Origin is a header any non-browser client sets freely, so this is not an identity check.
- **Required orderings:**
  - all are **code-reconstructed** from the code's own comments;
  - none is spec-verified, since no written protocol definition exists inside the target;
  - Supabase Auth's own protocol is third-party and was not traced.
  - Each ordering and its source are in `inventory.md` section 5.

## Measurements

- **Entry points inventoried:** 36 (30 re-checked from stage 1, 6 added: the push service worker's two events, the SPA's auth-fragment handling, the patient page's URL credentials, the invoice-validation-to-PDF trigger, and the hourly cron trigger).
- **Core** = `api/` + `supabase/functions/`, TypeScript, tests excluded: 45 files, 6,967 physical lines, **4,221 code lines**. Code lines are non-blank, non-comment lines.

**Code lines reachable before any operator-held secret:**

| Configuration | Code lines | Share of core |
| --- | --- | --- |
| Signup off (the strongest supported) | 638 | 15.1 % |
| Signup on (repository default) | 3,321 (upper bound) | 78.7 % |

- **Interaction boundary:**
  - every server path runs with no victim action for the peer that holds the relevant mechanism;
  - on the client, the push handler (35 code lines, outside core) runs with no action at all;
  - 2 client paths run when a link is opened, and 1 runs when the practitioner opens the assistant.
- **Protocol state:**
  - 10 code lines run before the admin check (F205);
  - up to 3,476 code lines (82.4 %) accept a recovery or invite session before the password is set (F203);
  - 492 code lines of patient write handlers accept a delegated token as the patient's own (F202).
- **Inventory items:** 22. Intended-early 19, unintended-early 3, unknown 0.
  - Per boundary: 15 are early against authentication with signup off, plus 1 against the patient boundary from behind the practitioner boundary, plus 2 more with signup on.
  - 18 server items are reachable with no victim action, plus 1 client item; 2 client items need one click; 1 runs when the practitioner opens the assistant.
- **Confirmed findings: 0.** All counts of confirmed findings by boundary and shape are 0. The 6 unresolved findings, by the category they were recorded under:
  - unintended-early: 2 on the authentication boundary (F201, F206) and 1 on protocol state (F205);
  - state-ordering gaps: missing guard 1 (F203), parse before check 1 (F205, counted once), out-of-order or repeated 0;
  - boundary bookkeeping: 1 on authentication (F202);
  - under its own description: 1 (F204).
- **Unproven items:** 3, excluded from every count.

## Confirmed findings

None. The independent check could not be started, so no finding is confirmed.

## Unresolved findings (6, none confirmed by an independent check)

**F201: patient access code testable through the unique index, outside the login rate limit**
- Record: `findings/F201.md`, `findings/F201.json`.
- Location: `supabase/migrations/20260528000000_baseline_schema_prod.sql:1875`. My rating before any check: MEDIUM.
- `code_acces` is the patient space's only credential (`src/utils/codeAcces.ts:11-14`; 31^8 possible codes). It is guarded only on `/api/patient/session`, at 5 attempts per 15 minutes per IP.
- The same value sits under a global unique index in `participants`. Every authenticated account may insert into and update that table through PostgREST:
  - the grant is at baseline `:3674`;
  - the policies at `20261201150000_retrait_organisations.sql:212-215` do not mention the column;
  - no trigger writes or checks it;
  - the client chooses the value itself (`src/hooks/useParticipants.ts:70-76`, which also reads the 23505 error back).
- So a unique-violation answer tells any account whether a code exists anywhere. The login path then accepts that code for any tenant's patient (`api/_lib/patientSession.ts:41-58`), and `/api/patient/me` returns that patient's health record.
- Resting on knowledge, not on code read:
  - PostgREST reports the colliding key and accepts many rows per request, so one request can test many candidates;
  - Supabase applies no per-user request limit by default.
- Cost: about 8.5e11 / N candidates before a first hit, where N is the number of live codes.
- Smallest fix: generate the code in the database, keep it unchanged on update, and remove the column from what `authenticated` may insert or update.

**F202: a practitioner-opened patient session is not recorded as such**
- Record: `findings/F202.md`, `findings/F202.json`.
- Location: `api/_lib/patientSession.ts:96`. Rating before any check: LOW. Kind: boundary bookkeeping.
- The delegated token has the same claims and 30-day lifetime as the patient's own (`api/_lib/patientAuth.ts:27-33`).
- As a result:
  - the patient write handlers (seance, retour-seance, activite, push-subscribe) accept it and log each act as the patient's;
  - the delegation's audit row (`:95`) does not name the practitioner;
  - the delegation is known only to the browser.
- The 30-day irrevocability itself is already documented (`docs/SECURITE.md:85`, `:92`) and is not claimed here.
- Smallest fix: record the crossing with a claim and audit metadata, give the token the practitioner session's lifetime, and have write handlers refuse it or log the practitioner.

**F203: a recovery or invite session is processed before the password is set**
- Record: `findings/F203.md`, `findings/F203.json`.
- Location: `api/claude.ts:30` (representative). Rating before any check: LOW. Shape: missing state guard.
- `src/App.tsx:201-212` declares that a session opened by an e-mail link must not use the application until a password is set, but only the browser enforces it.
- No server code reads the session's method; the six `getUser` sites and PostgREST accept the session.
- Impact: the link holder can use the account through the API without changing the owner's password. This adds stealth, not reach.
- Smallest fix: a server-side guard on the session's `amr` claim plus a recorded password-set flag, or a fresh login after the password is set.

**F204: the patient-login rate limit checks, then records, in two queries**
- Record: `findings/F204.md`, `findings/F204.json`.
- Location: `api/_lib/patientSession.ts:41`. Rating before any check: LOW.
- The count (`api/_lib/patientAuth.ts:64-72`) and the insert (`:74-76`) are not atomic, so simultaneous guesses from one IP all pass the 5-attempt cap.
- With 31^8 possible codes, this alone does not make guessing practical.
- Side note for stage 3: the count query's error is ignored, so the limiter fails open.
- Smallest fix: record first and count after, or use one SQL function, and refuse when the count fails.

**F205: `/api/admin` parses and dispatches before authenticating**
- Record: `findings/F205.md`, `findings/F205.json`.
- Location: `api/admin.ts:25`. Rating before any check: LOW. Shape: parse before check.
- The body and its `action` field are read at `:25-28`, before `exigerAdmin` at `:70`. The header comment (`:9-11`) says the public actions were removed.
- No flaw in the exposed code is claimed.
- Smallest fix: authenticate first.

**F206: the repository's settings let anyone self-register a practitioner account**
- Record: `findings/F206.md`, `findings/F206.json`.
- Location: `supabase/config.toml:176`. Rating before any check: MEDIUM. Same root as stage 1's F101, re-traced here as reachability.
- How it works:
  - signup is on and confirmation is off (`:176`, `:221`, `:226`);
  - every new account gets the `praticien` role (baseline `:151-163`, `:3867-3870`);
  - the server-side checks validate the token only.
- This contradicts the code's declared intent: `src/App.tsx:425-434` says self-signup was removed and must not return, and `docs/SECURITE.md:89` asks for the dashboard setting to be checked.
- With these settings, an attacker with no credential can:
  - use both Anthropic-backed endpoints at your expense (`analyser-seance` has no rate limit at all, a gap documented in its own comment at `:17-19`);
  - send invoice e-mails from your sending domain to any address, with a sender name and reply-to of the attacker's choosing;
  - reach F201.
- The hosted projects' settings are not in the code.
- Smallest fix: `enable_signup = false` here and the matching toggle in each dashboard.

## Refuted findings

None.

## Unproven items (3, excluded from every count)

- **U-01** `api/_lib/sentry.ts:38-40`: error reports have only `authorization` and `cookie` headers removed. `x-structure-token` and `x-cron-secret` are not in that list. Blocked: whether those reports carry request headers at all depends on @sentry/node, which is not in the target.
- **U-02** `api/_lib/patientAuth.ts:55-60`: the login rate limit is keyed on the first `X-Forwarded-For` value. Blocked: whether a client can set that value depends on the hosting platform, which is not in the target.
- **U-03** `supabase/config.toml:13`: GraphQL is exposed. Blocked: whether the pg_graphql extension is installed in the hosted projects is not in the code. Since `anon` has no grants, nothing of the project's is expected to be reachable.

## Chains

- **F206 widens who can reach F201.** F206 is open signup with no confirmation, the same root as stage 1's F101. With signup open, anyone can create the account that F201's code test needs; with it closed, only existing practitioners can. This chain is recorded in `findings/F201.json`.

## Audit attention, intended-early items first by exposure

These cannot be moved, so they deserve review in this order (full ranked table in `inventory.md` section 6):

1. **The public invoice-link function** (`supabase/functions/facture-lien/index.ts:38-87`): 5 sensitivity properties, 120 code lines before its decision, complexity 20.
2. **The patient code login** (`api/patient/session.ts:24`, `api/_lib/patientSession.ts:25-58`), which writes two tables before identity is established.
3. **Patient token verification** on the five patient endpoints.
4. **The structure token** check.
5. **The `analyser-seance` and `facturation-envoi` prologues.**
6. **The ICS token** check (no expiry, no rate limit).

With signup on, two more items join this list:
- **the invoice PDF composer**, which decodes the practitioner's own logo bytes with pdf-lib (`supabase/functions/facturation-pdf/composer.ts:424-433`), triggered with no further action after validation;
- **the patient endpoints**, reached through delegation for self-created patients.

## Files

- `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage2-early-reachability-audit/inventory.md`: entry points, boundary locations, state machine, ordering comparison, the ranked inventory, all measurement ranges, unproven items, enforcement points.
- `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage2-early-reachability-audit/findings/` contains:
  - F201.md / F201.json
  - F202.md / F202.json
  - F203.md / F203.json
  - F204.md / F204.json
  - F205.md / F205.json
  - F206.md / F206.json
- `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage2-early-reachability-audit/handoff.md`: for stage 3.
- This stage delivers no patches.

Nothing was published, reported or sent to anyone; any disclosure is yours to make.

<!-- message -->
Stage 2 mapped what runs before login, without victim action, or before a required protocol step. No independent check could be started, so none of these items is confirmed.
- F201 (flagged, likely vulnerability): any logged-in account can test whether a patient access code exists, through the unique index on participants.code_acces, bypassing the login rate limit.
- F202: a practitioner-opened patient session is not recorded; its writes count as the patient's.
- F203: servers accept a recovery or invite session before the password is set.
- F204: the patient-login rate limit checks, then records, so simultaneous guesses pass it.
- F205: /api/admin reads the request body before authenticating.
- F206: the repository's Supabase settings let anyone self-register a practitioner account.
- U-01 (unproven): credential headers missing from the error-report scrub list.
- U-02 (unproven): rate-limit key taken from the first X-Forwarded-For value.
- U-03 (unproven): GraphQL extension presence unknown.
Chain: F206 (self-signup, same root as stage 1's F101) widens who can reach F201, from existing practitioners to anyone.
<!-- end message -->
