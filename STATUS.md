# Status — 2026-11-02

## Verified against real services

These ran on the local Docker stack: PostgreSQL 15, Redis 7, MinIO and
Mailpit (`docker compose up -d`, Docker 24.0.6).

- **Migrations:** all 16 apply to a fresh `jbi` database.
- **Full test suite** (`INFRA_TESTS=1 pnpm test`):

  | Package | Result |
  | --- | --- |
  | api | 443 passed, 0 skipped |
  | web | 76 passed |
  | shared | 45 passed |
  | db | 17 passed |

  The five opt-in infra tests passed against the real services:
  - MinIO: private and public buckets, presigned GET;
  - Mailpit: SMTP delivery from `noreply@agriome.org` with no Reply-To;
  - Redis: all four BullMQ job schedulers registered.
- **The demo, end to end** (`pnpm --filter @jbi/api demo:e2e`, against the
  built api). All eleven steps passed:
  1. staff created;
  2. author registered and confirmed by email through Mailpit;
  3. JBI-2026-0001 submitted, then scrubbed and stored in MinIO;
  4. editor enrolled in MFA, screened and invited two reviewers;
  5. both reviewers accepted from the emailed link and reported;
  6. accepted;
  7. copyedit, proof and a public galley (anonymous GET 200);
  8. DOI minted and the publish gate passed;
  9. published online first;
  10. issue published with an audited override;
  11. retracted, with a linked notice and OAI-PMH reporting it deleted.
- **The public site** (`next dev` against that data): all 21 public routes
  answered 200, including every policy, the new pages, the article and its
  notice, the brand assets and `/oai`. Checks on the content:
  - Scholar `citation_*` tags, with the journal title "Journal of Bioscience
    Integration";
  - the retraction banner;
  - the nine subject areas with their sub-topics;
  - fees and publishing model "To be confirmed", and the ISSN "Pending";
  - no "Agriome" text on the pages.

Fixed on the way (DECISIONS D-302, D-303):
- The infra test for Redis had been stale since Phase 4.
- Two timeouts were too short for this machine with Docker running: the
  Crossref XSD validation, and the first web render of each file.

## Not verified against real services

- **Staging and production:** no VPS yet (tracking 0.5), so Caddy, TLS, the
  production env checks, backups to off-site storage and the restore drill on
  a server have not been tested.
- **Crossref:** no sandbox credentials. Every deposit runs against the mock
  client, and the XML is checked against the official XSD.
- **DOAJ and preservation:** mocks only, by design until production.
- **Real email:** only Mailpit. No SMTP provider is configured, and SPF, DKIM
  and DMARC are untested.
- **The JBI name and domain:** no ISSN, DOAJ, Scopus or WoS name check yet.
  The site still uses `agriome.org` (D-280).
- **The PHASE1_REPORT click-through:** run as the automated `demo:e2e`, not
  by hand in a browser. That report's text still uses the old slugs and
  `@agriome` package names.

## Next action for Uzair

**Review and sign the Phase 1R exit gate** (PHASE1R_REPORT.md). It is the only
thing blocking Phase 5. Read the first section, "Look at these before
signing", first.
