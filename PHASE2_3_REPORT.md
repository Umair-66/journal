# Phase 2–3 report — portals, production and publishing (and OAI-PMH)

Date: 2026-10-26 · Prepared for: Uzair · Branch: `main`

## Status

| Step | Outcome |
| --- | --- |
| 0 — Docker | **Fixed.** The compose stack now runs; migrations and every test pass against it, and the full publishing path was driven end to end against real Postgres, MinIO, Mailpit and Redis. |
| 1 — Phase 2 | **Built.** Every checklist item is ticked except one clause, which is **BLOCKED**: re-triggering a failed deposit. There are no deposits until Phase 4. |
| 2 — Phase 3 | **Built.** Every checklist item is ticked. |
| 3 — Phase 4, OAI-PMH only | **Built.** All six verbs, tested, and validated against the official XML Schemas. The remaining OAI items (validator in CI, nightly harvest) need staging. |

Tracking rows 2.1, 2.3, 3.1 and 3.2 are **Done**. Row 2.2 is Done with the
BLOCKED deposit clause noted, and row 4.3 is In progress. The exit gates for
Phases 2 and 3 are yours to sign, and both say "on staging", which does not
exist yet (Phase 0 row 0.5).

| Commit | |
| --- | --- |
| `a75df81` | chore: Docker stack verified; configurable Postgres host port |
| `36a332a` | phase-2a: public portal |
| `376c99f` | phase-2b: admin portal |
| `d14d5d8` | phase-2c: dashboards |
| `7ffffcb` | phase-3a: production stages |
| `0e0b601` | phase-3b: gates and issues |
| `faa33da` | phase-4a: oai-pmh |
| (this) | docs: phase 2-3 report |

## Step 0 — Docker

- **The failing command.** `wsl --install --no-distribution` failed with
  `--install: unrecognized option: no-distribution`. The inbox WSL predates
  that flag.
- **What fixed it.** `wsl --update` installed the Microsoft Store WSL. After
  `wsl --shutdown` and a Docker Desktop restart, the engine came up (24.0.6)
  and created its `docker-desktop` distribution. This took about 4 minutes of
  the 10 allowed.
- **A second issue.** This machine runs its own **PostgreSQL 17 Windows
  service on port 5432**. That was the cause of Phase 0's "permission denied"
  and of an authentication failure against the compose database. The service
  was left alone. The compose host port is now configurable (`POSTGRES_PORT`)
  and the local `.env` uses 5433 (D-003).
- **Checks on the real stack.** The full suite passes on the compose
  Postgres. An opt-in infrastructure test (`INFRA_TESTS=1`) passes against:
  - real MinIO: the private bucket refuses anonymous reads, presigned GETs
    work, and the public bucket is anonymously readable;
  - Mailpit: SMTP delivery works, and From and the absence of Reply-To were
    checked through Mailpit's API;
  - Redis: both BullMQ job schedulers register.
- **Docker note.** The note on the Docker Compose item in `DELIVERY_PLAN.md`
  has been removed.

## What was built

### 2a — Public portal

- **Rendering.** Every public page is server-rendered on each request, with
  no client-side data fetching.
- **Pages:**
  - home (current issue, online first);
  - aims and scope, with the seven sections;
  - editorial board, which lists only editors with recorded written consent;
  - contact, with placeholders only;
  - twelve policies, each at its own `/policies/<slug>`, with an index page
    that links them and never combines them;
  - author guidelines, article types (from §2.4) and the submission checklist;
  - issue archive and issue pages;
  - article pages: abstract, authors with ORCID, DOI, licence, declarations,
    PDF link, linked notices, and a retraction or concern banner.
- **Page content.** Policies and pages are markdown in the database, editable
  from the admin portal. **All policy text and the author guidelines were
  drafted from REQUIREMENTS.md §4, §5.6 and §5.7 and carry
  `[DRAFT — needs EiC approval]`.**
- **Placeholders.** ISSN `0000-0000` (online and print, in every footer),
  `[Publisher name]`, `[Street address]`, `[City]`, Pakistan,
  `[Contact email]`, `[Funding source …]`. Nothing was invented.
- **Search.** Postgres full-text search over title, abstract, keywords and
  author names.
- **Brand.** The §8.1 palette as CSS variables, with Spectral and Archivo
  self-hosted. Mobile layout checked with real 390px device emulation.

### 2b — Admin portal (`/admin`, site admin and Journal Manager only)

Every action takes a justification that is written to the audit log in the
same transaction (47 integration tests assert the row).

- **Users.** Search, create (the person gets a link to choose a password),
  edit the profile including degrees, reviewing interests and board listing,
  grant and revoke roles per section, suspend, reactivate, force a password
  reset, sign out everywhere, view activity, merge duplicates.
- **Submissions.** All of them at any stage:
  - freeze, which blocks every workflow write, with 409 tests;
  - withdraw;
  - reassign the section or a handling editor;
  - override a decision;
  - block publication;
  - flag misconduct (editors are told; the author is not).
- **Published articles.** Correction, retraction and expression of concern,
  each published as a separate notice with its own DOI, linked both ways. The
  original stays online, and a retraction puts a banner on it.
  **Re-triggering a failed deposit is BLOCKED** (D-129).
- **Issues.** Create, schedule, assemble, order and paginate, then publish.
  Publishing is blocked under five research articles unless overridden with a
  justification, which is audited separately.
- **Configuration.**
  - Sections and article types (the wizard enforces edited limits).
  - Review-form wording only; the fields are fixed.
  - Thresholds: values HEC and DOAJ require can be tightened, never relaxed.
  - ISSN, with check-character validation, and publisher details.
  - Every email and letter template, with placeholders checked.
  - Policy and site pages, in markdown.
- **Audit log.** Search, filters and CSV export with formula injection
  neutralised. There is no write route, and the trigger refuses changes.

### 2c — Dashboards (`/journal`)

- **Coverage.** Author, reviewer, section editor, Editor-in-Chief and Journal
  Manager dashboards, scoped exactly as the Phase 1 guards. A role the user
  does not hold gets 403.
- **Content.** A needs-attention list, stage counts per section, upcoming
  issues against the five-article minimum, and the year's in-house share.
- **Role switcher.** Shown to users who hold several roles.

### 3a — Production stages

- **Copyedit and proof.** Both are versioned rounds. Staff upload a version,
  the author approves it or comments, and a new version is a new row. Proofs
  also need an editor's or proofreader's sign-off.
- **Guards.** Each production role reaches only its own steps, with 403 tests.
- **Galley.** The signed-off proof is copied to the public bucket at
  `galleys/<article-uuid>.pdf`.
- **DOI.** `DOI_PREFIX/agriome.v{volume}i{issue}.{n}` (default `10.XXXXX`),
  minted when the article is placed in an issue. Numbers are never reused, and
  the issue DOI is minted with its first article. **Nothing is deposited
  anywhere.**
- **Online first.** Publication goes through the publish gate. The article
  gains its volume, issue and pages when the issue is published.
- **UI.** Production pages for staff (next step, version history, live
  publish-gate result) and a production panel for authors.

### 3b — Gates and issues

- **Publish gate:** `PublicationService.assertPublishable(articleId)`. It
  throws a typed `PublishGateError` whose `failed` array names every failed
  check:
  - `reports` (fewer than the required reports in the final round);
  - `accept_decision`;
  - `doi`;
  - `declarations` (any null or blank);
  - `galley`;
  - `galley_reachable` (an anonymous GET of the public URL must return 200
    `application/pdf` with no redirect);
  - `publication_not_blocked`.

  It runs on every path to publication and changes nothing when it refuses.
- **Issue gate:** `IssuesService.assertIssuePublishable(issueId, override?)`.
- **In-house cap:** `PublicationService.assertInHouseCap(year)`, enforced on
  the accept decision for in-house submissions.
- **Issue countdown:** a daily BullMQ job that writes an alert row at 6, 4 and
  2 weeks out for a short issue and emails the EiC and Journal Managers once
  per threshold. It is idempotent.
- **Tests.** Every gate has a throws test for each failing condition and a
  passing test.

### 4a — OAI-PMH (`/oai`, also proxied at `<site>/oai`)

- **Verbs.** Identify, ListMetadataFormats, ListSets, ListIdentifiers,
  ListRecords, GetRecord.
- **Records.** `oai_dc` records for articles and notices, with one set per
  section.
- **Paging and dates.** Stateless resumption tokens with `completeListSize`
  and `cursor`. `from` and `until` work at day or second granularity.
- **Retractions.** A retracted article is a persistent deleted record.
- **Tests.** 20 integration tests cover every verb and error code.
- **Schema validation.** `tools/oai-validate.sh` validates live responses
  against the official OAI-PMH, `oai_dc`, oai-identifier and Dublin Core XML
  Schemas: **all nine response types validate**.
- **Found by validation.** `adminEmail` must be a real address, and the
  contact email is still a placeholder. OAI reports `MAIL_FROM` until it is
  set.
- **Not started.** Crossref, Scholar tags, DOAJ and preservation were not
  touched.

## New decisions

Full reasoning is in [`DECISIONS.md`](DECISIONS.md). Every new or changed
decision, one line each:

**Infrastructure**
- D-002 *(updated)* — Docker fixed with `wsl --update` and a restart; checked against real MinIO, Mailpit and Redis.
- D-003 — The compose Postgres host port is configurable; this machine uses 5433 because a local PostgreSQL 17 service holds 5432.

**2a — Public portal**
- D-100 — Every public page is server-rendered per request from session-free `/public/*` api routes.
- D-101 — Page content is markdown in `site_pages`, rendered with raw HTML escaped, safe link schemes only, and no images.
- D-102 — Twelve policies (the plan's eleven plus peer review), each at its own URL. The text was drafted and is marked for EiC approval.
- D-103 — ISSN, publisher, address, contact email, funding source and preservation provider are placeholders, never values.
- D-104 — The editorial board lists only editors with `board_listed_at` (written consent), with degrees, affiliation and ORCID, and no email.
- D-105 — The public article payload is an allowlist; a test caught an early leak of internal columns.
- D-106 — Article URLs use the DOI suffix (`/articles/agriome.v1i2.3`); issues use `/issues/<volume>/<number>`.
- D-107 — Search is Postgres full-text (english plus simple), with weighted fields, published articles only, and GIN indexing.
- D-108 — Brand palette as theme variables. Fonts are self-hosted, and base styles sit in `@layer base` so utilities win.
- D-109 — Lighthouse accessibility 100 everywhere; mobile verified at a true 390px emulation; the headless-screenshot clipping was a tool artefact.
- D-110 — The article model gains kind, links, notice fields, retraction and concern dates, position and search vector, plus editable article-type settings.
- D-111 — Article DOIs follow `…/agriome.v{v}i{i}.{n}`. Notice DOIs extend the original's (`.c1`, `.r`, `.e1`).
- D-112 — Galley links are built from `PUBLIC_FILES_URL`.

**2b — Admin portal**
- D-120 — There is one admin guard. Every action is justified and audited in-transaction, and only a site admin may act on site admins.
- D-121 — Users: create with a 72-hour password link (which verifies the email), edit, roles, suspend, reactivate, force reset, sign out everywhere, activity.
- D-122 — Merge moves every changeable reference and deactivates the duplicate (`merged_into_id`), because audit rows cannot change.
- D-123 — Board listing is an admin act recorded with the consent justification.
- D-124 — Freeze blocks every workflow write with 409 `frozen`. Reads, admin actions and the reminder skip still work.
- D-125 — A handling editor gains access outside their section; they must be an active editor and not an author.
- D-126 — A decision override bypasses the gates, is marked in the note and audit, and cancels open reviews. Published articles cannot be re-decided.
- D-127 — Withdraw cancels reviews. A publication block feeds the publish gate. A misconduct flag is visible to editors only.
- D-128 — Notices are new articles with their own DOI, published at once and linked. A retraction sets `retracted_at` and a second one is refused.
- D-129 — **BLOCKED:** re-triggering a failed deposit; no deposit integration exists until Phase 4.
- D-130 — Issues can be created, scheduled, assembled, removed only before a DOI, ordered and paginated, then published through the issue gate.
- D-131 — Configuration covers sections, article types (enforced), review-form wording only, settings, templates and pages, each audited before and after.
- D-132 — Thresholds come from settings. Required reports ≥ 2, articles per issue ≥ 5, in-house cap ≤ 10%. ISSNs are validated.
- D-133 — Templates are a registry with named placeholders. Overrides cannot introduce new placeholders, and From and no-Reply-To stay fixed in code.
- D-134 — The audit log has filters and a CSV export with formula neutralisation; it is read-only.
- D-135 — The admin UI is one generic justified-action form, with render tests for every page.

**2c — Dashboards**
- D-140 — Dashboards per role at `/journal/<role>`, scoped like the Phase 1 guards; a role the user lacks gets 403.
- D-141 — Content per role: what needs action, stage counts, upcoming issues against the minimum, and the in-house share.
- D-142 — The role switcher changes only the view; every api call is still authorised on its own.

**3a — Production stages**
- D-150 — Copyedit and proof are versioned rounds with author approval or comment; the history is kept.
- D-151 — Production roles: editors do everything, copyeditors handle copyedits, layout editors handle proofs and the galley, proofreaders sign off. Never an author of the paper.
- D-152 — Copyedits are .docx and proofs .pdf, magic-checked, private, not scrubbed, and never reviewer files.
- D-153 — The galley is the doubly signed-off proof, copied to `galleys/<uuid>.pdf`; it is public, at an unguessable URL, a few days before the page.
- D-154 — The article row exists from the start of production, with a pending slug.
- D-155 — The DOI is minted on placement in an issue, never changed or reused; the issue DOI comes with its first article. No deposits.
- D-156 — Online first goes through the publish gate; the article gains volume, issue and pages when the issue is published.
- D-157 — The production page shows the next step and the live publish-gate result.

**3b — Gates and issues**
- D-160 — `assertPublishable(articleId)` gives a typed error naming each failed check, plus `publication_not_blocked`, on every publication path.
- D-161 — The galley-reachable check is an anonymous GET with redirects not followed, requiring 200 `application/pdf`. It is mocked in tests and was real in the demo.
- D-162 — The issue gate is `assertIssuePublishable(issueId, override?)`; the override is audited separately.
- D-163 — The in-house cap is `assertInHouseCap(year)`, Karachi calendar year, in-house acceptances only. The strict reading is documented.
- D-164 — The issue countdown runs daily with alerts at 6, 4 and 2 weeks, is idempotent, and sends one email per threshold.
- D-165 — Corrections and retractions were built in 2b and ticked as the Phase 3 item.

**4a — OAI-PMH**
- D-170 — Phase 4 work was limited to OAI-PMH; no external deposits.
- D-171 — `/oai` accepts GET and POST, covers all six verbs, and returns spec-conformant errors.
- D-172 — Records are articles and notices, with identifiers `oai:agriome.org:<DOI suffix>` and second-granularity datestamps.
- D-173 — A retracted article is a persistent deleted record; its notice links to it.
- D-174 — Sets are the sections; a notice takes its original's section.
- D-175 — The Dublin Core mapping is documented field by field.
- D-176 — Resumption tokens are stateless, 100 records a page, with every error case handled.
- D-177 — `adminEmail` falls back to `MAIL_FROM` while the contact email is a placeholder.
- D-178 — Tests cover every verb, and live responses validate against the official XSDs. The online validator and nightly harvest need staging.

## Tests and coverage

All green on the compose Postgres.

| Package | Tests | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: | ---: |
| `apps/api` | 262 (+4 opt-in infra) | 92.8% | 83.1% | 97.0% | 97.1% |
| `apps/web` | 39 | 68.5%¹ | 55.0%¹ | 74.6%¹ | 73.0%¹ |
| `packages/shared` | 31 | 96.8% | 64.5% | 77.8% | 96.7% |
| `packages/db` | 17 | 63.2%² | 47.1% | 75.0% | 63.5% |
| **Total** | **349** (+4) | | | | |

¹ Of the files the web tests import: every public, admin, dashboard and
production page has a render test, but client-side interactions are untested
until Playwright in Phase 5.
² Unit tests only. The runner's database paths run for real in the api test
setup and the CI migration job.

The api tests by file:

| File | Tests | What they cover |
| --- | ---: | --- |
| `test/admin.spec.ts` | 47 | every admin action asserts its audit row; admin guard 403 for author, EiC, reviewer and section editor |
| `src/workflow/gates.spec.ts` | 36 | every gate, a throws test per failing condition, and a pass |
| `test/auth.spec.ts` | 35 | auth, MFA, sessions, roles (now justified) |
| `test/editorial.spec.ts` | 27 | Phase 1 screening and review |
| `test/submission.spec.ts` | 27 | Phase 1 submission |
| `test/oai.spec.ts` | 20 | every verb and error code |
| `test/lifecycle.spec.ts` | 16 | decisions, revisions, the Phase 1 end-to-end flow |
| `test/production.spec.ts` | 13 | production flow, production guard 403s, DOI minting, publish gate over HTTP |
| `test/public.spec.ts` | 12 | every public endpoint, placeholders, consent-gated board, search, no private fields |
| `test/isolation.spec.ts` | 9 | **Phase 1 reviewer and author JSON-walk isolation — still green** |
| `test/dashboards.spec.ts` | 8 | dashboards, 403 for roles not held, scoping |
| `src/submissions/scrubber.spec.ts` | 6 | scrubber |
| `test/caps-and-countdown.spec.ts` | 2 | in-house cap at acceptance, issue countdown |
| config, health | 4 | |
| `test/infra.spec.ts` | 4, opt-in | real MinIO, Mailpit and Redis |

The web tests are 16 public-route render tests, 12 admin-page tests, 5
dashboard tests, 2 production-page tests and 4 markdown-sanitiser tests.

## Lighthouse

Lighthouse 13.5, accessibility only, mobile emulation, Chrome, final build.
**100 on all 16 pages checked:**

- `/`
- aims and scope, editorial board, contact
- `/policies` and a policy page
- author guidelines, article types, submission checklist
- `/issues` and an issue page
- a retracted article and its retraction notice
- search
- login and register

The first run scored 89–92. Contrast (an unlayered link colour), tap-target
size and heading order were fixed (D-109). The admin and workflow pages sit
behind sign-in and MFA and were not audited.

## BLOCKED and unticked

**BLOCKED**
- **Phase 2, admin portal: "re-trigger a failed deposit".** No deposit
  integration exists. Crossref, DOAJ and preservation deposits are Phase 4,
  need real credentials, and may only run in production (CLAUDE.md). The rest
  of that checklist line is built and ticked; the line was split so this
  clause could be marked on its own (D-129).

**Unticked, outside this run's scope**
- Phase 4 OAI: "Open Archives validator run against staging in CI" and
  "nightly harvest job". Both need a public staging URL. Schema validation was
  done locally instead (D-178).
- Phase 0: "Staging VPS provisioned". The Phase 2 and 3 exit gates are
  defined on staging.

**Built but needing someone else's input**
- **Dr Chachar:**
  - all twelve policy texts and the author guidelines (marked
    `[DRAFT — needs EiC approval]`);
  - the section abbreviations (D-030), the checklist wording (D-037) and the
    letter and email templates.
- **Real values to replace the placeholders**, in the admin portal under
  Configuration → Settings:
  - ISSNs (online and print);
  - publisher name and street address, and city;
  - contact email (OAI `adminEmail` uses it once it is a valid address);
  - funding source;
  - preservation provider (in the archiving policy text).
- **Editorial board.** No one appears until an admin records written consent
  for each member.

**Known limitations**
- A galley is publicly readable, at an unguessable URL, from the moment it is
  produced, a few days before its article page (D-153).
- The in-house cap is read strictly: the first acceptance of a year cannot be
  in-house (D-163). The audited admin override is the escape hatch.
- Countdown alerts go out by email and appear on the EiC dashboard's issue
  list; there is no separate alerts screen.
- Interactive UI flows have no browser tests yet (Playwright is Phase 5). The
  same paths are covered by api tests and by the automated end-to-end demo.

## Demo: from a fresh database to a published article in a published issue, then its retraction

Two ways to run it. The **automated** version is a script that walks the whole
path through the api in about 20 seconds. The **manual** version is for a
demonstration to Dr Chachar through the web app. Both were run on this machine
against a fresh compose stack. The automated run's output is reproduced at the
end.

### 0. A fresh stack

```sh
docker compose down -v          # wipes Postgres, MinIO and Redis volumes
docker compose up -d            # Postgres, Redis, MinIO (+ buckets), Mailpit
cp .env.example .env            # if not already; set POSTGRES_PORT and URLs if 5432 is taken (README)
pnpm install
pnpm db:migrate                 # 8 migrations
pnpm build
node apps/api/dist/main.js &    # api on :4000 (jobs on: reminders hourly, issue countdown daily)
(cd apps/web && npx next start -p 3000) &   # web on :3000
```

Mailpit is at http://localhost:8025; every email in the demo lands there.

### Automated

```sh
pnpm --filter @agriome/api demo:e2e
```

It creates the users with the CLI and performs each step below through the
api, checking it as it goes, including an anonymous GET of the galley from
real MinIO.

### Manual

**1. Staff and reviewers** (the ORCID iDs are valid test values):

```sh
pnpm --filter @agriome/api user:create --email eic@demo.example --password 'demo passphrase one' \
  --given Demo --family Editor-in-Chief --orcid 0000-0003-0000-1006 --affiliation Agriome \
  --role editor_in_chief --role journal_manager
pnpm --filter @agriome/api user:create --email se@demo.example --password 'demo passphrase two' \
  --given Demo --family Section-Editor --orcid 0000-0003-0000-1014 --affiliation Agriome \
  --role section_editor --section crop-genetics-genomics
pnpm --filter @agriome/api user:create --email r1@demo.example --password 'demo passphrase three' \
  --given First --family Reviewer --orcid 0000-0003-0000-1022 --affiliation 'Rothamsted Research' \
  --country GB --role reviewer --interests 'wheat genetics,drought'
pnpm --filter @agriome/api user:create --email r2@demo.example --password 'demo passphrase four' \
  --given Second --family Reviewer --orcid 0000-0003-0000-1030 --affiliation CIMMYT \
  --country MX --role reviewer --interests 'wheat genetics,GWAS'
pnpm --filter @agriome/api user:create --email ce@demo.example --password 'demo passphrase five' \
  --given Copy --family Editor --orcid 0000-0003-0000-1049 --affiliation Agriome --role copyeditor
pnpm --filter @agriome/api user:create --email le@demo.example --password 'demo passphrase six' \
  --given Layout --family Editor --orcid 0000-0003-0000-1057 --affiliation Agriome --role layout_editor
pnpm --filter @agriome/api user:create --email pr@demo.example --password 'demo passphrase seven' \
  --given Proof --family Reader --orcid 0000-0003-0000-1065 --affiliation Agriome --role proofreader
```

Every staff member enrols in two-factor authentication at first sign-in: scan
the QR code, or run `pnpm --filter @agriome/api totp --email <address>` for
the current code. Reviewers and authors are not asked.

**2. Author.** Register at http://localhost:3000/register with ORCID
`0000-0003-0000-1073`. Confirm the address from the Mailpit email.

**3. Submission.** Go to `/submit`:
1. Section: Crop genetics and genomics. Type: Research article.
2. Title, abstract (up to 250 words) and three keywords; the author is the
   corresponding author.
3. A .docx as the anonymised manuscript (its document properties are stripped
   on upload), and a .pdf as the title page.
4. Fill in every declaration.
5. Tick every checklist item and submit. The reference is `AGR-2026-0001`.

**4. Screening** (as `se@`). Go to Editorial and open the submission:
1. Record similarity 25 / 3, then press Send to review: it is refused.
2. Record 8 / 2 and send it to review.

**5. Two reviewers.** Search `wheat`, invite both. Each reviewer signs in,
opens the emailed link, accepts, downloads `manuscript-round-1.docx`, and
submits a report recommending Accept.

**6. Decision** (as `se@`). The two reports appear side by side. Choose
Accept and send the letter.

**7. Production.** Go to Production and open the article:
1. `se@` presses **Start production**.
2. `ce@` uploads a copyedited .docx.
3. The author approves it on their submission page (or asks for changes, and
   `ce@` uploads version 2).
4. `se@` presses **Start proofreading**.
5. `le@` uploads a proof .pdf.
6. The author approves it.
7. `pr@` presses **Sign off**.
8. `le@` presses **Publish the galley**. The galley is now public at
   `http://localhost:9000/agriome-public/galleys/<uuid>.pdf`.

**8. Issue and DOI** (as `eic@`). Go to Admin → Issues:
1. Create Vol. 1, No. 1, 2027, scheduled 2027-03-31, and set it *in
   preparation*.
2. Under Add articles, add the article. The DOI `10.XXXXX/agriome.v1i1.1` is
   minted, and the production page's publish gate shows every check passing.

**9. Online first** (as `se@`). On the production page, press **Publish
online first**. `/articles/agriome.v1i1.1` is live, marked "Online first", and
the author is emailed.

**10. Publish the issue** (as `eic@`). On the issue page:
1. Set pages 1–14 and save.
2. Press **Publish this issue**. It is refused: one research article, and
   five are required.
3. Use **Publish with fewer than the minimum** with a justification. The
   issue is published, the article now shows Vol. 1, No. 1, pp. 1–14, and the
   override is in the audit log with its own justification.

**11. Retraction** (as `eic@`). Go to Admin → Published articles. Use
**Publish a notice** on the article: kind Retraction, the notice text, a
justification.
- `/articles/agriome.v1i1.1` keeps its text under a red RETRACTED banner,
  linking to the notice.
- The notice `/articles/agriome.v1i1.1.r` (DOI `10.XXXXX/agriome.v1i1.1.r`)
  links back.
- `/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:agriome.org:agriome.v1i1.1`
  reports the record as deleted.

**12. The record.** Go to Admin → Audit log and filter by the submission id:
every step, by whom, in which role, with every admin justification. Export it
as CSV.

### Output of the automated run on this machine (fresh database)

```
01. created the Editor-in-Chief/Journal Manager, a section editor, two reviewers and production staff
02. author registered and confirmed the email address via Mailpit
03. submitted AGR-2026-0001; the manuscript was scrubbed and stored in MinIO
04. section editor enrolled in MFA, screened (similarity 8%/2%), sent to review and invited two reviewers
05. both reviewers accepted from the emailed link and submitted reports
06. section editor accepted the manuscript
07. copyedit approved, proof signed off by author and proofreader; galley public at http://localhost:9000/agriome-public/galleys/28aa8181-….pdf (anonymous GET: 200 application/pdf)
08. placed in Vol. 1, No. 1: DOI 10.XXXXX/agriome.v1i1.1; publish gate passes, including the live galley check
09. published online first (no volume/issue yet)
10. issue gate refused one research article; published with an audited override — the article now shows Vol. 1, No. 1, pp. 1–14
11. retracted: notice 10.XXXXX/agriome.v1i1.1.r published and linked; original still online with retracted_at set; OAI reports it deleted
```

Mailpit caught 21 messages over the run, each from
`Agriome <noreply@agriome.org>`: confirmation, invitations, notices, the
decision, production steps, publication, and the retraction notice. The web
pages for the retracted article, the notice, the issue, search and `/oai`
all rendered.

## Before the Phase 2 and 3 exit gates

1. **Staging and CI.** Push to a remote so CI runs; it has never run. Then
   provision staging (Phase 0, 0.5).
2. **Content.** Dr Chachar approves or edits the drafted policy texts and
   author guidelines from the admin portal, and the placeholders are replaced
   as real values arrive.
3. **Demo.** Run this demo on staging: the Phase 3 exit gate is exactly this
   path, and the Phase 2 exit gate adds the DOAJ site checkpoints and the
   admin actions.
