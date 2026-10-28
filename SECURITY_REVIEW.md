# Security review — OWASP Top 10 (2021)

A structured internal review (DELIVERY_PLAN Phase 5, hardening). For each
category the review states where it is handled in this codebase, with the
tests that hold it, or why it does not apply. Decisions are cited by number
from [`DECISIONS.md`](DECISIONS.md).

- **Date:** 2026-10-28.
- **Scope:** `apps/api`, `apps/web`, `packages/*`, and the deployment files
  (`Dockerfile`, `docker-compose.prod.yml`, `deploy/Caddyfile`).
- **Not a substitute** for the external penetration test (Phase 5).

## A01 Broken access control

**Handled.** Access control is enforced on the server, per route and per
record, and tested on its refusals.

- **Every route is authenticated by default.** A global `AuthGuard` covers
  them all; only routes marked `@Public` are open: public portal reads, OAI,
  sign-in and registration. Roles are checked with `@Roles(...)`. Every staff
  role needs MFA verified in the session (D-023).
- **Record-level guards:**
  - `AccessService` covers submissions: the author, the section editor of that
    section or the handling editor, the Editor-in-Chief and Journal Managers.
  - `asProduction` covers production and deposits. Nobody acts on a paper they
    wrote.
  - Reviewers reach only assignments they have accepted.
- **Identity isolation** (CLAUDE.md rule 2) is a property of the serializer.
  The reviewer and author views are allowlists. `test/isolation.spec.ts`
  walks every JSON key and asserts the contributor and reviewer fields are
  absent.
- **IDs.** URLs carry UUIDs only (rule 1).
- **Files** reach reviewers only once scrubbed (rule 3), through 15-minute
  signed URLs (D-040).
- **Tests.** Every guard has a 403 test, across `auth`, `submission`,
  `editorial`, `production`, `admin`, `dashboards`, `deposits`, `compliance`
  and `security`.

## A02 Cryptographic failures

**Handled.**

- **Passwords:** Argon2id at OWASP parameters, with constant-time dummy
  verification for unknown emails (D-020).
- **Sessions:** a random 32-byte token in an httpOnly, SameSite=Lax cookie,
  marked Secure in production. Only its SHA-256 is stored (D-021).
- **TOTP secrets:** AES-256-GCM at rest, under `MFA_ENCRYPTION_KEY` (D-024).
- **Transport:** TLS everywhere public. Caddy obtains certificates, redirects
  HTTP to HTTPS and sends HSTS for two years including subdomains
  (`deploy/Caddyfile`). The `/admin/compliance` page fails if `WEB_URL` is
  not https.
- **Secrets:** they live only in `.env.production` on the server, mode 600
  (deploy/README). Nothing secret is committed; `.env` is git-ignored, and
  `.env.example` holds development values only.

## A03 Injection

**Handled.**

- **SQL:** every query goes through `pg` with bound parameters (`$1`…). There
  is no string-built SQL from input. The few interpolations (a timezone
  constant, table names in `wipe-beta.ts`) are constants in code.
- **XML:** OAI-PMH and Crossref documents are built with an escaping writer
  (`oai/xml.ts`) that also strips characters XML 1.0 forbids. Every Crossref
  deposit is validated against the XSD before sending (D-192).
- **HTML:** policy pages are markdown rendered with raw HTML escaped and
  links restricted to safe schemes (D-101). React escapes everything else.
- **CSV:** the audit export neutralises formula injection (D-134).
- **Email:** header fields are fixed in code (From, no Reply-To). Recipients
  come from validated addresses.
- **Input validation:** every request body is validated by zod schemas
  shared with the web app.

## A04 Insecure design

**Handled by design.** The journal's integrity rules are structural, not
conventions:

- **Gates:** pure functions that throw, each with throws tests (D-160 to
  D-164, D-197).
- **Audit log:** append-only, enforced by a database trigger (rule 4). The
  restore drill checks the trigger survives a restore.
- **Admin actions:** each needs a justification, which is written to the
  audit log in the same transaction (D-120).
- **Deposits:**
  - Outside production, deposits can only reach the Crossref sandbox; the
    env schema refuses anything else.
  - The placeholder DOI prefix cannot be deposited at all (D-190, D-193).
  - Production refuses to skip the deposit gate, and refuses to turn rate
    limiting off.

## A05 Security misconfiguration

**Handled.**

- **api headers:** `helmet` sets CSP `default-src 'none'` (the api serves no
  pages), `frame-ancestors 'none'`, nosniff, HSTS, and drops X-Powered-By.
  Tested in `test/security.spec.ts`.
- **web headers:** `next.config.mjs` sends nosniff, `X-Frame-Options: DENY`,
  a Referrer-Policy and a Permissions-Policy. `poweredByHeader` is off.
- **CORS:** only the web origin, with credentials, and only the
  content-type and CSRF headers (tested).
- **Configuration:**
  - The env schema refuses to boot on any missing or malformed value.
  - MinIO's private bucket refuses anonymous reads (checked by the opt-in
    infrastructure test).
  - Caddy is the only container with published ports.
  - The server runs key-only SSH and ufw (deploy/README).
- **Open item:** the web app has no content security policy. Next.js's inline
  bootstrap scripts need per-request nonces, which force every page dynamic
  (they already are) and need middleware. Worth doing before go-live; tracked
  for the pen test.

## A06 Vulnerable and outdated components

**Partly handled; open advisories are listed and mitigated.**

- **Supply-chain guard.** `pnpm-workspace.yaml` refuses any version
  published less than 14 days ago (`minimumReleaseAge`) and blocks install
  scripts except for an allowlist.
- **Fixed in this pass:**
  - zod upgraded to 4.6.7 (memory exhaustion, high).
  - postcss forced to ≥ 8.5.23 through an override (file read, path
    traversal and XSS in stringify; high and moderate).

`pnpm audit` on 2026-10-28, after the fixes: 15 advisories (1 critical,
3 high, 8 moderate, 3 low). The critical and high ones:

| Package | Severity | Advisory | Why not fixed yet | Mitigation |
| --- | --- | --- | --- | --- |
| next ≤ 15.5.27 | critical | Unauthenticated RCE in the image optimisation API | 15.5.28 was published 2026-10-14 17:36 UTC and passes the 14-day rule at **2026-10-28 17:36 UTC**, hours after this review. An exception to the rule was not taken: the rule exists for exactly this kind of pressure. | The site does not use `next/image`. Caddy answers 404 to `/_next/image*` in deployment. **Upgrade with `pnpm up next@15.5.28` after 17:36 UTC** (Needs Uzair). |
| next ≤ 15.5.27 | high | DoS via Server Actions | Same release | The app defines no Server Actions. Same upgrade. |
| body-parser < 2.4.0 (via express) | high | DoS via trailing bytes | 2.4.0 published 2026-10-22; eligible 2026-11-05 | Bodies are size-capped; auth routes are rate-limited. Upgrade on or after 2026-11-05. |
| multer < 2.5.0 (via platform-express) | high | DoS via a pending async file stream | 2.5.0 published 2026-10-22; eligible 2026-11-05 | Uploads are authenticated and limited to 20 an hour per address. Upgrade on or after 2026-11-05. |

The moderate and low advisories are:

- **nodemailer** (address-parser edge cases): the api sends only to addresses
  it has validated, from a fixed From. Upgrade to 10.1.4 from 2026-11-01.
- **Dev or test tooling only:** vitest/@vitest/mocker, fast-uri (via the
  Nest CLI), qs (via supertest) and deepmerge. These are never in the
  running service.

Re-run `pnpm audit` weekly (Phase 8) and after 2026-11-05.

## A07 Identification and authentication failures

**Handled.**

- **Rate limits:** 10 attempts a minute per address on sign-in,
  registration, email verification, password reset and MFA, and 20 uploads
  an hour (`@nestjs/throttler`, `src/common/rate-limit.ts`). Tested to the
  429.
- **Passwords:** at least 12 characters, with no composition rules (D-026).
- **Accounts:** unknown accounts take the same time to refuse as known ones
  (D-020).
- **MFA:** required for every staff role (D-023).
- **Sessions:** server-side and revocable. A suspension or a "sign out
  everywhere" kills them (D-121).
- **Links:** email verification links last 24 hours and reset links 1 hour,
  single use (D-025).

## A08 Software and data integrity failures

**Handled.**

- **Dependencies:** pinned by the lockfile (`--frozen-lockfile` in CI and in
  the Docker build), with the 14-day release-age rule and the install-script
  allowlist.
- **Data:**
  - The audit log is append-only.
  - Backups carry a SHA-256 manifest that `restore.sh` verifies before
    restoring.
  - The restore drill compares every table's row count and every bucket's
    object count, and checks the audit trigger (`scripts/restore-drill.sh`,
    in CI).
- **Uploads:** checked by magic bytes, not extension; `.docx` metadata is
  scrubbed on ingest.
- **No deserialisation** of untrusted objects. The OAI resumption token is
  base64url JSON, validated field by field (D-176).

## A09 Security logging and monitoring failures

**Mostly handled.**

- **Audit log:** every state change and every admin action, with actor,
  role, IP, user agent and justification. It is searchable and exportable.
- **Alerts:** compliance alerts are emailed to the Editor-in-Chief and
  Journal Managers on deposit failure and on publish-gate drift (D-196,
  D-213).
- **Logs:** Caddy writes JSON access logs, and the api logs job failures.
- **Open item:** central log aggregation and alerting on queue depth (Phase 5,
  "log aggregation and alerting wired") needs the server and a chosen
  service. It is still unticked in the plan.

## A10 Server-side request forgery

**Handled; no user-controlled URL is ever fetched.** The api makes outbound
requests to:

- the public galley URL, built from `PUBLIC_FILES_URL` and a
  server-generated key;
- `WEB_URL` policy pages, for the compliance page;
- `https://doi.org/<DOI>`, where the DOI is minted by the server;
- the Crossref servlets, at a fixed host chosen by env;
- SMTP and S3, from env.

None takes a URL from a request. Each sets a timeout, and the galley and DOI
checks do not follow redirects.

## CSRF (not in the 2021 list; required by the brief)

Three layers on every state-changing request, in `src/app.setup.ts`. All
three sit on top of the SameSite=Lax cookie:

1. **Origin.** A foreign Origin is refused.
2. **Sec-Fetch-Site.** A request the browser marks cross-site is refused
   whatever its Origin says.
3. **Custom header.** A browser request carrying the session cookie must also
   carry `X-Agriome-CSRF: 1`. Only the web app's own script sets it, and
   another site cannot set it without a CORS preflight, which CORS refuses.

Non-browser clients without a session (harvesters, server-to-server) are
unaffected. Each layer has a 403 test, and the accepted path is tested too.

## Findings summary

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | next ≤ 15.5.27 image-optimiser RCE | Critical | Mitigated at Caddy; upgrade after 2026-10-28 17:36 UTC |
| 2 | body-parser, multer DoS | High | Mitigated by limits; upgrade on or after 2026-11-05 |
| 3 | No CSP on web pages | Medium | Open; nonce-based CSP before go-live |
| 4 | No central log aggregation | Medium | Open; needs the server (Phase 5 item) |
| 5 | Rate-limit counters in memory | Low | Accepted: one api instance per server; move to Redis storage if a second instance is added |
