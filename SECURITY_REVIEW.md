# Security review — OWASP Top 10 (2021)

A structured internal review (DELIVERY_PLAN Phase 5, hardening). For each
category the review states where it is handled in this codebase, with the
tests that hold it, or why it does not apply. Decisions are cited by number
from [`DECISIONS.md`](DECISIONS.md).

- **Date:** 2026-10-28; re-run on the merged codebase (after Phase 1R) on 2026-11-02, against the real compose stack. See "Phase 5 re-run" below.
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

- **api headers:** `helmet` sets CSP exactly `default-src 'none';
  frame-ancestors 'none'` (the api serves no pages), `X-Frame-Options: DENY`,
  nosniff, HSTS, and drops X-Powered-By. Until 2026-11-02 helmet merged its
  page defaults into the CSP and sent SAMEORIGIN (H-1). The test now pins
  the exact header (`test/security.spec.ts`).
- **web headers:** `next.config.mjs` sends nosniff, `X-Frame-Options: DENY`,
  a Referrer-Policy, a Permissions-Policy and, in production builds, a
  content security policy (H-6). `poweredByHeader` is off.
- **Keep-alive:** the api and web servers keep idle connections 125 s, longer
  than Caddy's upstream pool. Node's 5 s default let the proxy reuse a closed
  socket, which would show as an intermittent 502 (H-5).
- **CORS:** only the web origin, with credentials, and only the
  content-type and CSRF headers (tested).
- **Configuration:**
  - The env schema refuses to boot on any missing or malformed value.
  - MinIO's private bucket refuses anonymous reads (checked by the opt-in
    infrastructure test).
  - Caddy is the only container with published ports.
  - The server runs key-only SSH and ufw (deploy/README).
- **Web CSP (H-6, partly closed):** `default-src 'self'`, images from this
  site and the public files bucket, no objects, no framing, `base-uri` and
  `form-action` `'self'`. Eleven pages were loaded in headless Chrome with
  no violation. **Still open:** `script-src` and `style-src` keep
  `'unsafe-inline'` for Next.js's bootstrap scripts until a nonce-based policy
  (middleware) replaces them.

## A06 Vulnerable and outdated components

**Partly handled; open advisories are listed and mitigated.**

- **Supply-chain guard.** `pnpm-workspace.yaml` refuses any version
  published less than 14 days ago (`minimumReleaseAge`) and blocks install
  scripts except for an allowlist.
- **Fixed in this pass:**
  - zod upgraded to 4.6.7 (memory exhaustion, high).
  - postcss forced to ≥ 8.5.23 through an override (file read, path
    traversal and XSS in stringify; high and moderate).

`pnpm audit` on **2026-11-02**: 10 advisories (0 critical, 2 high, 5 moderate,
3 low), down from 18. Fixed in this pass, within the 14-day rule:

- next 15.5.28 (the critical image-optimiser RCE and the high Server Actions
  DoS);
- nodemailer 10.1.4;
- vitest and coverage-v8 4.1.12;
- qs, forced to ≥ 6.16.1 by an override.

| Package | Severity | Advisory | Why not fixed yet | Mitigation |
| --- | --- | --- | --- | --- |
| body-parser < 2.4.0 (via express) | high | DoS via trailing bytes | 2.4.0 published 2026-10-22; eligible 2026-11-05 | Bodies are size-capped (a 3 MB body gets 413, probed live). Auth and contact are rate-limited. Upgrade on 2026-11-05. |
| multer < 2.5.0 (via platform-express) | high | DoS via a pending async file stream | 2.5.0 published 2026-10-22; eligible 2026-11-05 | Every upload route is authenticated, and guards run before multer parses (probed). Uploads are limited to 20 an hour. Upgrade on 2026-11-05. |

The rest are dev or build tooling only, and never in the running service:

- fast-uri (eligible 2026-11-03);
- glob and minimatch (2026-11-10);
- deepmerge (no fix published).

Re-run `pnpm audit` on 2026-11-05 and weekly (Phase 8).

## A07 Identification and authentication failures

**Handled.**

- **Rate limits:** 10 attempts a minute per address on sign-in,
  registration, email verification, password reset and MFA, and 20 uploads
  an hour (`@nestjs/throttler`, `src/common/rate-limit.ts`). Tested to the
  429.
- **Passwords:** at least 12 characters, with no composition rules (D-026).
- **Accounts:** unknown accounts take the same time to refuse as known ones
  (D-020).
- **MFA:** required for every staff role (D-023). An account that already
  has MFA cannot be re-enrolled from a session that has not passed MFA (409),
  so a stolen password cannot replace the authenticator. It is now tested
  (H-7). First-time enrolment is trust-on-first-use: enrol staff at handover
  (accepted, Low).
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
- **Mail delivery (H-2):** under a 50-user burst, one SMTP connection per
  message lost 215 notifications, including review invitations. Delivery now
  uses a pooled transport with a bounded retry of connection-level failures,
  and every failure stays in `email_log`. **Still open** (Medium): mail is in
  the request path. A durable outbox would make delivery survive a restart
  and keep it out of the request.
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
   carry `X-JBI-CSRF: 1`. Only the web app's own script sets it, and
   another site cannot set it without a CORS preflight, which CORS refuses.

Non-browser clients without a session (harvesters, server-to-server) are
unaffected. Each layer has a 403 test, and the accepted path is tested too.

## Phase 5 re-run (2026-11-02)

A structured internal penetration test of the merged codebase, run against
the real stack (D-312):

- **Access-control sweep:** all 144 api routes were called anonymously and as
  a signed-in author, with hostile parameters.
  - Anonymous: 401 on all 121 non-public routes; only public reads answered.
  - Author: 403 on 100 routes; every 2xx was the author's own scope.
- **CSRF, CORS, limits, body size:** probed live on the built api. Each held:
  - 403 for a foreign Origin, for `Sec-Fetch-Site: cross-site`, and for a
    cookie without the header;
  - only the web origin allowed by CORS;
  - 429 from the 11th sign-in in a minute and the 6th contact message in an
    hour;
  - 413 for a 3 MB body.
- **Stored XSS:** 14 hostile markdown inputs. All were neutralised (script
  escaped, `javascript:` / `data:` / protocol-relative links replaced,
  images dropped, attribute breakout escaped).
- **Uploads:** every upload route is rate-limited, and the guards run before
  multer parses the body.
- **Contact form:** no header injection; the subject is a fixed topic.

Also run, each finding at least one problem fixed above:

- the 50-user load test (H-2);
- the Playwright suite (H-4: an editor could not accept a revision from the
  browser; H-5: the keep-alive race);
- the migration dry-run on a seeded copy (H-3: the CI dry-run had failed since
  phase-1r.2b);
- the restore drill into a fresh database, with the restored journal served
  and the audit trigger checked.

## Findings summary

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | next ≤ 15.5.27 image-optimiser RCE | Critical | **Closed**: next 15.5.28 (2026-11-02) |
| 2 | body-parser, multer DoS | High | Mitigated (size caps, rate limits, guards before parsing); upgrade on 2026-11-05 |
| 3 / H-6 | No CSP on web pages | Medium | **Partly closed**: production CSP; nonce-based `script-src` still open |
| 4 | No central log aggregation | Medium | Open; needs the server |
| 5 | Rate-limit counters in memory | Low | Accepted: one api instance per server |
| H-1 | api CSP merged helmet's page defaults; frame SAMEORIGIN | Low | **Closed** |
| H-2 | Mail lost under concurrent load (one SMTP connection per message) | High | **Closed**: pooled transport and retry; 0 lost in the re-run |
| H-2b | Mail sent in the request path (submit ≈ 30 s under a 50-user burst) | Medium | Open: durable outbox before go-live |
| H-3 | Migration dry-run failed on migrations that apply (CI broken) | High | **Closed**: dry-run on a copy |
| H-4 | Revised manuscripts could not be accepted from the browser | High | **Closed**: similarity check during review |
| H-5 | Keep-alive 5 s < Caddy's pool: intermittent 502 | Medium | **Closed**: 125 s on api and web |
| H-7 | MFA re-enrolment refusal untested | Low | **Closed**: test added |
| H-8 | Signed-URL expiry and reuse not proven against MinIO | Low | **Closed**: real-MinIO test added |
| — | First-time MFA enrolment is trust-on-first-use | Low | Accepted: enrol staff at handover |

No finding of critical severity is open. One high one is: the dependency
advisories, which are mitigated and blocked only by the release-age rule
until 2026-11-05.
