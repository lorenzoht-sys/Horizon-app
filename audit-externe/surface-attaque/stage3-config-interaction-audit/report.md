# Stage 3 report: configuration interaction audit

## Flagged immediately

- **F303: likely vulnerability in the deployed setup. No setting needs to change for it to work, and no independent check confirmed it.** `supabase/migrations/20261006100300_facturation_inalterabilite.sql:87-89` exempts `pdf_path` from the immutability check on issued invoices. With the table-level UPDATE grant at `supabase/migrations/20261006100100_facturation_tables.sql:174`, this means a practitioner can point one of their own invoices at another practitioner's PDF. Two places then sign a download URL for that path with the service key: `api/_lib/facturesPatient.ts:96`, reached through `/api/patient/activite` with `type: facture-pdf`, and `supabase/functions/facture-lien/index.ts:80-81`. The result is a working link to the other practitioner's invoice. Treat the details as sensitive. Any reporting, including coordinated disclosure, is yours to decide; nothing was sent to anyone.

## Questions for you

- F304: Is "Confirm email" turned on in the Supabase Auth settings for production and staging? If it is on, F304 does not apply there. If it is off, a stolen session may be able to change an account's e-mail address without either confirmation message. In that case, turn confirmations on, or check how your Supabase Auth version handles e-mail changes before you rely on "Secure email change".

## Target, pin and scope

- Target: Horizon (package `mouvtrack`), checkout `/home/user/Horizon-app`, pin `ac14828e30b5` (HEAD `ac14828e30b58d4497d5501797b0a2f53b6a17ab`). At the start, the change listing showed no modified, deleted, untracked or staged files. Every claim is relative to this pin.
- This stage looked for combinations of two or more runtime settings that together switch off or bypass a security check, or that the program accepts even though its code needs them kept apart. A single setting that is misconfigured on its own is outside this scope.
- The runtime configuration covered:
  - environment variables of the Vercel Functions in `api/`
  - secrets of the four Supabase Edge Functions in `supabase/functions/`
  - values read from the database at run time: two Vault entries used by the invoice-PDF trigger, and the URL and secret of the pg_cron job
  - `supabase/config.toml` (112 keys)
  - `vercel.json` (9 rules)
  - the Clever Cloud migration variant: the Node server in `clevercloud/serveur/` and the PostgREST variables in `clevercloud/postgrest/`
- The Clever Cloud variant is described as not active (`clevercloud/README.md:4`). It is covered because it is in the checkout and has its own settings parser, but it is ranked below the deployed Vercel and Supabase setup.
- Stage 2's handoff carried the same pin, so its leads were used, and each was checked against the code first. All of them held as described (inventory.md, section 12). The handoff's role-trigger and self-signup lead is stage 2's F206. This stage did not re-prove F206; it appears here only as a link in a chain.

## What was not examined

- How Supabase Auth, PostgREST, Supabase Storage, the Supabase gateway and the Vercel and Clever Cloud platforms behave internally; their code is not in the target. Any joint effect of settings that only those servers read rests on general knowledge of them. That is why F304 is unproven.
- Settings that live only in hosted dashboards: production Auth values, redirect allow-lists, SMTP, Vercel deployment protection.
- Build-time configuration (the `VITE_*` variables and `VITE_VERCEL_ENV`, `clevercloud/Dockerfile.app:17-22`). It is recorded but out of scope.
- Test, CI and script variables (`e2e/`, `tests/`, `scripts/`, `.github/`, `clevercloud/scripts/`).
- Settings stored as ordinary data and changed by users, such as per-practitioner and per-beneficiary visibility switches and reminder preferences, and the session values set inside database functions. The method only catches these where they reach a guard; that residue is described in inventory.md, section 13.
- `src/` beyond its configuration reads; migrations and Edge Function helpers other than the ones cited (inventory.md, section 16).

## Built or run

Nothing in the target was built, installed, run or probed. Files were read as text only. The only git commands were the change listing at the start and `git apply --check --verbose` on the two fix patches. There was no network access.

## Measurements

- Settings inventoried, taken from the code that reads them rather than from documentation: 173.
  - 41 are read by the target's own code: 11 Vercel environment variables, 5 further Edge Function secrets, 4 values held in the database, 21 Clever Cloud variables.
  - 112 keys in `supabase/config.toml`, 9 rules in `vercel.json`, 11 PostgREST variables.
- Security-relevant: 96 (24 of the 41, 57 of the 112, 7 of the 9, 8 of the 11). The other 77 are excluded, each with a stated reason. Six build-time variables are recorded and out of scope.
- Enforcement points (places where a security check actually runs): 35 found.
  - 30 have their check in the target's code and were analyzed: 26 depend on settings, and each of those has its check written out as a truth table over the settings; 4 depend on none.
  - 5 have their check inside servers outside the target. Only the target's dependency on them was recorded.
- Connections between settings made by the code: 33. Of these, 19 are pairs, 12 are triples, one has four terms and one has five. Seven rest wholly or partly on servers outside the target.
- Known combinations recorded as covered: 23. Each is rejected by the code, warned about at start, or documented, so none is a finding.
- Requirements the code imposes on combinations: 8. Two of them are accepted by the program with no error, warning or documentation (F301 and F302). Both are class 1, meaning a security check is switched off or bypassed. There are no class 2 gaps.
- Mismatches between documentation and code: 10.
- Confirmed findings: 0 in class 1 and 0 in class 2.
- Not confirmed and not counted:
  - unresolved: F301 and F302 (class 1, each needing two settings), and F303 (flagged along the way)
  - unproven: F304
  - refuted: none
- Fix patches written: 2. Both pass `git apply --check --verbose` from the checkout root, alone and together (exit 0, no skipped patch).
- Ranking by how exposed the mechanism is and how far from the default setup:
  1. F303: deployed, no setting changed.
  2. F302: practitioner data, in the planned setup of a variant not yet live.
  3. F301: limited disclosure, needs one extra variable on that variant.

All inventories, maps and tables behind these numbers are in `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/inventory.md`.

## Confirmed findings

None. No tool for starting the independent check was offered to this stage, so none of the findings below could be checked, and the counts list none as confirmed.

## Unresolved findings (not counted)

### F301: Clever Cloud server, a preset VERCEL_ENV overrides APP_ENV=production

- Record: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/findings/F301.md` and `F301.json`.
- Class 1. Pattern: one internal value can be set from two sources and one silently wins.
- Settings: `APP_ENV=production` together with `VERCEL_ENV` already set to any non-empty value other than `production`. Both are variables of the Clever Cloud application. Neither one alone causes the effect. Relative to a production setup, this needs one added variable.
- Code: `clevercloud/serveur/serveur.mjs:50` derives `VERCEL_ENV` from `APP_ENV` only when `VERCEL_ENV` is unset. A preset value is kept, and nothing warns. `api/patient/retour-seance.ts:106` then appends the PostgreSQL error code and message to the HTTP 500 response sent to the patient's browser.
- Effect: the masking of error details in production does not run.
- Accepted silently: the test at `clevercloud/serveur/serveur.test.mjs:97-105` covers only an unset `VERCEL_ENV`, and `clevercloud/README.md:108` does not describe a preset value winning.
- Rests on general knowledge rather than code in the target: that Clever Cloud passes its variables into the process, and that an operator could carry `VERCEL_ENV` over from Vercel.
- Stage agent's own rating: LOW. No independent rating exists.
- Proposed fix, unverified: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/fixes/unresolved-F301-vercel-env-contradiction.patch`. At start, it refuses a `VERCEL_ENV` that contradicts `APP_ENV` and always writes the derived value. It also adds a test.
  - **Compatibility break:** a deployment that sets a contradicting `VERCEL_ENV` will no longer start.
  - Configurations with `VERCEL_ENV` unset, empty or matching behave as before.

### F302: Clever Cloud server, POSTGREST_URL plus Cellar bypasses the Storage folder rule for invoice PDFs

- Record: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/findings/F302.md` and `F302.json`.
- Class 1. Pattern: a setting opens a second path to the same files without the check that guards the first path.
- Settings: `POSTGREST_URL` set, and the Cellar add-on configured (`CELLAR_ADDON_HOST`, `CELLAR_ADDON_KEY_ID`, `CELLAR_ADDON_KEY_SECRET`, which the code treats as one setting). Both are needed (`clevercloud/serveur/serveur.mjs:166`), and together they are the planned go-live setup (`clevercloud/README.md:78`).
- Code: `servirFacture` (`clevercloud/serveur/relais.mjs:80-89`) lets a download through if any `factures` row visible to the caller has `pdf_path` equal to the requested key. It then reads the file from Cellar with the server's own keys.
- What it replaces: the Storage rule at `supabase/migrations/20261010100000_facturation_pdf_stockage.sql:31-38` requires the first folder of the path to be the caller's own id, or the admin role.
- Why the replacement is weaker: a practitioner can write `pdf_path` on their own invoices (see F303).
- Accepted silently: only the Cellar keys are validated (`clevercloud/serveur/stockageS3.mjs:90-92`). The README describes the check without saying that it is weaker than the rule it replaces.
- Stage agent's own rating: LOW. No independent rating exists.
- Proposed fix, unverified: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/fixes/unresolved-F302-facture-dossier-praticien.patch`.
  - It adds `praticien_id = <first path segment>` to the check, which reproduces the Storage folder rule.
  - It updates the test's fake PostgREST and adds a test.
  - Legitimate requests are unchanged. It is not a compatibility break.
  - It does not fix F303, which needs its own fix.

## Flagged along the way (not counted)

### F303: rewritable pdf_path lets a practitioner obtain another practitioner's invoice PDF

- Record: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/findings/F303.md` and `F303.json`.
- Outcome: unresolved, because no independent check could be started. It is not a combination of settings: it works in the deployed setup with no setting changed. No patch carries its id, as the rules require for items flagged along the way.

**Where it is, by file and line:**

- `supabase/migrations/20261006100100_facturation_tables.sql:174` gives `authenticated` UPDATE on the whole `factures` table.
- The `factures_praticien` policy (`supabase/migrations/20261006100100_facturation_tables.sql:135-137`, altered at `supabase/migrations/20261106100000_facturation_appartenance.sql:119-124`) limits updates to the caller's own rows. It does not constrain `pdf_path`.
- `supabase/migrations/20261006100300_facturation_inalterabilite.sql:87-89` lets `pdf_path` change on issued invoices. Draft invoices can change freely (`:69-75`). No other trigger on `factures` constrains an update that touches only `pdf_path`.
- `api/_lib/facturesPatient.ts:93-98` signs the row's `pdf_path` with the service key for 60 seconds.
- `supabase/functions/facture-lien/index.ts:80-81` does the same for the public link page.

**How it works:**

- A practitioner sets `pdf_path` on one of their own issued invoices to `<other practitioner's UUID>/<YYYY-NNNN>.pdf`. PDF keys follow `supabase/functions/facturation-pdf/index.ts:147`, and invoice numbers are sequential per practitioner (`supabase/migrations/20261006100200_facturation_numerotation.sql:41`).
- Route 1: the practitioner opens a delegated patient session for one of their own beneficiaries (`api/_lib/patientSession.ts:65-97`). They then request `facture-pdf` for that invoice from `/api/patient/activite` (`api/patient/activite.ts:308-316`).
- Route 2: the practitioner sends the invoice to an address they control and opens the e-mailed link.
- Either way, the signed URL serves the other practitioner's PDF. It contains names and addresses of payers and beneficiaries, amounts and session dates.

**Hurdles:**

- a practitioner account
- one of the attacker's own invoices that has been issued
- the victim practitioner's UUID. `praticiens` is readable only by its owner (`supabase/migrations/20260528000000_baseline_schema_prod.sql:3097`); where else the UUID might appear was not traced.

**Rests on general knowledge rather than code in the target:** that a service-key Storage client signs any object regardless of Storage policies, and how PostgREST handles PATCH under row-level security.

**Stage agent's own rating:** MEDIUM. No independent rating exists.

**Suggested fix (no patch, as the rules require for this kind of item):** either forbid changes to `pdf_path` by anyone but `service_role`, or have the readers build the key as `<praticien_id>/<numero>.pdf` instead of reading `pdf_path`.

## Unproven (not counted)

### F304: enable_confirmations = false may cancel double_confirm_changes = true

- Record: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/findings/F304.md` and `F304.json`.
- Settings: `supabase/config.toml:224` and `:226`.
- What blocked the proof: the code that connects the two settings is in the Supabase Auth server, which is not in the target, so the effect rests on general knowledge only.
- It was not sent to the independent check, because only proven findings go there.
- Your question about it is listed at the top of this report.

## Refuted

None.

## Chains

- Stage 2's F206 (self-signup open with no e-mail confirmation in `supabase/config.toml:176`, `:221`, `:226`; unresolved in stage 2) widens who can reach F303. Instead of existing practitioners only, it becomes anyone who creates an account, if production Auth matches the repository. The victim's UUID is still needed. This is recorded in F303's record.
- F303 opens the way to F302. The Clever Cloud invoice route trusts `pdf_path`, which F303 shows a practitioner can rewrite. This applies only once `POSTGREST_URL` and Cellar are both set. This is recorded in F302's record.

## Mismatches between documentation and code (details in inventory.md, section 4)

- D-01: `APP_URL` (`api/admin.ts:310`) is missing from `.env.example` and `docs/`. It appears only at `clevercloud/README.md:111`.
- D-02: `docs/archive/RAPPORT_SECURISATION.md:88` asks for a `PATIENT_SESSION_SECRET` of at least 32 characters. The code checks only that it is present (`api/_lib/patientAuth.ts:22-23`). `.env.example:25` and `.env.example:36` give `PATIENT_SESSION_SECRET` and `CRON_SECRET` the same placeholder value, and the code would accept it.
- D-03: `clevercloud/README.md:81` says the routes read `SUPABASE_URL`, but they read `VITE_SUPABASE_URL` (`api/_lib/patientAuth.ts:13`). `README.md:110` maps that variable to the PostgREST address, which would make the routes fail. This is a functional problem, not a security one.
- D-04: `clevercloud/README.md:108` lists only production and staging as `APP_ENV` values, but the code also accepts development (`clevercloud/serveur/serveur.mjs:47`).
- D-05: `clevercloud/serveur/serveur.mjs:39` says several routes mask error details, but only `api/patient/retour-seance.ts:106` does.
- D-06: `clevercloud/README.md:76` says three Edge Functions, but four are loaded.
- D-07: options no document names: `SERVIR_FRONT`, `DOSSIER_API`, `DOSSIER_STATIQUE`, `DOSSIER_FONCTIONS`, `STOCKAGE_S3_REGION`, `STOCKAGE_S3_SCHEMA`, `INSTANCE_NUMBER`.
- D-08: `NODE_ENV` is set (`clevercloud/Dockerfile.app:39`) but never read by the target's code.
- D-09: `ARG VITE_VERCEL_ENV` (`clevercloud/Dockerfile.app:22`) is overridden by `vite.config.ts:14`. This is build-time.
- D-10: `clevercloud/README.md:78` does not say that the invoice route's check is weaker than the Storage rule it replaces (F302).

## Single settings considered and not flagged

These are single settings, not combinations. Each value names its own effect, so none is flagged:

- `STOCKAGE_S3_SCHEMA=http` (`clevercloud/serveur/stockageS3.mjs:99`) would send PDFs in clear. It is undocumented (D-07).
- A short or reused `PATIENT_SESSION_SECRET` (D-02).
- An untrusted origin in `ORIGINES_AUTORISEES`.

## Tool notes

- The Read tool declined to show `clevercloud/Dockerfile.app`, reporting it as binary. It was then read as text with `grep -n -a ''`, which took a second route to a file that one tool had declined. The file is UTF-8 text.
- No tool for starting the independent check was available, which is why F301, F302 and F303 are unresolved.
- No permission prompt or classifier refused any call.

## Files

- Inventory: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/inventory.md`
- Records: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/findings/` (F301 to F304, `.md` and `.json` for each)
- Fixes: `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/fixes/unresolved-F301-vercel-env-contradiction.patch`, `/home/user/Horizon-app/CLAUDE-SECURITY-20261209-161336/stage3-config-interaction-audit/fixes/unresolved-F302-facture-dossier-praticien.patch`
- This is the last stage, so it writes no handoff.

<!-- message -->
Configuration interaction audit of Horizon at ac14828e30b5. No independent check confirmed any item below: none could be started.

- F303, flagged: a practitioner can rewrite pdf_path on their own invoice and get a signed download link for another practitioner's invoice PDF, in the deployed setup. Treat as sensitive; reporting is yours.
- F302, unresolved: on the Clever Cloud variant, POSTGREST_URL with Cellar serves invoice PDFs through a check weaker than the Storage folder rule.
- F301, unresolved: on the Clever Cloud variant, a preset VERCEL_ENV overrides APP_ENV=production and sends database error details to patients' browsers.
- F304, unproven: Auth's enable_confirmations=false may cancel double_confirm_changes=true.

Chains:
- Stage 2's F206 (open self-signup) widens who can reach F303 to anyone who creates an account.
- F303 opens the way to F302.
<!-- end message -->
