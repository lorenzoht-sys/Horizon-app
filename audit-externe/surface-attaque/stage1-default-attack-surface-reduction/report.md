# Stage 1 report: default attack surface reduction for Horizon (pin ac14828e30b5)

## Flagged immediately

None of these items was confirmed by the independent check, because it could not be started (explained below). Treat the details as sensitive. Any reporting or disclosure is for you to do.

1. **supabase/config.toml line 176 (F101).** Public signup is enabled with e-mail confirmation off (line 226), even though the app removed its signup page and creates practitioner accounts only by invitation. Every account created this way gets the `praticien` role from the trigger on `auth.users` (supabase/migrations/20260528000000_baseline_schema_prod.sql lines 151-163 and 3867-3870).
2. **supabase/seeds/demo_compte_vitrine.sql line 295, and lines 315, 323, 333, 341, 349, 357, 365, 373, 381, 389 (F104).** The demo seed commits a fixed structure-portal token and ten fixed patient access codes, none of which expire. The file itself says it was applied to staging and production (lines 70-75). The values are credentials, so they are cited only by line.
3. **api/patient/push-subscribe.ts line 43, with src/lib/praticienPush.ts line 27 and api/_lib/notifications.ts lines 100 and 161 (F105).** Push endpoints are stored as any string, and the server later sends HTTPS requests to them. A logged-in user can therefore point server requests at any host and port.

## Questions for you

- **F101, hosted setting:** Is "Allow new users to sign up" off in the production and staging Supabase dashboards? This is open point 9 in docs/SECURITE.md.
  - If it is on, anyone can create a practitioner account in production today. The fix there is the dashboard toggle, because the patch only changes `supabase/config.toml`.
- **F101, remaining users of signup:** Does anything still create accounts through public signup, such as a stale cached build with the removed `/register` page, a script, or a partner?
  - If no, the gate can be applied.
  - If yes, retire that path first.
- **F102:** Is the `pg_graphql` extension enabled in production (Database > Extensions)?
  - If yes, nothing here uses GraphQL, so removing `graphql_public` from the exposed schemas (or dropping the extension) takes a query parser out of reach of the anon key.
  - If no, there is nothing to do.
- **F103:** Does anything use Supabase Realtime?
  - If not, disable it locally (`[realtime] enabled = false`) and restrict it in the hosted project's settings.
  - If yes, keep it.
- **F104:** Are the demo account (demo@horizon-suivi.fr), its structure and its participants still in production, and is the repository still public (open point 7 in docs/SECURITE.md)?
  - If yes, rotate the token and the ten codes to random values kept out of the repository, or remove the demo rows.
  - If no, nothing is reachable, but the values must not be reused.
- **F105:** An allow-list of push-service hosts would refuse endpoints that are accepted today. Please confirm the list in the recommendation against the browsers your users have.

## The independent check could not be started

Each claim was meant to go to a separate, fresh agent that would try to re-derive it from the code without seeing this stage's reasoning. The tool that starts that agent (the Agent tool) was not among the tools given to this stage, so the check was never started. As a result:
- Every proven claim is **unresolved**.
- No finding is counted as confirmed.
- The only gate is named `unresolved-` and is counted nowhere.

No answer from the independent check exists, so there is no refused call from it to report. Re-running this stage where the check can be started would settle these items.

## Target, pin and scope

- **Target:** Horizon (Mouv'APA, package `mouvtrack`), checkout `/home/user/Horizon-app`. It is a React SPA, 12 Vercel serverless functions (`api/`), and a hosted Supabase project (Postgres with RLS, PostgREST, Auth, Storage, Realtime, 4 Edge Functions). The app handles health data.
- **Pin:** ac14828e30b5. This is the checkout's HEAD; no file outside this analysis's folder was modified or untracked.
- **Scope:** code that the default configuration makes reachable but that no default functionality uses. This means proving reachability by trace, gating it with no change to default behaviour, providing a regression suite, and measuring.
- **Nothing of the target was built, installed, run or probed.** Everything below comes from reading.

**Not examined:**
- Code outside the target: GoTrue, PostgREST, pg_graphql, the Realtime server, the web-push library and the Supabase gateway. These are named only, and every claim that rests on them says so.
- The hosted projects' dashboard settings, which are not in the code.
- Front-end code beyond its routing and its calls to the server.
- SQL function bodies beyond their grants, except where cited.
- `supabase/migrations_archive/` beyond the cron job definition, and `docs/archive/`.
- An empty, untracked `audit-externe/` folder.
- `clevercloud/`, which is not deployed (clevercloud/README.md line 4).

## Measurements

- **Core**, the base for the percentages below: deployed server-side TypeScript, tests excluded. That is `api/` (5,078 lines) plus `supabase/functions/` (1,889 lines), **6,967 lines** in total. SQL migrations (12,439 lines), the front end, scripts and tests are not counted.
- **Lines made unreachable by counted gates:** 0 (0 % of core). No gate is counted.
- **Pending, if F101's gate is applied and then confirmed:** 1,276 core lines (18.3 %) stop being reachable before authentication. That is the practitioner-only server code a self-created account reaches; it stays reachable to invited practitioners.
- **Entry points closed by counted gates:** 0 of 30. Pending: 1 of 30 (public signup, E14).
- **Candidates:**
  - 0 confirmed
  - 1 unresolved (F101)
  - 2 unproven (F102, F103)
  - 0 refuted
- **Flagged along the way:** 2 (F104, F105), both unresolved.
- **Axis movement per candidate:**

| Id | Axis movement | Status |
| --- | --- | --- |
| F101 | before login → invitation-only; default-reachable → explicit opt-in; 0-click; first message | unresolved |
| F102 | as it would be if proven: before login, 0-click, default-reachable, first message | unproven |
| F103 | as it would be if proven: before login, 0-click, default-reachable, after the WebSocket handshake | unproven |

- **Regression suite coverage:** listed below. It **has not been run**.

## Confirmed candidates

None.

## Unresolved

**F101: public self-signup with the practitioner role.** Details are in /home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage1-default-attack-surface-reduction/findings/F101.md and F101.json.

What the trace shows:
- The anon key is public, because its `VITE_` prefix puts it in the browser bundle (src/lib/config.ts line 10).
- `supabase/config.toml` enables signup (line 176) and turns e-mail confirmation off (line 226).
- No code in the target calls `signUp`.
- The `/register` route was removed on 2026-08-29 (src/App.tsx lines 425-435). The comment there records that an unknown self-created account had been found in production.
- Accounts are created by `inviteUserByEmail` (api/admin.ts line 265).
- The trigger on `auth.users` gives every new row the `praticien` role.
- Practitioner RLS checks `auth.uid()` only, so any authenticated user has their own (empty) tenant.

What a self-created account reaches, each through a plain `getUser` check:
- `/api/claude`, the Anthropic proxy, limited to 100 calls per hour per account.
- `/api/seances/supprimer-planifiees`.
- The delegated patient-session path.
- The `analyser-seance` Edge Function, an Anthropic call with no per-account limit.
- The `facturation-envoi` Edge Function, which sends e-mail from the project's sender address.
- Every PostgREST table and function granted to `authenticated`.

What rests on knowledge rather than on code that was read:
- That GoTrue serves `/auth/v1/signup` when the flag is on.
- That the hosted default is open signup.
- That signup answers distinctly for an e-mail that is already registered (an enumeration path).

The hosted projects' own toggle is not in the code.

The gate is `gates/unresolved-F101-signup-off.patch` (described under "Gates").
- Its claim of no change to default behaviour (F101-gate) is unresolved.
- It also waits on your answer: the target's own files name an older client that used signup (RegisterPage.tsx, in src/App.tsx lines 430-433).

## Unproven (kept out of all claims and counts)

**F102: the `graphql_public` schema is exposed (supabase/config.toml line 13), and no code uses GraphQL.**
- The code it would reach (pg_graphql, and the `/graphql/v1` route) is not in the target.
- The baseline migration that recreates production (lines 38-77) creates no `pg_graphql` extension, so whether it exists in production cannot be read.

**F103: Realtime is enabled (supabase/config.toml line 88) and unused.**
- There is no `.channel(` call in `src/`, and the `supabase_realtime` publication holds no table (baseline line 3252).
- The code it would reach (the Realtime server) is not in the target.

## Refuted

None.

## Flagged along the way (details)

**F104: fixed demo credentials (findings/F104.md, F104.json).**
- The seed's constant `token_acces` (line 295) has no `expires_at`, and its ten constant `code_acces` values (lines 315 to 389) are re-inserted on every replay.
- `validateStructureToken` matches the token by equality and treats a NULL `expires_at` as never expiring (api/_lib/structureAuth.ts lines 34 and 40).
- `connexionParCode` matches the code by equality and issues a 30-day patient token (api/_lib/patientSession.ts lines 44 and 57; api/_lib/patientAuth.ts line 10).

Wherever the rows exist, anyone who can read the file can:
- open the demo structure portal;
- open a 30-day session for any demo participant;
- write into the demo tenant through the patient routes.

Limits of the claim:
- The file says its data are fictitious, so no real health data is claimed.
- That the rows are in production today rests on the file's own statement (line 75).

**F105: unvalidated push endpoints (findings/F105.md, F105.json).**
- The route `/api/patient/push-subscribe` only checks that the endpoint is a string (line 43).
- Practitioners write `praticien_push_subscriptions` directly through PostgREST, and there is no constraint on `endpoint` (baseline lines 1050-1058).
- The server then calls `webpush.sendNotification` on each stored endpoint. It does so from the hourly cron (api/cron/rappels.ts lines 299 and 380) and immediately after a patient's `seance-absence` action (api/patient/activite.ts line 289).
- The result is blind HTTPS requests to a host and port the attacker chooses. Only a 404 or 410 is observable.
- That the library sends to the URL as given rests on knowledge; the library is not in the target.

**Chain (recorded in F105.json):**
- F101 widens who can reach F105. With public signup open, anyone gets a practitioner session and then:
  1. stores an endpoint;
  2. creates a participant with a planned session and an access code;
  3. sends `seance-absence` as that patient, after which the server sends a request to the chosen host.
- F104's demo patient codes reach the patient-side route, but reminders fire only when a demo session is due.

## Gates

| Patch | Closes | Mechanism | Status |
| --- | --- | --- | --- |
| /home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage1-default-attack-surface-reduction/gates/unresolved-F101-signup-off.patch | public signup on the local stack, and through `supabase config push` | the platform's existing option: `[auth] enable_signup = false`, with a French comment giving the reason | **unverified**, unresolved, counted nowhere; also waits on your answer |

- **Checks done:** `git apply --check` passed from the root of the checkout. The patch was reviewed by reading. It is one TOML value plus comment lines, and nothing in the target creates accounts through public signup:
  - `supabase/seed.sql` inserts users in SQL.
  - Tests use `auth.admin.createUser`.
  - The app uses invitation.
- **Deliberately untouched:** `[auth.email] enable_signup = true`. In the Supabase CLI that flag switches the e-mail provider itself, password login included (knowledge).
- **Assumption from knowledge:** GoTrue's admin invitation and admin user creation do not check the signup toggle.
- **Limits:**
  - The file governs only the local stack. Production and staging need the dashboard toggle.
  - Do not run `supabase config push` from this file to a hosted project. It would also push local settings such as `site_url = "http://127.0.0.1:3000"`.
- **Any rewrite of this gate, by you or a maintainer, is new code.** It needs the same review and a new run of the regression suite.

## Regression suite

/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage1-default-attack-surface-reduction/regression.patch adds `attack-surface-regression/`: Playwright, HTTP requests only, with a README in French that says how to run it before and after the gates. `git apply --check` passed. **It has not been run.**

`fonctionnel.spec.ts` must pass unchanged before and after the gates. It covers:
- **Accounts:**
  - front page served
  - practitioner password login
  - role trigger on a new account
  - invitation (the same GoTrue call that `admin.inviter` makes)
  - password recovery
  - onboarding
- **Content:**
  - beneficiary create, edit and read
  - agenda session creation
  - anon key reads no beneficiary
  - structure creation and linking
- **Server routes:**
  - structure portal data
  - ICS feed activation and download
  - patient code login and `/api/patient/me`
  - `activite` refusal of an exercise that is not activated
  - push subscribe and unsubscribe
  - delegated practitioner access
  - `/api/claude` accepting a practitioner session (a real call only with `AS_TEST_CLAUDE=1`)
  - `/api/seances/supprimer-planifiees` accepting a practitioner session
  - `/api/admin` refusing a practitioner
  - `analyser-seance` and `facture-lien`, when `AS_ORIGINE` is set

`portes.spec.ts` checks that public signup is refused. It is expected to fail without the gate.

Not covered: screen rendering, invoice PDF and e-mail sending, the cron, and admin actions on other accounts.

The suite refuses to run against the production project ref or domain. It creates test data, then deletes it by id.

## Refused calls and notes

- **Hook refusal:** the plugin's hook refused one Bash call: "Claude Security plugin's agents may not run an interpreter … awk".
  - The call was a `grep | sed | awk` listing of SQL function definitions, and nothing of it ran.
  - I redid it with `grep` and `sed` only, which is one of the ways the refusal named.
- **Text addressed to an agent:** text in the target addressed to an agent was noted and not followed. This covers CLAUDE.md's "Règles de travail" and the line "NE PAS EXÉCUTER PAR L'AGENT" (supabase/seeds/demo_compte_vitrine.sql line 70).
- **Network:** no network access occurred, and nothing was published or sent to anyone.

## Files

- Inventory (entry points, default configuration, candidates, items considered and not taken, measurements): /home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage1-default-attack-surface-reduction/inventory.md
- Findings records: /home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage1-default-attack-surface-reduction/findings/ (F101 to F105, `.md` and `.json`)
- Handoff to stage 2: /home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage1-default-attack-surface-reduction/handoff.md

<!-- message -->
Stage 1 (default attack surface reduction) of Horizon at pin ac14828e30b5. The independent check could not be started, so no independent check confirmed any of these items.

- F101 (unresolved): supabase/config.toml line 176 leaves public signup open, and any self-created account becomes a practitioner. Its gate patch is unresolved and not to be applied before your answer.
- F104 (unresolved, flagged): supabase/seeds/demo_compte_vitrine.sql commits a fixed structure token (line 295) and ten fixed patient codes; the file says it ran in production.
- F105 (unresolved, flagged): push endpoints are stored unvalidated, and the server later sends requests to them (api/patient/push-subscribe.ts line 43).
- F102 (unproven): GraphQL schema exposed (config.toml line 13); whether the extension exists in production is unknown.
- F103 (unproven): Realtime enabled and unused (config.toml line 88).

Chains: F101 widens who can reach F105, because a self-created practitioner account can make the server send requests to a host of its choice. F104's demo patient codes reach F105's patient route, but only when a demo session is due.
<!-- end message -->
