# Phase 9 report: multi-journal platform

Date: 2026-11-02 · Prepared for: Uzair · Branch: `main`

## Status

One codebase now hosts any number of journals. Each journal has its own:

- domain, admin, board and pages;
- settings and templates;
- compliance identifiers: ISSN, DOI prefix, OAI repository, deposits;
- audit trail.

A platform admin above the journals creates them, suspends them and bills
them. JBI is the first journal, on `agriome.org`. Its data was backfilled,
and its URLs, DOIs, references and OAI identifiers are unchanged.

| | Result |
| --- | --- |
| api suite, real services (`INFRA_TESTS=1`) | **519/519**, nothing skipped (was 450 before Phase 9) |
| api coverage | **96.7% lines**, 81.3% branches, 96.4% functions (target 80%) |
| web · shared · db | **78** · **51** · **17**, all passing |
| Browser suite (Playwright, Chrome, fresh production builds) | **10/10** |
| Query lint (every SQL statement on a journal table names `journal_id`) | **330+ statements, 0 exceptions** |
| Typecheck, lint | Clean |
| Live check on the dev stack | A journal created; its site served by `?journal=` and by Host; suspended, then reactivated; welcome mail in Mailpit; Caddy's `ask` answered 200 and 404 |

**The instruction arrived cut off** at "Owner can see and change their own
plan, see invoices, add". I took "add" as adding domains. Nothing after it
(tests, commits, report) arrived, so this phase follows the earlier ones
(D-318).

**Not run:**

- **Caddy's on-demand TLS on a server:** there is no VPS (tracking 0.5).
- **A real Stripe account:** the Stripe client is a recording mock in the
  tests. Manual billing ran live.

**For Uzair to set:**

- the plan prices, which are placeholders (D-320);
- the platform's own domain, which has not been chosen;
- `SERVER_IPS`, which domain verification needs.

The exit gate is yours.

## What was built

### Architecture (9.1)

- **Schema (migrations 017, 018):**
  - `plans`, `journals`, `invoices`, `billing_events` and `domain_checks`;
  - `journal_id`, indexed, on all 27 tables that held journal data. The
    backfill uses a column default, dropped straight after, so no UPDATE
    touches `audit_events` and its append-only trigger holds;
  - keys that were unique for the one journal are now unique per journal;
  - 23 composite foreign keys, so no row can point into another journal;
  - a trigger that keeps every domain on one journal only.
- **Tenant resolution:** an Express middleware maps the Host to a journal
  before any guard runs.
  - On localhost and the platform domain, the journal comes from
    `?journal=` or `X-Journal`.
  - An unknown host gets 404.
  - The web app's middleware carries the journal to the api.
- **Scoping:**
  - **Every query names its journal.** `AuthContext.journalId` is required
    on journal routes; public, job and deposit functions take the journal
    as their first parameter. There is no global.
  - **A lint test enforces it.** It reads every SQL string in the api and
    fails on any statement that touches a journal table without
    `journal_id`.
  - **Wrong journal is 404.** Another journal's records are not found.
- **Per journal:**
  - roles, admin user lists and settings, with a new `doi_prefix` and
    `mail_from`;
  - mail: From name, address, templates and links;
  - DOIs (`{slug}` in the suffix) and references (short code);
  - an OAI-PMH repository at each journal's domain;
  - Scholar tags, Crossref and DOAJ metadata, preservation, and the
    self-audit page;
  - storage under `journals/<id>/`, and jobs for each open journal.
- **Caddy:** `on_demand_tls`, with `ask` pointed at `/platform/tls/ask`.
  It answers 200 only for a journal's domain or the platform's.

### Platform portal (9.2)

`/platform`, for platform admins only, with MFA.

- **Journals:** list, create (the owner is invited and a 30-day trial
  starts), edit, suspend, reactivate and cancel. In manual billing, any
  status can be set by hand.
- **Domains:** the A record to create, verification by DNS, primary or
  extra, add and remove.
- **Billing:**
  - **Stripe mode:** Checkout, with plan changes made on the existing
    subscription. Webhooks are signature-checked and idempotent:
    - `invoice.paid`: the journal becomes active;
    - `payment_failed`: a 7-day grace period, then suspension;
    - `subscription.deleted`: the journal is cancelled.
  - **Manual mode:** used when no keys are set.
  - **Limits:** articles a year and people per journal.
- **Dashboard:** journals by status, MRR, trials ending this week, and
  journals suspended for non-payment.
- **Audit:** every platform action is audited against its journal.
- **A suspended journal:**
  - readers see a suspended page;
  - the workflow answers 403;
  - sign-in and the owner's billing page still work;
  - nothing is deleted.

### Owner self-service (9.3)

- **`/start`:** creates a journal in trial and its owner's account. A
  set-password link lands the owner in the journal's `/admin`, which shows
  a setup checklist: ISSN, sections, board, policies and domain.
- **`/admin/billing`:** the plan, invoices and domains.
- **A new journal starts blank:**
  - placeholder identifiers, never invented ones;
  - submissions closed, double-anonymous review;
  - JBI's article types and review form wording;
  - every page as a draft. JBI's own text is not copied, because it names
    JBI.

## Found and fixed while building

| What | How it was found | Fix |
| --- | --- | --- |
| The billing webhook deadlocked on its own notification mail: `FOR UPDATE` on the journal blocked the mail log's foreign-key lock | Billing test timed out | `FOR NO KEY UPDATE`; owner mail sent after commit (D-327) |
| Reactivating a suspended journal mid-trial made it paying (counted in MRR) | Live check | It returns to its trial (test added) |
| Four SQL statements filtered by journal only through a `${…}` fragment | The query lint | Each statement names the journal itself |
| `apps/web` typecheck failed on `csp.test.ts` (no types for `next.config.mjs`) | `pnpm typecheck` | `next.config.d.mts` |
| The real-Redis job test knew four schedulers, not the new billing sweep | `INFRA_TESTS=1` run | Five, with the billing sweep mocked |

## Tests

- **Added:**
  - `tenancy.spec.ts` (24): schema, resolution, isolation between two
    journals, suspension, per-journal identity;
  - `platform.spec.ts` (23): guards, journals, domains, `/start`, owner
    self-service, plan limits, jobs;
  - `billing.spec.ts` (10): Stripe mode end to end against a mock;
  - `tenancy-lint.spec.ts` (3) and `tenancy.spec.ts` units (7): resolution,
    links, Stripe signatures;
  - `mailer.service.spec` (+2);
  - shared `platform.test.ts` (6).
- **Changed without weakening any assertion:**
  - direct SQL fixtures in the tests now name JBI's journal;
  - jobs are called with the journal;
  - storage-key expectations gained the `journals/<id>/` prefix;
  - config reads in schema tests filter to JBI;
  - web fixtures carry the journal.

## Open

| Item | Why open | Next step |
| --- | --- | --- |
| Plan prices and Stripe Price ids | Business decision (D-320) | Set them in `plans` before billing anyone |
| Platform domain, `SERVER_IPS`, Stripe keys | No values yet | `.env.production` (template updated) |
| On-demand TLS on a real server | No VPS (0.5) | Point a test domain at staging and visit it |
| A real Stripe test-mode run | No account | Test keys, then `stripe listen --forward-to …/platform/billing/webhook` |
| Platform-wide account actions (suspend a shared account) | Journals refuse them by design (D-323) | A `/platform/users` page when needed |
| Plans edited in the portal | Audit needs a journal (D-320) | Add if prices change often |

## Commits

- `phase-9.1-9.3: multi-journal platform`: the code. The items share
  files, so they went in one commit.
- `phase-9.4: tests green, decisions, plan, report`: the reactivation fix,
  this report, decisions D-318 to D-331, and the Phase 9 section and
  tracking rows 9.1 to 9.4 in DELIVERY_PLAN.
