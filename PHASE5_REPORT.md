# Phase 5 report: hardening on the merged codebase

Date: 2026-11-02 · Prepared for: Uzair · Branch: `main`

## Status

Every Phase 5 item was re-run against the real Docker stack: PostgreSQL 15,
Redis, MinIO and Mailpit. Two items stay unticked; both need the staging
server (tracking 0.5).

| | Result |
| --- | --- |
| Full suite, real services (`INFRA_TESTS=1 pnpm test`) | api **450/450**, nothing skipped · web **78** · shared **45** · db **17** |
| Browser suite (Playwright, Chrome) | **10/10** |
| api coverage | **97.9% lines**, 82.5% branches, 97.8% functions (target 80%) |
| Load: 50 concurrent users | **0 failures** in 3,735 requests; 50/50 submitted, 50/50 reviewed |
| Restore drill into a fresh database | Passed; the restored copy serves the journal |
| `pnpm audit` | 18 → 10 advisories; critical 1 → 0, high 3 → 2 |
| OAI-PMH responses against the official schemas | 9/9 validate |
| Typecheck, lint | Clean |

**The exit gate is not fully met:**

- **Restore drill on a fresh VPS:** needs a server.
- **Log aggregation:** needs a server and a service.
- **body-parser and multer:** two dependency advisories rated high stay open
  until 2026-11-05, when the fixes pass the 14-day release rule. They are
  mitigated.

The gate is yours to judge.

## Found and fixed

These came out of running the system for real, not out of reading code.

| # | What was wrong | Severity | How it was found | Fix |
| --- | --- | --- | --- | --- |
| H-2 | Emails were lost under concurrent load: 215 in the 50-user test, including 15 review invitations. Each message opened its own SMTP connection, and the server stopped greeting. | High | Load test | Pooled SMTP transport (3 connections), plus a bounded retry of connection failures. The re-run lost none. |
| H-3 | The migration dry-run failed on migrations that apply fine, so **CI's dry-run job has been red since phase-1r.2b**. One rolled-back transaction cannot use enum values it added (014 → 015). | High | Dry-run on a seeded copy | The dry-run now applies migrations to a throwaway copy of the database, one transaction per file, then drops it. |
| H-4 | An editor could not accept a revised manuscript in the browser. Acceptance needs a similarity check in the current round, and the form only appeared during screening. | High | Playwright lifecycle | A "Similarity check" card now shows while the paper is under review. |
| H-5 | Node closes idle connections after 5 s, but Caddy reuses them for about 2 min. In production that means intermittent 502s. | Medium | Playwright (ECONNRESET) | Keep-alive 125 s on the api and the web server, including `docker-compose.prod.yml`. |
| H-6 | No content security policy on the web pages (finding 3) | Medium | Review | Production CSP, checked in Chrome on eleven pages with no violation. Nonce-based scripts are still to come. |
| H-1 | The api's CSP had helmet's page defaults merged in, and X-Frame-Options was SAMEORIGIN | Low | Live header probe | Exact `default-src 'none'; frame-ancestors 'none'`, DENY |
| H-7 | The guard that stops a stolen password re-enrolling someone's MFA had no test | Low | Access sweep | Test added |
| H-8 | "Signed URL expires and cannot be reused" was not proven against MinIO | Low | Plan review | A real-MinIO test now shows an expired URL and a reused signature are both refused. |
| — | next ≤ 15.5.27 critical RCE; nodemailer, vitest and qs advisories | Critical–moderate | `pnpm audit` | Upgraded within the 14-day rule |

The access-control sweep found nothing to fix:

- **Anonymous:** 401 on all 121 non-public routes.
- **Signed-in author:** 403 on 100 routes, and every 2xx was within the
  author's own scope.

The live CSRF, CORS, rate-limit and body-size probes all held, and 14 hostile
markdown inputs were neutralised. Details are in SECURITY_REVIEW.md
"Phase 5 re-run".

## Open, and why

| Item | Why open | Next step |
| --- | --- | --- |
| body-parser 2.4.0, multer 2.5.0 (high DoS) | Eligible under the 14-day rule on 2026-11-05 | `pnpm up` on 2026-11-05, then re-run the suite |
| Mail in the request path | Under a 50-user burst, submit takes about 30 s while its notifications queue. Nothing is lost now. | A durable outbox (body stored, sent by a BullMQ worker) before go-live |
| Web CSP `'unsafe-inline'` scripts | Next.js needs per-request nonces, which means middleware | Before go-live |
| Restore drill onto a fresh VPS; off-server backup copy | No VPS (tracking 0.5) | Provision staging, then run `scripts/restore-drill.sh` there |
| Log aggregation; queue-depth alerting | Needs the server and a chosen service. Email alerts exist for deposit failures, gate drift and short issues. | With staging |
| Crossref sandbox deposit | No sandbox credentials | Apply for Crossref membership (O8) |
| External penetration test | The internal one is done | Advised before go-live |

## How each item was checked

- **Dependency audit.** `pnpm audit`. The 14-day `minimumReleaseAge` rule was
  kept, with no exception taken (D-304).
- **Rate limits, helmet, CORS, CSRF.** Probed over HTTP against the built
  api, not only in tests (D-312).
- **OWASP review.** SECURITY_REVIEW.md updated: A05, A06, A07 and A09, a
  "Phase 5 re-run" section, and a new findings table.
- **Backups.** `restore-drill.sh` with `TOOLS_IN_DOCKER=1` (D-314):
  - 31 tables and 7 + 7 objects restored;
  - a second api on the restored copy served the article, its retraction, the
    issue, OAI and the galley;
  - the audit trigger rejected an UPDATE;
  - `restore.sh` refused a non-empty target and a tampered dump.
- **Migration dry-run on a seeded copy.** A database at 012 with data on the
  old seven sections was dry-run, then migrated. Every row landed as designed
  (D-308).
- **Coverage, per package** (real stack).

  | Package | Lines |
  | --- | ---: |
  | api | 97.9% |
  | shared | 92.6% |
  | db | 63.5% |
  | web | 56.9% |

  db's runner is exercised by every api run, but in a separate process, so
  it isn't counted. Web's client forms are covered by Playwright rather than
  unit tests.
- **Playwright** (D-316).
  - **Lifecycle:** register through publication and the Scholar tags.
  - **Retraction:** the banner, the notice DOI and the OAI deletion.
  - **Decline:** a reviewer declines and a replacement is invited.
  - **Suspension:** a reviewer suspended mid-review loses the session, cannot
    sign in again, and the assignment is reassigned.

  Production rounds and issue assembly go through staff api sessions; every
  author, reviewer, editor and admin step is in the browser. Reminders on an
  advanced clock stay an api test (injected clock).
- **Load** (D-313). `pnpm --filter @jbi/api load:test` against an api with
  rate limits off, since every simulated user shares one address.

## To run them

```sh
docker compose up -d && pnpm db:migrate
INFRA_TESTS=1 pnpm test                                    # full suite, real services
pnpm --filter @jbi/api build && RATE_LIMIT_ENABLED=false JOBS_ENABLED=false node apps/api/dist/main.js
pnpm --filter @jbi/web build && pnpm --filter @jbi/web start
pnpm --filter @jbi/web test:e2e                            # Playwright, installed Chrome
API=http://localhost:4000 pnpm --filter @jbi/api load:test # 50 users
TOOLS_IN_DOCKER=1 DOCKER_NETWORK=jbi_default DATABASE_URL=postgres://jbi:jbi@postgres:5432/jbi \
  S3_ENDPOINT=http://minio:9000 bash scripts/restore-drill.sh
DATABASE_URL=<a restored copy> pnpm db:migrate:dry-run
sh tools/oai-validate.sh http://localhost:4000/oai
```

## Tests changed

No existing assertion was weakened.

- **Added:**
  - `mailer.service.spec.ts` (5);
  - `csp.test.ts` (2);
  - the MFA re-enrolment test (auth.spec);
  - the signed-URL expiry and reuse test (infra.spec);
  - the browser suite (10).
- **Changed:**
  - security.spec now pins the exact api CSP and DENY;
  - setup-env sets a short mail backoff for tests;
  - the lifecycle e2e records round two's similarity check through the new
    card.

## Commit

`phase-5: hardening on jbi`. Decisions D-304 to D-317. DELIVERY_PLAN: Phase 5
items ticked, the two blocked ones marked, and tracking 5.1 Done, 5.2 Partly.
