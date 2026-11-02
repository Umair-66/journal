# Status — 2026-11-02

Phase 1R is signed off. Phase 5 (hardening) has run on the merged codebase
against the real Docker stack; see PHASE5_REPORT.md.

## Verified against real services

These ran on the local compose stack: PostgreSQL 15, Redis 7, MinIO and
Mailpit.

- **Full suite** (`INFRA_TESTS=1 pnpm test`):

  | Package | Result |
  | --- | --- |
  | api | 450/450, nothing skipped |
  | web | 78 |
  | shared | 45 |
  | db | 17 |

  api coverage is 97.9% of lines.
- **Browser suite** (Playwright in Chrome, 10/10):
  - register through publication, with the article's Scholar tags;
  - retraction;
  - reviewer decline and replacement;
  - suspension mid-review.
- **Load:** 50 concurrent users submitting and reviewing, 0 failures.
- **Restore drill:** into a fresh database. The restored journal serves its
  articles and galleys, and the audit trigger holds.
- **Migrations:** a dry-run and a real run on a seeded copy at 012, all data
  moved as designed.
- **OAI-PMH:** responses validate against the official schemas.
- **Security headers, CSRF, CORS, rate limits, body caps:** probed live.
  Every route was swept for 401 and 403.

## Not verified against real services

- **Staging and production:** no VPS yet (tracking 0.5). That blocks Caddy and
  TLS, the off-server backup, the restore drill onto a fresh VPS, and log
  aggregation and alerting.
- **Crossref:** no sandbox credentials. Deposits are checked against the XSD
  and a mock.
- **DOAJ and preservation:** mocks, by design until production.
- **Real email:** only Mailpit. No SMTP provider yet; SPF, DKIM and DMARC are
  untested.
- **The name and domain:** the JBI name has no ISSN, DOAJ, Scopus or WoS
  check yet. The site still uses `agriome.org`.

## Open findings

- **body-parser and multer** (high, mitigated): upgrade on 2026-11-05.
- **Mail in the request path** (medium): a durable outbox.
- **Web CSP** still allows inline scripts: a nonce-based policy.

## Next action for Uzair

**Provision the staging VPS** (tracking 0.5). It unblocks the last two
Phase 5 items (the VPS restore drill and log aggregation) and Phase 6.
