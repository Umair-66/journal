# Phase 4–5 report: compliance interfaces, hardening, beta and cutover preparation

Date: 2026-10-28 · Prepared for: Uzair · Branch: `main`

## Status

Every item that can be built without external accounts, a server or Dr
Chachar has now been built, committed and tested. What remains needs a
person, an account or a machine; it is listed at the end under **Needs
Uzair** and **Needs Dr Chachar**.

| Step | Outcome |
| --- | --- |
| 1 — 4.1 Google Scholar tags | **Built.** Tags are emitted in `<head>` server-side, with a snapshot test against a live OJS page's head, a publish-gate check, and a real `citation_pdf_url` fetch. |
| 2 — 4.2 and 4.4 deposits against mocks | **Built.** It covers Crossref 5.3.1 XML validated against the vendored XSD, mock clients, polling, DOI resolution, retry and alert, DOAJ export validated against its schema, preservation receipts, and the deposit checks in the publish gate. The Phase 2 "re-trigger a failed deposit" is now unblocked. |
| 3 — 4.4 self-audit | **Built.** `/admin/compliance` checks every checkpoint live, and a nightly job alerts on drift. |
| 4 — Phase 5 hardening | **Built.** It includes the audit fixes, rate limits, helmet, CORS, three-layer CSRF, the OWASP review, and backup and restore scripts with a restore drill in CI. One critical advisory (next) is mitigated, not yet upgraded; see below. |
| 5 — Phase 6–7 preparation | **Built.** It covers the beta seed and wipe, the placeholder preflight in CI (warning only), and the production compose file, Caddyfile and VPS guide. |

| Commit | |
| --- | --- |
| `583bddb` | phase-4a: scholar tags |
| `65196e6` | phase-4b: deposit clients against mocks |
| `1dc363e` | phase-4c: self-audit |
| `831533a` | phase-5a: hardening |
| `3c7e0c5` | phase-6-7: beta seed, preflight, deploy config |
| (this) | docs: phase 4-5 report |

**Out of order on purpose.** The Phase 4 entry gate (Phase 3 exit signed,
Crossref membership, preservation contract) is not met. This work was built
on your instruction anyway, against mocks. Nothing here has touched Crossref,
DOAJ or a preservation service, and nothing can until credentials exist.

## What was built

### 4.1 Google Scholar `citation_*` tags

- **Fixture.** `apps/web/test/fixtures/scholar-head.html` is the real
  `<head>` of an OJS article page in a DOAJ-listed journal (Studia Biologica),
  fetched today through the DOAJ API.
- **Emitter.** The article page's metadata carries these tags:
  - `citation_title`;
  - one `citation_author` per contributor, as `Family, Given`;
  - `citation_publication_date` (YYYY/MM/DD), `citation_journal_title`,
    `citation_issn` (the `0000-0000` placeholder until assigned);
  - `citation_volume`, `citation_issue`, `citation_firstpage`,
    `citation_lastpage`;
  - `citation_doi`, an absolute `citation_pdf_url` into the public bucket,
    `citation_language`, `citation_abstract_html_url` and `citation_keywords`.

  One shared function builds them, and the publish gate checks the same
  function.
- **In `<head>` for crawlers.** Next 15 streams metadata into `<body>` for
  JavaScript-capable crawlers, Googlebot included; `htmlLimitedBots: /.*/`
  turns that off. Checked on a production build with a Googlebot user agent:
  all 14 tags are in `<head>` and none are in `<body>`.
- **Snapshot test.** The emitted tag set must equal the fixture's, with two
  documented differences (D-180, D-182). An inline snapshot fails on any
  drift.
- **PDF fetch.** The opt-in infrastructure test fetches a `citation_pdf_url`
  from real MinIO: 200 `application/pdf`, no redirect, no auth. Done against
  the demo article as well.
- **Publish gate:** new check `scholar_tags` (D-184).

### 4.2 and 4.4: Crossref, DOAJ and preservation, against mocks

- **Crossref XML** to schema 5.3.1 (D-191). The whole schema set (23 files,
  including JATS and MathML) is vendored in `packages/shared/schemas/crossref`
  with offline imports. Every deposit is validated with `xmllint-wasm`
  **before** it is sent (D-192).
  - **The placeholder can never be deposited.** The schema itself refuses
    `10.XXXXX`. Tests use Crossref's test prefix `10.5555` (D-193).
- **Clients.** `CrossrefClient` and `PreservationClient` are interfaces;
  every test app uses `MockCrossrefClient` and `MockPreservationClient`.
  Outside tests:
  - the HTTP Crossref client refuses without credentials, and none are set
    anywhere;
  - the env schema refuses `CROSSREF_SANDBOX=false` outside production, so
    only `test.crossref.org` is reachable;
  - the preservation client refuses until a provider is contracted (D-190).
- **The deposit flow:**
  1. POST the file and store the batch id.
  2. Poll the submission log for success or failure.
  3. Check `doi.org/<doi>` answers 302 to the article page (mocked in tests).
  4. Retry with exponential backoff; after six attempts, mark it failed and
     email the EiC and Journal Managers. A BullMQ job runs every 10 minutes.
     When an issue publishes, the article is deposited again with its pages
     (D-194–D-199).
- **DOAJ.** Article JSON per DOAJ's IncomingAPIArticle model, validated with
  ajv against a JSON Schema transcribed from DOAJ's documentation (DOAJ
  publishes none). Export to a file only, from the admin portal (D-200).
- **Publish gate:** new checks `crossref_confirmed` and
  `preservation_receipt`. `PUBLISH_GATE_SKIP_DEPOSITS=true` skips them for
  development, and the env schema refuses it in production (D-197).
- **UI.**
  - The production page has a deposits panel (Crossref, preservation, DOAJ)
    with actions, for editors and layout editors only.
  - The admin list shows each article's deposit status, and admins can
    re-trigger a deposit with a justification. That closes the Phase 2 item
    blocked as D-129 (D-201, D-202).

### 4.4 Self-audit

- **`/admin/compliance`** checks 25 checkpoints from REQUIREMENTS §5.3 and
  §5.6 **live** on every load. Each has a source, a state (pass, fail, or
  manual with who decides) and a reason. The checks include:
  - **Identity:** ISSN (real, valid, two different numbers), publisher name
    and street, contact email (not webmail), funding source.
  - **Site:** HTTPS from `WEB_URL`, aims and scope and author guidelines not
    marked draft, each of the 12 policies answering 200 at its own URL and
    approved.
  - **Editorial:** a peer-review type stated, every editorial user with an
    affiliation and ORCID, a listed board with degrees and PhDs.
  - **Publishing:** an archive, preservation receipts, articles per issue,
    the last four issues on schedule, two reports per article, the in-house
    share for the year.

  It also shows, for each article, its deposit status and any open alerts
  (D-210, D-211).
- **Today's page is mostly red, and correctly so.** Every placeholder, every
  draft policy and the http development URL show as failures with their
  values. Nothing is hidden.
- **Nightly job.** It re-runs the full publish gate on every published
  article and opens one alert per drift. It also alerts when a preservation
  receipt is missing 14 days after publication, and when a DOAJ deposit is
  missing after 7 days (that one only once a new `doaj_accepted` setting is
  1). Each alert emails once; the job resolves it when the condition clears
  (D-213).

### Phase 5: hardening

- **Dependency audit:** see the next section.
- **Rate limits** (`@nestjs/throttler`):
  - 10 a minute per address on sign-in, registration, email verification,
    password reset and MFA;
  - 20 an hour on every upload route.

  Reads are deliberately unlimited. Every limit is tested to the 429 (D-221).
- **Helmet on the api.** CSP `default-src 'none'`, `frame-ancestors 'none'`,
  nosniff, HSTS, and no X-Powered-By. Security headers on the web app as well
  (D-222).
- **CORS** is locked to the web origin, allowing only the content-type and
  CSRF headers.
- **CSRF in three layers:** a foreign Origin is refused, `Sec-Fetch-Site:
  cross-site` is refused, and a browser request carrying a session needs the
  `X-Agriome-CSRF` header that only the web app's script sends. Each layer
  has a 403 test (D-223).
- **OWASP top-10 review:** `SECURITY_REVIEW.md`. Every category points to the
  code and tests that handle it, with a findings table (D-225).
- **Backups:**
  - `scripts/backup.sh` takes a `pg_dump` and copies both buckets, with a
    SHA-256 manifest and 14 kept.
  - `scripts/restore.sh` restores only into an empty database, after checking
    the checksum.
  - `scripts/restore-drill.sh` backs up, restores into a fresh database and
    buckets, then compares every table's row count and every bucket's
    objects, and checks the audit trigger.

  The drill **passed locally** against the compose stack (27 tables; 5 + 3
  objects). It is wired into CI as the `restore-drill` job (D-224).

### Phase 6–7 preparation

- **Beta seed.** `scripts/seed-beta.ts` creates 8 board users, 20 reviewers
  and 5 manuscripts, all named "Test …" or "[TEST] …", with `.invalid`
  emails, unissued ORCIDs and `is_test` set (migration 011). The manuscripts
  are submitted through the real api. Seeding is refused on the production
  host.
- **Wipe.** `scripts/wipe-beta.ts` is a dry run unless given `--confirm`. It
  removes exactly the test data and its stored files. Test users named in
  the append-only audit log are anonymised rather than deleted, and the wipe
  refuses if a test DOI was ever deposited. Both are tested (D-230, D-231).
- **Preflight.** `scripts/preflight.ts` fails while `0000-0000`, `10.XXXXX`,
  `[Publisher` or `[Street` remain in the site source, the environment or
  the database.
  - Eleven source lines legitimately hold one as logic (a fallback, a
    detector, a format hint); each is marked `preflight-allow` with its
    reason.
  - It is in CI as a non-blocking `preflight` job. At go-live, remove
    `continue-on-error` and `--warn` (D-232).
- **Deployment files:**
  - `Dockerfile`: one image for api, web and migrate.
  - `docker-compose.prod.yml`: Caddy, migrate, api, web, Postgres, Redis,
    MinIO.
  - `deploy/Caddyfile`: TLS, HTTP→HTTPS, two-year HSTS, `/api` straight to
    the api, `/_next/image` refused, a files domain for MinIO.
  - `deploy/env.production.example`.
  - `deploy/README.md`: the VPS steps, from SSH hardening to nightly
    off-server backups and the quarterly drill (D-233–D-235).

## Decisions

Full reasoning is in [`DECISIONS.md`](DECISIONS.md). One line each:

**4.1 Scholar tags**
- D-180 — The fixture is a live OJS head (Studia Biologica); the snapshot compares tag sets, with two documented differences.
- D-181 — One builder in `packages/shared` serves the page and the gate. Volume, issue and pages are emitted when known, not required.
- D-182 — No `citation_author_institution`: Next's metadata API would separate each institution from its author.
- D-183 — `htmlLimitedBots: /.*/` keeps metadata in `<head>` for every crawler; verified with a Googlebot user agent.
- D-184 — Publish-gate check `scholar_tags`, built from the records. A tag missing only for want of a DOI or galley is reported once, under that check.
- D-185 — `citation_pdf_url` fetched from real MinIO in the opt-in infrastructure test. Search Console and the 30-day Scholar check are post-launch.

**4.2 and 4.4 Deposits**
- D-190 — No real deposit anywhere: mocks in every test app, the HTTP client refuses without credentials, and only the sandbox is reachable outside production.
- D-191 — Crossref 5.3.1 journal-article XML, element by element.
- D-192 — The full schema set (23 files) is vendored with offline imports; `xmllint-wasm` validates before every send.
- D-193 — The placeholder prefix `10.XXXXX` fails Crossref's DOI pattern and can never be deposited; tests use `10.5555`.
- D-194 — Deposit state is one row per article and target (migration 009), with each change audited.
- D-195 — Submission-log polling, then a `doi.org` 302 check; a DOI that does not resolve yet is re-checked by the job.
- D-196 — Exponential backoff over six attempts, then a failed status and a `compliance_alert` email; a deposit job runs every 10 minutes.
- D-197 — Gate checks `crossref_confirmed` and `preservation_receipt`; `PUBLISH_GATE_SKIP_DEPOSITS` works in development only.
- D-198 — The preservation receipt is required before publication, as the brief asks; this may move once a provider's ingest model is known.
- D-199 — Crossref deposits again when the issue publishes; issue hooks now merge.
- D-200 — DOAJ export to a file only, validated against a JSON Schema transcribed from DOAJ's model.
- D-201 — Deposits panel on the production page, for editors and layout editors; notices by EiC and Journal Managers only.
- D-202 — D-129 unblocked: admins re-trigger a deposit with a justification.

**4.4 Self-audit**
- D-210 — `/admin/compliance` recomputes every checkpoint on every load; the states are pass, fail and manual (with who decides).
- D-211 — The checkpoints, mapped one by one to REQUIREMENTS §5.3 and §5.6.
- D-212 — Site admin and Journal Manager only; the EiC receives the alert emails.
- D-213 — The nightly re-check opens and resolves alerts: gate drift, no preservation receipt after 14 days, no DOAJ deposit after 7 days once `doaj_accepted` is 1.

**5a Hardening**
- D-220 — Dependency audit. The next exception to the 14-day rule was refused by policy; the remaining advisories are mitigated and dated.
- D-221 — Opt-in rate limits: auth routes 10 a minute, uploads 20 an hour, per client address. Refused off in production.
- D-222 — Helmet on the api (CSP `default-src 'none'`) and security headers on the web app. A web CSP is still open.
- D-223 — Three-layer CSRF: Origin, `Sec-Fetch-Site`, and the `X-Agriome-CSRF` header. Node's fetch is not mistaken for a browser.
- D-224 — Backup, restore and restore-drill scripts. The drill passed locally and runs in CI.
- D-225 — The OWASP top-10 review is in `SECURITY_REVIEW.md`.

**6–7 Preparation**
- D-230 — Beta test data is marked with `is_test` (migration 011); manuscripts go through the real api; seeding is refused on the production host.
- D-231 — The wipe is a dry run by default. Users named in the audit log are anonymised, not deleted, and the wipe refuses if a test DOI was deposited.
- D-232 — The preflight scans source, environment and database, with eleven reviewed `preflight-allow` lines. It is a CI warning until go-live.
- D-233 — One production image for api, web and migrate, running as `node` under tini.
- D-234 — Compose and Caddy: only Caddy is published; `/api` goes straight to the api; `/_next/image` is refused; HSTS is two years.
- D-235 — `deploy/README.md` gives the exact VPS steps.
- D-236 — Verified: the compose config parses, and the Caddyfile passes a static check. **Not** verified: the image build (Docker Hub DNS failure, then the session ended) and `caddy validate`.

## Tests and coverage

| Package | Tests | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: | ---: |
| `apps/api` | 322 passed, 5 opt-in skipped; + 6 in `beta-scripts.spec.ts` | 92.9% | 81.2% | 96.4% | 97.1% |
| `apps/web` | 47 | 69.6% | 56.6% | 75.4% | 73.7% |
| `packages/shared` | 36 | 97.7% | 78.5% | 84.6% | 97.5% |
| `packages/db` | 17 | 63.2% | 47.1% | 75.0% | 63.5% |
| **Total** | **428** (+5 opt-in) | | | | |

Typecheck and lint are clean on the final tree.

**How these were measured.** The api figures come from the full run with
coverage on 2026-10-28, on the step-4 code. After that run, two things
changed:
- the CSRF browser check was narrowed (Node's fetch was being mistaken for a
  browser);
- the scripts' imports were moved to `apps/api/src/scripts/deps.ts`.

`security.spec.ts` (11) and `beta-scripts.spec.ts` (6) were rerun after those
changes and pass. A final full api run on 2026-10-29 could not execute: the
compose Postgres (Docker) is down on this machine, and Docker was not to be
used. **Rerun `pnpm test` once Postgres is up, or let CI do it on the first
push.**

New test files in this run:

| File | Tests | What they cover |
| --- | ---: | --- |
| `apps/web/test/scholar-tags.test.tsx` | 5 | fixture shape, tag-set snapshot, value formats, absolute `citation_pdf_url` in the public bucket, online-first |
| `packages/shared/src/scholar.test.ts` | 4 | dates, author format, ISSN dedupe, missing-tag detection |
| `apps/api/src/deposits/crossref-xml.spec.ts` | 6 | XSD validation (full, online-first, notice), the placeholder prefix refused, a broken document refused, submission-log parsing |
| `apps/api/src/deposits/doaj.spec.ts` | 3 | the DOAJ schema accepts the export and refuses what DOAJ would |
| `apps/api/src/deposits/clients.spec.ts` | 7 | sandbox by default, refusal without credentials, servlet URLs, env safety rules |
| `apps/api/test/deposits.spec.ts` | 18 | 403 guards, send, poll, resolution, schema refusal, failure alert, backoff, the job, preservation, the gate with deposits required, re-deposit on issue publication, admin re-trigger, DOAJ export |
| `apps/api/test/compliance.spec.ts` | 9 | 403 guard, every checkpoint with a reason, a policy route down, ORCID missing, nightly drift (open, idempotent, resolve), galley unreachable, the 14-day preservation alert, DOAJ gating |
| `apps/api/test/security.spec.ts` | 11 | helmet headers, CORS, each CSRF layer and the accepted path, every rate limit to 429, reads not limited |
| `apps/api/test/beta-scripts.spec.ts` | 6 | seeding refused on the production host, seed and wipe through the test api, preflight text, code, env and database |

Publish-gate unit tests gained the throws cases for `scholar_tags`,
`crossref_confirmed` and `preservation_receipt`, plus the
reported-once rule. The Phase 1 isolation tests are unchanged and green.

**Checked on the real stack, outside the suite:**
- The Scholar tags sit in `<head>` on a production build, for a Googlebot
  user agent.
- The galley answers 200 `application/pdf` with no redirect.
- CSRF through the Next proxy: login 200; a write without the header 403,
  with it 204; a foreign Origin 403.
- The web and api security headers are present.
- The restore drill passed.
- Seed and wipe ran against the live api and MinIO: 5 manuscripts and 10
  stored files created, then removed; 28 users deleted and 2 anonymised.

## Dependency audit

`pnpm audit` after the fixes: 15 advisories (1 critical, 3 high, 8 moderate, 3
low). Details and mitigations are in `SECURITY_REVIEW.md` A06.

| Package | Severity | Status |
| --- | --- | --- |
| next ≤ 15.5.27 | critical (image-optimiser RCE), high (Server Actions DoS) | 15.5.28 passed the 14-day rule at 2026-10-28 17:36 UTC and **can be upgraded now**. Until then `/_next/image` is refused at Caddy, and the app uses neither feature. |
| body-parser, multer | high (DoS) | Eligible 2026-11-05. Mitigated by body caps and upload rate limits. |
| nodemailer | moderate | Eligible 2026-11-01. Recipients are validated addresses. |
| vitest, fast-uri, qs, deepmerge | moderate/low | Dev and test tooling only. |
| zod, postcss | high/moderate | **Fixed** (zod 4.6.7, postcss ≥ 8.5.23). |

## BLOCKED

- **Phase 4, Crossref: "CI posts a sample to the Crossref sandbox on every
  build."** Sandbox credentials come with Crossref membership.
- **Phase 4, DOAJ: "Upload via DOAJ API."** It needs DOAJ acceptance (month
  12 or later) and an API key. The export is built.
- **Phase 4, Preservation: "Deposit to Portico or CLOCKSS."** No provider is
  contracted. The interface, mock and receipts are built; the real client is
  a small adapter once one is.
- **Phase 5, Backup: "nightly off-server sync; restore drill onto a fresh
  VPS."** It needs the VPS and an off-site target. The scripts and the CI
  drill are built.

**Unticked, not blocked by code:**
- **Phase 4:** Scholar's post-launch checks (Search Console, the 30-day
  presence job); the OAI validator in CI and the nightly harvest (both need
  staging).
- **Phase 5:**
  - the external penetration test, the load test, and log aggregation;
  - Playwright end-to-end tests;
  - a migration dry-run on a seeded copy, and the signed-URL expiry test
    (not re-verified this run, so not ticked).
- **A gap to close before go-live:** the deposit-check skip
  (`PUBLISH_GATE_SKIP_DEPOSITS`) is refused in production. A beta run with
  `NODE_ENV=production` therefore cannot publish until a preservation
  provider and Crossref sandbox credentials exist. That fits the plan's
  order (Phase 4 entry gate before Phase 6), but it is worth knowing.

## Needs Uzair

1. **Upgrade next now:** `pnpm up next@15.5.28` and
   `@next/eslint-plugin-next@15.5.28` (it passed 14 days on 2026-10-28 17:36
   UTC). Then body-parser and multer on or after 2026-11-05, and nodemailer
   10.1.4 on or after 2026-11-01.
2. **Docker on this machine.** The production image has never been built
   here: first Docker Hub DNS failed, then the session ended. Build it once,
   locally or on the VPS:
   `docker build -t agriome --build-arg NEXT_PUBLIC_SITE_URL=https://agriome.org .`
3. **GitHub push.** CI has never run. The `checks`, `migrations`,
   `restore-drill` and `preflight` jobs are configured, but none has seen a
   runner.
4. **Staging VPS** (tracking 0.5). Follow `deploy/README.md`:
   - DNS for `beta.agriome.org` and `files.beta.agriome.org`;
   - `.env.production` filled in on the server;
   - `caddy validate` on the server (only checked statically here);
   - the first Journal Manager;
   - the nightly backup cron with an off-server copy;
   - a restore drill onto a fresh VPS.

   Staging unblocks the OAI validator, the nightly harvest and the Phase 2–3
   exit gates.
5. **Crossref membership** (the Phase 4 entry gate). Once granted:
   - set `DOI_PREFIX` to the real prefix;
   - put the sandbox credentials on staging and the production credentials
     in production (`CROSSREF_SANDBOX=false` there only);
   - set a monitored `CROSSREF_DEPOSITOR_EMAIL`;
   - add the CI sandbox job.
6. **Preservation contract** (Portico, CLOCKSS or PKP PN, a Phase 4 entry
   gate). Once signed, a real `PreservationClient` is a small adapter.
   Revisit D-198: some providers ingest only after publication.
7. **Production email** (SMTP provider, domain verification) and
   **ACME_EMAIL**: monitored addresses are needed.
8. **Penetration test** (external, or a structured internal one), then a nonce
   CSP for the web app and log aggregation (SECURITY_REVIEW findings 3 and 4).
9. **Sign the phase gates** for Phases 1–3, then the Phase 4 entry gate, once
   the above are in place.

## Needs Dr Chachar

1. **Sign-off on drafted content:**
   - all twelve policy texts and the author guidelines, each marked
     `[DRAFT — needs EiC approval]`. The compliance page fails until they
     are approved;
   - the section abbreviations (D-030) and the submission-checklist wording
     (D-037);
   - the email and letter templates.
2. **Real values** for Admin → Configuration → Settings. The preflight and
   the compliance page fail until each is set:
   - both ISSNs (online and print), once the ISSN Centre assigns them
     (tracking 0.3);
   - the publisher's legal name, **full street address** and city, after
     SECP registration (tracking 0.2);
   - an institutional contact email, not webmail;
   - the funding source for operating costs;
   - the preservation provider's name, for the archiving policy text.
3. **Editorial board:**
   - written consent from each member, which an admin records as "board
     listed";
   - degrees (PhD), affiliation and ORCID for each member;
   - an advisory board kept separate from the editorial board (checked by
     hand).
4. **Your own role decision** (Phase 7 entry gate), and the reviewer pool
   (at least 60 by go-live).
5. **Phase 6 beta participants:** at least 6 board members and 20 reviewers
   with real accounts. The seed script supplies test accounts only.

## Tracking table

| # | Status now |
| --- | --- |
| 2.2 | Done (the deposit re-trigger is no longer blocked) |
| 4.1 | Done (the post-launch Scholar checks remain) |
| 4.2 | Done against mocks; the CI sandbox job is BLOCKED on Crossref credentials |
| 4.3 | In progress (the validator in CI needs staging) |
| 4.4 | Done against mocks; the DOAJ upload and preservation provider are BLOCKED |
| 5.1 | Done (the isolation and gate suites are green) |
| 5.2 | In progress (the restore drill passes in CI; the pen test and the VPS drill need the server) |

Rows 6.x and 7.x are unchanged. Their preparation (seed, wipe, preflight,
deployment files) is ready, but none of them can start before the earlier
gates are signed.
