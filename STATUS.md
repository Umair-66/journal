# Status — 2026-11-02

Phase 1R is signed off and Phase 5 (hardening) has run on the merged
codebase; see PHASE5_REPORT.md. **Phase 9 (multi-journal platform) is
built:** one codebase hosts many journals, each on its own domain, under a
platform admin who creates and bills them. JBI is the first journal, and its
URLs, DOIs and identifiers are unchanged. See PHASE9_REPORT.md; the exit gate
awaits Uzair.

## Verified against real services

These ran on the local compose stack: PostgreSQL 15, Redis 7, MinIO and
Mailpit.

- **Full suite** (`INFRA_TESTS=1 pnpm test`): api 519/519 · web 78 ·
  shared 51 · db 17. That includes the two-journal isolation suite and the
  query lint (every SQL statement on a journal table names `journal_id`).
- **Browser suite** (Playwright in Chrome): 10/10, on fresh production
  builds of the multi-journal code.
- **Migrations 017–018:** applied to a copy of the dev database, then to
  the dev database itself. Every row was backfilled to JBI, and the audit
  trigger holds.
- **Live, on the dev stack:**
  - a platform admin created a journal, and its owner's welcome mail
    arrived in Mailpit;
  - the journal's site was served by `?journal=` and by Host;
  - it was suspended (readers saw the suspended page), then reactivated;
  - Caddy's `ask` endpoint answered 200 and 404.
- Earlier phases: load (50 users), restore drill, OAI schema validation, and
  header, CSRF, CORS and rate-limit probes (Phase 5).

## Not verified against real services

- **Staging and production:** no VPS yet (tracking 0.5). That blocks Caddy,
  TLS (now on-demand for every journal's domain), the off-server backup, the
  VPS restore drill, and log aggregation.
- **Stripe:** the client is mocked in the tests; no account. Manual billing
  works without one.
- **Crossref:** no sandbox credentials. DOAJ and preservation are mocks.
- **Real email:** only Mailpit.
- **Names and values still to be decided:** the platform's own domain;
  plan prices (placeholders, D-320); the JBI name checks; and the JBI
  domain, which is still `agriome.org`.

## Open findings

- **body-parser and multer** (high, mitigated): upgrade on 2026-11-05.
- **Mail in the request path** (medium): a durable outbox.
- **Web CSP** still allows inline scripts: a nonce-based policy.

## Next action for Uzair

1. **Review and sign Phase 9** (PHASE9_REPORT.md).
2. **Provision the staging VPS** (tracking 0.5). It unblocks on-demand TLS,
   the last Phase 5 items, and Phase 6.
