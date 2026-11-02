# Journal Delivery Plan

Last updated: 2026-10-29 · Owner: Uzair · **Revision 2** — incorporates Dr Chachar's JBI prototype (see `AUDIT_JBI_PROTOTYPE.md`)

## Summary

The journal — working name **Journal of Bioscience Integration (JBI)**, pending R1 confirmation; previously Agriome — goes live once nine phases are complete. The engineering phases are paced by Uzair; the first issue publishes when the SECP registration, board recruitment and five accepted manuscripts are in place, which gate going live and are not engineering.

The build is a custom portal: Next.js (SSR), NestJS, PostgreSQL, Redis + BullMQ, S3-compatible object storage, Caddy. No OJS. Three route groups in one deployment — public site, editorial workflow, admin.

Nine phases, each with an entry gate and an exit gate. **Phase 1R is new in revision 2**: it reconciles the built system with the prototype and is the only phase with open requirement questions (R1–R9 in the audit). A phase does not start until the previous one's exit gate is signed off. The tracking table at the end is the single source of truth for status; update it, not this prose.

**Non-negotiables carried through every phase:** every article passes the publish gate (two reviews, accept decision, DOI resolving, Crossref confirmed, Scholar tags validated, public PDF) or it does not publish; every issue has five research articles or it does not publish; the audit log is append-only; reviewer identity never reaches an author; author identity never reaches a reviewer while the double-blind setting is on.

## Phase map

```
  0 Foundations ◆──▶ 1 Core workflow ◆──▶ 2 Portals ◆──▶ 3 Publishing ◆──▶ 4 Compliance
       (done)              (done)            (done)           (done)         (done, mocks)
                                                                                    │
                                                                                    ◆
  7 Go-live ◀──◆ 6 Beta ◀──◆ 5 Testing ◀──◆ 1R Reconcile with prototype ◀───────────┘
                                                  ▲
                                          R1–R9 confirmed by Dr Chachar
     ▲
     ┊ gates phase 7
  ┌──┴──────────────────────────────────────────────────────────────┐
  │ In parallel, non-engineering: SECP society · ISSN · 18 board    │
  │ members · 60 reviewers · 5 manuscripts per issue                │
  └─────────────────────────────────────────────────────────────────┘

  Phase 8, maintenance and roadmap, runs from go-live onward.
  ◆ = exit gate signed before the next phase starts.
```

Phases 0–4 are built. Phase 1R absorbs every change the prototype introduced, then Phase 5 re-tests the whole system. Engineering runs left to right on the top row, then right to left on the bottom. The band underneath is Dr Chachar's track; it has no engineering content and it alone decides when phase 7 can start.

## Phase 0 — Foundations

**Duration:** the engineering items are short; the legal track runs 2–4 months in parallel and gates Phase 7, not Phase 1.

**Entry gate:** none. Start now.

**Exit gate:** Dr Chachar has signed off §2.2, §2.3, §2.4 and §5.7 of the requirements doc; repository exists; CI runs; domain bought.

### Decisions and sign-offs (Dr Chachar)

- [ ] Approve journal name `Agriome` after ISSN Portal, IPNI, DOAJ, Scopus and WoS checks come back clean
- [ ] Approve the seven sections and their scope text
- [ ] Approve article types and word limits
- [ ] Approve the review form fields (originality, design, statistics, conclusions, clarity, 1–5) — changing these after launch means a migration and inconsistent historical reports
- [ ] Approve similarity thresholds (19% total / 5% single source)
- [ ] Approve all policy text: ethics, authorship, COI, corrections, data, AI, fees, complaints
- [ ] Decide his own role: EiC (gives up Agriome as a venue for his own papers under HEC rules) or Founding Editor with a Pakistan-based EiC
- [ ] State the funding source for operating costs — DOAJ requires it on the site

### Legal and registrations (non-engineering, start immediately)

- [ ] SECP Section 42 society: name reservation → licence → incorporation. 2–4 months. **Gates HEC and DOAJ entirely.**
- [ ] FBR NTN and bank account in the society's name
- [ ] Memorandum lists "publication of scholarly research journals" as an object
- [ ] ISSN application to the ISSN International Centre via the ISSN Portal (Pakistan has no national centre). Print + online + ISSN-L. 4–8 weeks.
- [ ] Domain `agriome.org`, 5 years, registrar lock, WHOIS privacy
- [ ] Transactional email account (Amazon SES or Postmark) with SPF, DKIM, DMARC on the domain
- [ ] Crossref membership application; check GEM programme eligibility first (may waive the annual fee)
- [ ] Preservation provider chosen: Portico or CLOCKSS. Budget for it.

### Engineering setup

- [ ] Monorepo: `apps/web` (Next.js), `apps/api` (NestJS), `packages/shared` (types, validators), `packages/db` (migrations)
- [x] Docker Compose for local: Postgres 15, Redis, MinIO, Mailpit — verified 2026-11-02: full suite with the infra tests, and the demo end to end (D-300)
- [ ] CI: typecheck, lint, unit, migration dry-run on every PR
- [ ] `REQUIREMENTS.md` and `CLAUDE.md` committed at the root
- [ ] Initial migration applied (the schema already written)
- [ ] Staging VPS provisioned (Hetzner, 4 vCPU / 8 GB), Caddy with TLS

## Phase 1 — Core workflow

**Duration:** the longest engineering phase; four sub-stages below, in order.

**Entry gate:** Phase 0 exit gate signed.

**Exit gate:** a manuscript can be submitted, screened, reviewed by two people, decided, revised and accepted end-to-end on staging, with every step in the audit log. Demonstrated to Dr Chachar.

### 1a — Identity and access

- [ ] Auth: email + password, email verification, password reset, session management
- [ ] MFA (TOTP) mandatory for every editorial role
- [ ] Role model from the schema: journal-wide roles and section-scoped roles
- [ ] Guards: section editor cannot reach another section; author cannot reach another author's submission; reviewer cannot reach an unassigned manuscript. **Each guard gets a test that asserts the 403.**
- [ ] Self-registration limited to Author and Reader. Everything else granted by a Journal Manager.
- [ ] ORCID validation on every account
- [ ] Audit event emitted on every auth action

### 1b — Submission

- [ ] Five-step wizard: section + type → metadata + contributors → files → declarations → checklist + confirm
- [ ] ORCID required for every contributor
- [ ] File upload to private bucket, signed URLs only, SHA-256 recorded
- [ ] **Metadata scrubber:** strips document properties from .docx on ingest, records a scrub report. File is not releasable to a reviewer until `metadata_scrubbed_at` is set.
- [ ] Human-readable reference generated (AGR-YYYY-NNNN); UUID stays the URL key
- [ ] `is_in_house` set automatically if submitter holds an editorial role
- [ ] Submission confirmation email

### 1c — Screening and reviewer management

- [ ] Screening queue for section editors and EiC
- [ ] Similarity check: manual entry of total and max-source percentages in year 1; block move to review when over threshold
- [ ] Desk-reject with letter template
- [ ] Reviewer search by `reviewing_interests`, affiliation, country, past load
- [ ] COI check on assignment: same institution as any contributor, or co-authorship in last 3 years → blocked
- [ ] Invitation email, accept/decline links, response due 7 days
- [ ] Replacement flow: cancel or mark unresponsive, invite another, history retained
- [ ] Reminder scheduler: before due, after due, escalation to editor

### 1d — Review and decision

- [ ] Review form from the approved fields; author-visible and editor-only comments in separate columns
- [ ] Reviewer view strips all contributor data. **Serializer test asserts no contributor fields in reviewer payload.**
- [ ] Author view strips all reviewer identity. **Serializer test asserts no reviewer fields in author payload.**
- [ ] Email headers: all outbound mail from `noreply@agriome.org`; no reply-to that exposes a person
- [ ] Decision screen: reports side by side, recommendation summary, decision + letter
- [ ] Revision round: new round row, author uploads revision + response, same reviewers re-invited by default
- [ ] Audit log complete: every assignment, report, decision, file, with actor and timestamp
- [ ] Audit export: reports and decisions for a submission as a single PDF for HEC

## Phase 2 — Public portal and admin portal

**Duration:** three portals, built in the order below.

**Entry gate:** Phase 1 exit gate signed.

**Exit gate:** the public site passes every DOAJ site checkpoint on staging; an admin can suspend a user, freeze a submission and retract an article from the admin portal with the action in the audit log.

### Public portal (`agriome.org`)

- [ ] SSR on every page — Scholar and DOAJ crawl HTML, not JavaScript
- [ ] Home, aims and scope, editorial board (name, affiliation, ORCID, photo optional), contact with full street address
- [ ] One route per policy page: ethics, authorship, COI, plagiarism, corrections, data, AI, fees, complaints, licensing, archiving. **Distinct URLs — DOAJ scores a combined page lower.**
- [ ] Author guidelines, article types, submission checklist
- [ ] Issue archive, issue page, article page with abstract, authors, DOI, licence, PDF link
- [ ] Search across title, abstract, keywords, authors
- [ ] ISSN displayed in the footer of every page, print and online separately
- [ ] Brand applied: palette and type from §8.1 of the requirements
- [ ] Mobile layout verified
- [ ] Lighthouse accessibility ≥ 90

### Admin portal (`agriome.org/admin`)

- [ ] Users: list, search, create, assign and revoke roles per section, suspend, reactivate, force password reset, revoke sessions, view activity log, merge duplicates
- [ ] Submissions: view all regardless of stage, suspend (freeze), withdraw, reassign section or editor, override decision with mandatory justification, hard-block publication, flag misconduct
- [ ] Published articles: correction, retraction, expression of concern — original stays online with watermark and a separate citable notice; re-trigger a failed deposit
- [ ] Issues: create, schedule, assemble, reorder, publish; blocked under five research articles unless overridden with justification
- [ ] Configuration: sections, article types, review form fields, thresholds, email templates, policy pages (markdown editor)
- [ ] Audit log: searchable, filterable, exportable; read-only
- [ ] Every admin action is itself an audit event with the justification text

### Workflow portal (`agriome.org/journal`)

- [ ] Dashboards per role: author (my submissions), reviewer (my reviews, due dates), section editor (my section's queue), EiC (everything, with stage counts)
- [ ] Role switcher for users holding more than one role

## Phase 3 — Production and publishing

**Duration:** short; the gates are the substance.

**Entry gate:** Phase 2 exit gate signed.

**Exit gate:** an accepted manuscript moves through copyedit and proof to a published article page with a PDF galley, in a published issue, on staging.

- [ ] Copyediting stage: copyeditor uploads edited file, author approves or comments
- [ ] Proofing stage: layout editor uploads galley PDF, author and editor sign off
- [ ] Galley stored in the **public** bucket; must be reachable unauthenticated (Scholar requirement)
- [ ] DOI minting: `10.PREFIX/agriome.vXiY.N`, stored on the article before any deposit
- [ ] Issue assembly: assign articles, order, set pages, assign issue DOI
- [ ] Online-first: an accepted article publishes with a DOI before its issue closes, then gains volume/issue/pages when the issue publishes
- [ ] **Publish gate** implemented as one function. Blocks on: fewer than 2 submitted reports in the final round, no accept decision, missing DOI, any declaration null, no galley, galley not publicly reachable. Throws; state does not change.
- [ ] **Issue gate:** fewer than 5 research articles → blocked. Override requires admin justification and is audited.
- [ ] In-house cap: block acceptance when it would push the calendar year over 10%
- [ ] Issue countdown job: alert at 6, 4 and 2 weeks when an issue is short
- [ ] Correction, retraction and expression-of-concern flows produce a new citable item with its own DOI, linked both ways

## Phase 4 — Compliance interfaces

**Duration:** five interfaces, each with its own validator.

**Entry gate:** Phase 3 exit gate signed; Crossref membership active with a prefix; preservation provider contracted.

**Exit gate:** every validator below is green in CI and the publish gate includes every deposit check.

### Google Scholar `citation_*` tags

- [ ] Reference fixture: copy the `<head>` of a live OJS journal article and commit it as the known-good shape
- [ ] Tag emitter on the article page: title, author (one per contributor, `Last, First`), publication\_date, journal\_title, issn, volume, issue, firstpage, lastpage, doi, pdf\_url, language, abstract\_html\_url
- [ ] Snapshot test against the fixture; CI fails on drift
- [ ] `citation_pdf_url` fetched in the test: must return 200, `application/pdf`, no redirect, no auth
- [ ] Added to the publish gate
- [ ] Post-launch: Search Console verified; 30-day job checks Scholar for each DOI and alerts on absence

### Crossref

- [ ] XML builder for journal article deposits per Crossref schema; validated against the XSD before any send
- [ ] CI posts a sample to the Crossref **sandbox** on every build
- [ ] Live deposit job: POST, store batch id, poll submission log until success or failure, store result
- [ ] DOI resolution check after success: `doi.org/<doi>` must 302 to the article page
- [ ] Retry with backoff, then alert
- [ ] Added to the publish gate: article does not publish until deposit is confirmed

### OAI-PMH

- [ ] Controller implementing Identify, ListMetadataFormats, ListSets, ListIdentifiers, ListRecords, GetRecord
- [ ] Dublin Core (`oai_dc`) output mapped from articles; sets per section
- [ ] Resumption tokens, `from`/`until`, deleted-record support for retractions
- [ ] Open Archives validator run against staging in CI
- [ ] Nightly harvest job asserts record count matches `articles`

### DOAJ

- [ ] Article metadata export per DOAJ's schema; schema-validated
- [ ] Upload via DOAJ API after the journal is accepted into DOAJ (month 12+); until then, export only
- [ ] Deposit status stored; alert if absent 7 days after publish

### Preservation

- [ ] Deposit to Portico or CLOCKSS per article; receipt stored
- [ ] Alert if no receipt 14 days after publish

### Self-audit page

- [ ] `/admin/compliance`: every HEC and DOAJ checkpoint as a live green/red assertion — ISSN present, policies at distinct URLs, HTTPS, board members have affiliation and ORCID, last four issues on time, articles per issue, in-house %, deposit status per article
- [ ] Nightly job re-checks every published article against the full publish gate and alerts on drift

## Phase 1R — Reconcile with Dr Chachar's prototype

**Why this phase exists:** Dr Chachar delivered a working prototype (`reference/jbi-prototype/`) that answers the `[DRAFTED]` questions in `REQUIREMENTS.md` — mostly differently from our drafts. This phase ports his decisions and features into the built system without disturbing the gates, isolation and compliance work. Full comparison in `AUDIT_JBI_PROTOTYPE.md`.

**Entry gate:** Dr Chachar has answered R1–R9 in writing. R4 (access model) in particular — it decides whether DOAJ is in scope.

**Exit gate:** every item below ticked; all Phase 1–4 tests still green; the renamed journal passes the same name checks Agriome did.

### 1R.0 — Requirement confirmations (Dr Chachar, before any code)

- [x] R1 Name: Journal of Bioscience Integration? Verified clean on ISSN Portal, DOAJ, Scopus source list, WoS MJL, IPNI — the name is answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277); **the verification has not been done** (REQUIREMENTS §2.1 [OPEN], O3)
- [x] R2 Scope: the nine subject areas as listed in the prototype's `lib/constants.ts` — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277)
- [x] R3 Review model: single-anonymised (reviewer sees manuscript, not authors; author never sees reviewer) — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277); double-blind stays available
- [x] R4 Access model: open access / subscription / hybrid — **decides DOAJ** — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277): **still undecided**, held as `publishing_model = tbc`
- [x] R5 Licence: CC BY 4.0, or per-route — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277): per article, empty until set
- [x] R6 Fees: none / APC / to be confirmed — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277): `fees_status = tbc`
- [x] R7 Article types: the ten in the prototype — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277)
- [x] R8 Board mapping: EiC, Deputy, Associate, Section, Member → editorial board; Statistical and Ethics advisors → advisory board; Managing Editor → staff — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277)
- [x] R9 Review form: five scored fields + two text (ours) or recommendation + two text (his) — answered by the prototype, on Uzair’s instruction of 2026-10-31 (D-277): ours, with his recommendation enum alongside

### 1R.1 — Rename and rebrand (only after R1)

- [x] Global rename Agriome → confirmed name in code, docs, env, email templates, DOI suffix pattern, reference prefix (`AGR-` → `JBI-` or as confirmed) — D-279; issued `AGR-` references kept (D-281)
- [x] Brand assets from `reference/jbi-prototype/apps/web/public/brand/` into `apps/web/public/brand/`
- [x] Palette: adopt the prototype's if Dr Chachar prefers it; otherwise keep §8.1 — prototype palette and type adopted, with its dark mode (D-283)
- [x] Domain: buy the confirmed name's `.org`; `agriome.org` retained or released per Dr Chachar — **not engineering, not done here:** no JBI domain has been chosen; `agriome.org` is retained and still serves the site, mail and OAI identifiers (D-280)

### 1R.2 — Data model additions (new migration, never edit applied ones)

- [x] `users`: add `title`, `expertise text`, `wants_review boolean`, `wants_alerts boolean`
- [x] `sections`: replace the seven with the nine subject areas; each carries its sub-topic list as `jsonb` — migration 015 (D-284)
- [x] `article_type` enum: extend to the ten types — migrations 014–015 (D-285)
- [x] `submissions`: add `handling_editor_id`, `cover_letter`, `checklist jsonb`, `withdrawn_at`
- [x] `file_kind` enum: add `cover_letter`, `revised_tracked`, `revised_clean`, `review_attachment`, `article_pdf`
- [x] `review_assignments`: add `attachment_file_id`
- [x] New `submission_notes` (editor-only, in timeline) — or reuse `audit_events` with an `internal` flag
- [x] New `board_members` table per the prototype: role_group, name, affiliation, country, expertise, bio, profile_url, photo, ord, visible. Not tied to user accounts
- [x] New `announcements` table
- [x] New `contact_messages` table with `handled`
- [x] New `site_settings` key/value: `submissions_open`, `show_fees_page`, `site_notice`, `journal_info` (ISSN online/print, publisher, address, editorial email, frequency, publishing model)
- [x] `articles`: add `suspended_at`, `entered_manually boolean`
- [x] Setting `review_model` = `double_blind` | `single_anonymised`; default per R3 — `single_anonymised` (015, D-286, D-287); also `publishing_model` and `fees_status` = `tbc`, and `articles.licence` empty by default with an admin action to set it (D-288)

### 1R.3 — Workflow additions

- [x] Registration: "I am willing to review" checkbox; `expertise` field; feeds reviewer search
- [x] Submission: cover letter field; nine-item checklist from the prototype (all must be ticked); subject area + sub-topic selection (the lists themselves wait on R2)
- [x] Submission: author withdraw before decision; status `withdrawn`; audit event
- [x] Editor: assign handling editor as an explicit step; `with_editor` stage between `submitted` and `under_review`
- [x] Editor: people search by role, name, expertise; shows active review load
- [x] Editor: invite reviewer by email — creates account with `reviewer` role, sends set-password link, creates assignment
- [x] Editor: internal notes on a submission, shown in timeline, never serialised to author or reviewer
- [x] Editor: desk-reject as a distinct decision kind
- [x] Reviewer: upload one attachment with the report; author never sees it unless editor forwards
- [x] Author: revision upload takes tracked + clean + response-to-reviewers as three distinct file kinds
- [x] Author: timeline view of own submission — public events only
- [x] Review model setting: when `single_anonymised`, skip the scrubber gate but keep author-identity stripping in the reviewer serializer; isolation tests still run

### 1R.4 — Public site content and features

- [x] Port all policy and information text from the prototype pages: about, aims and scope, article types, submission guidelines, peer review, ethics, copyright, open access, indexing, fees, privacy, terms, accessibility. His text is approved; ours was draft — migration 016 (D-291 to D-293); archiving, which he has no text for, stays a draft (D-292)
- [x] Subject-areas section on aims and scope, rendered from `sections` with sub-topics (D-293)
- [x] Editorial board page renders from `board_members` grouped by role_group, ordered, visible only
- [x] Announcements / Journal updates page
- [x] Contact form → `contact_messages` → email to editorial address
- [x] Article page: "Cite this article" in APA, BibTeX, RIS
- [x] Fees page hidden when `show_fees_page` is false
- [x] Site-wide notice banner from `site_notice`
- [x] Submissions-closed state: submit button hidden, API rejects, when `submissions_open` is false
- [x] Indexing page reads ISSN from `journal_info`; shows "pending" until real (D-293)
- [x] If R4 = subscription or hybrid: open-access page rewritten; DOAJ export disabled behind a flag — the page states the `publishing_model` setting; the export answers 409 under subscription or hybrid (D-296)

### 1R.5 — Admin additions

- [x] Site settings panel: all `site_settings` keys editable, each change audited
- [x] Board members: CRUD, photo upload, reorder, show/hide
- [x] Announcements: CRUD, show/hide
- [x] Contact inbox: list, mark handled
- [x] Articles: manual entry form for back-content and editorials; `entered_manually` set; counts against in-house cap if any author is on the board
- [x] Articles: suspend/unsuspend (maps to our existing hard-block; keep one name)
- [x] Users: "reset link" button that shows the link on screen when SMTP is absent

### 1R.6 — Tests and docs

- [x] Every new endpoint: integration test
- [x] Every new admin action: audit_event assertion
- [x] Reviewer serializer test extended for attachments and notes — neither leaks
- [x] Author serializer test extended for notes and reviewer attachments — neither leaks
- [x] Withdraw: cannot withdraw after decision — throws test
- [x] Submissions-closed: API returns 403 — test
- [x] Phase 1–4 suites all green — counts in PHASE1R_REPORT.md; tests changed to fit the answers are listed in D-282, D-287, D-290 and D-297
- [x] `REQUIREMENTS.md` updated: every `[DRAFTED]` line that R1–R9 answered becomes `[STATED]` with his answer, or is struck
- [x] Commit per sub-stage: `phase-1r.1: rename`, `phase-1r.2: schema`, etc. — 1r.2 to 1r.5 in the partial run; 1r.1, 1r.2b, 1r.4b and 1r.6 in this one

## Phase 5 — Testing

**Duration:** continuous from Phase 1; a dedicated hardening pass at the end.

**Entry gate:** Phase 1R exit gate signed.

**Exit gate:** all suites green; penetration findings of high or critical severity closed; restore drill passed.

### Continuous (every PR, from Phase 1 onward)

- [x] Unit: services, guards, serializers, gate functions. Target 80% on `apps/api` — api 97.9% lines, 82.5% branches against the real stack (D-315)
- [x] Integration: every endpoint against a real Postgres in CI — the api suite runs on Postgres 15 (CI and compose); all 144 routes swept for 401/403 (D-312)
- [x] Migration dry-run on a seeded copy — dry-run fixed to run on a copy (H-3); 013–016 dry-run and applied on a seeded 012 database (D-308)
- [x] Compliance validators: Scholar snapshot, Crossref XSD + sandbox, OAI validator, DOAJ schema — Scholar, Crossref XSD, DOAJ schema and the OAI validator pass on the real stack; **the Crossref sandbox deposit is not run, for want of sandbox credentials** (D-317)

### Isolation tests (the ones that protect the journal)

- [x] Reviewer payload for any submission contains zero contributor fields — asserted by walking the JSON — isolation.spec "reviewer payload"
- [x] Author payload contains zero reviewer identity fields — isolation.spec "author payload"
- [x] Section editor requesting another section's submission → 403 — editorial.spec "reaches into another section, on every route"
- [x] Author requesting another author's submission → 403 — submission.spec "another author’s submission, on every route"
- [x] Reviewer requesting an unassigned submission → 403 — editorial.spec "an assignment that is not theirs"; workflow-1r.spec
- [x] File with `metadata_scrubbed_at` null is not served to a reviewer role — isolation.spec "refuses the title page and unscrubbed files to a reviewer (403)"
- [x] Scrubber test: upload a .docx with author name in properties, assert the served file has none — isolation.spec "serves the reviewer a manuscript with no author in its document properties"
- [x] Outbound email headers contain no personal reply-to — isolation.spec and the Mailpit infra test, against real SMTP
- [x] Signed URL for a private file expires and cannot be reused — infra.spec against real MinIO: expired URL and reused signature refused (H-8)

### Gate tests

- [x] Publish with one review → throws — gates.spec publishGate "throws with one review in the final round"
- [x] Publish with no DOI → throws — gates.spec and production.spec
- [x] Publish with Crossref unconfirmed → throws — gates.spec and deposits.spec
- [x] Publish with unreachable PDF → throws — gates.spec and production.spec
- [x] Issue with four research articles → blocked; override logs justification — gates.spec assertIssueGate; the override is audited (demo and Playwright)
- [x] Acceptance pushing in-house over 10% → blocked — gates.spec inHouseCapGate; caps-and-countdown.spec
- [x] Audit event UPDATE or DELETE → database raises — lifecycle.spec and admin.spec; also on the restored copy (D-314)

### End-to-end (Playwright)

- [x] Full lifecycle: register → submit → screen → assign two reviewers → both review → major revision → resubmit → accept → copyedit → proof → issue → publish → article page renders with tags — apps/web/e2e/lifecycle.e2e.ts in Chrome; production and issue through staff api sessions (D-316); found H-4
- [x] Reviewer declines, replacement invited, reminders fire on a clock-advanced test — decline and replacement in reviewers.e2e.ts; reminders on an advanced clock in editorial.spec (a browser cannot move the server clock)
- [x] Admin suspends a user mid-review; their session dies; assignment can be reassigned — reviewers.e2e.ts
- [x] Retraction: original stays, watermark shows, notice has its own DOI, OAI marks deleted — lifecycle.e2e.ts

### Hardening pass

- [x] Dependency audit, OWASP top-10 review, rate limiting on auth and upload — audit 18 → 10 advisories, 0 critical; body-parser and multer (high) eligible 2026-11-05 (D-304); SECURITY_REVIEW updated; limits probed on the real api
- [x] External penetration test or structured internal one with the findings tracked to closure — structured internal one (D-312), findings H-1 to H-8 in SECURITY_REVIEW.md; an external test is still advised before go-live
- [x] Load: 50 concurrent users submitting and reviewing — the ceiling is 30, this is margin — 0 failures in 3,735 requests after fixing lost mail (H-2); submit latency under the burst stays open (D-313)
- [ ] Backup: nightly `pg_dump` + bucket sync off-server; **restore drill onto a fresh VPS, journal loads** — **BLOCKED:** no VPS (tracking 0.5). Locally: backup, restore into a fresh database, the restored journal serves, and refusals checked (D-314)
- [ ] Log aggregation and alerting wired: deposit failures, gate failures, issue countdown, job queue depth — **BLOCKED:** needs the server and a chosen service. Email alerts for deposit failures, gate drift and the issue countdown exist; queue depth is not monitored

## Phase 6 — Beta

**Duration:** runs in parallel with the tail of board recruitment.

**Entry gate:** Phase 5 exit gate signed; at least 6 board members and 20 reviewers have accounts; SECP registration confirmed or imminent.

**Exit gate:** a full dry-run issue of five articles has gone through the real workflow with real board members on staging; every participant has given feedback; every blocking item is closed.

- [ ] Staging promoted to `beta.agriome.org`, real email, real domain, fake ISSN placeholder clearly labelled
- [ ] Dr Chachar and the section editors onboarded; walkthrough session recorded
- [ ] Dry-run issue: five internally-sourced manuscripts (board members' own drafts, or republished-with-permission work, clearly marked as test) submitted by real author accounts
- [ ] Real reviewers invited through the real email flow; reminders observed firing
- [ ] Every section editor handles at least one submission to decision
- [ ] Feedback captured per role in a single tracker; blocking vs non-blocking triaged by Uzair and Dr Chachar together
- [ ] Timings measured: submission wizard completion, first-decision days, reviewer response rate
- [ ] Policy pages read by at least two board members for accuracy
- [ ] Dry-run issue published on beta; article page validated against every Scholar tag; Crossref sandbox deposit confirmed; OAI validator green against beta
- [ ] Beta data wiped before go-live; test DOIs never deposited to Crossref production

## Phase 7 — Go-live

**Duration:** cutover is a day; the first live issue publishes when five articles are accepted through the real workflow.

**Entry gate (every item, no exceptions):**

- [ ] SECP Section 42 certificate in hand
- [ ] Both ISSNs assigned by the ISSN International Centre
- [ ] Crossref membership active, production credentials issued
- [ ] Preservation contract signed
- [ ] Full editorial board consented in writing, with affiliation and ORCID on the site
- [ ] Advisory board separate, no overlapping names
- [ ] Reviewer pool ≥ 60
- [ ] Dr Chachar's role decision recorded
- [ ] Funding source stated on the site
- [ ] Phase 6 exit gate signed

**Exit gate:** first live issue published with five research articles, every article passing the publish gate, DOIs resolving, OAI harvestable.

### Cutover

- [ ] Production VPS provisioned separately from staging; Caddy, TLS, HSTS
- [ ] Real ISSNs, real publisher name, real street address, real emails replace every placeholder — grep the codebase and the database for `0000-0000`, `[`, `placeholder`
- [ ] Production Crossref credentials in the secret store; sandbox credentials removed
- [ ] Production email domain verified; test message delivered to Gmail, Outlook and a Pakistani university domain without landing in spam
- [ ] Backups confirmed running against production; off-server copy verified
- [ ] Monitoring and alerting pointed at production; on-call contact is Uzair
- [ ] `/admin/compliance` fully green
- [ ] DNS cutover: `agriome.org` → production; `beta.` retired
- [ ] Submissions opened; announcement to the board and reviewer pool

### First live issue

- [ ] Five research articles accepted through the real workflow
- [ ] Issue published on the scheduled date — not early, not late
- [ ] Every DOI resolves within 24 hours
- [ ] OAI validator green against production
- [ ] Search Console shows article pages indexed
- [ ] 30-day Scholar check passes for every article
- [ ] Google Scholar inclusion request submitted
- [ ] ROAD listing requested via the ISSN Centre

### After the first issue

- [ ] HEC RGMS application prepared for the next annual call (typically autumn); reviewer reports and decisions exported from the audit log
- [ ] DOAJ application at 12 months of publishing or 10 articles, whichever first

## Phase 8 — Maintenance and roadmap

**Entry gate:** Phase 7 exit gate signed. Runs indefinitely.

### Recurring operations

| Task | Frequency | Owner |
| --- | --- | --- |
| Dependency updates and security patches | Weekly | Uzair |
| Verify off-server backup landed and is restorable | Weekly | Uzair |
| Review alert log: deposit failures, gate failures, queue depth | Daily, automated → weekly review | Uzair |
| `/admin/compliance` review | Weekly | Managing editor |
| Issue countdown check | 6, 4, 2 weeks before each issue, automated | Managing editor |
| OAI validator and Scholar snapshot in CI | Every deploy | Automated |
| Restore drill onto a fresh VPS | Quarterly | Uzair |
| Search for clone sites using the journal's title | Quarterly | Managing editor |
| Reviewer pool audit: remove dormant, recruit replacements | Twice a year | EiC |
| HEC recognition renewal | Annually, autumn call | EiC |
| DOAJ record update | On any policy or board change | Managing editor |
| Crossref membership renewal | January | Managing editor |
| Domain and TLS renewal check | Annually | Uzair |

### Roadmap — after the first live issue

| Feature | Trigger to build | Effort |
| --- | --- | --- |
| Similarity-check API integration (replaces manual entry) | After a budget for iThenticate or an alternative exists | 1 week |
| Editorial metrics dashboard: turnaround, acceptance rate, reviewer response, per section and per editor | Before the first HEC application | 2 weeks |
| JATS XML generation from accepted .docx | When PubMed Central becomes a target | 4 weeks |
| Reviewer recognition: certificates, annual reviewer list, PublonORCID review credit | After 50 completed reviews | 1 week |
| Author dashboard: citation counts from Crossref Event Data | After the first 20 published articles | 1 week |
| Special issues with guest editors, subject to the DOAJ 25% rule | When a guest editor proposes one | 2 weeks |
| Multi-language abstracts (Urdu) | If HEC or the board asks | 1 week |
| Full-text HTML rendering from JATS | After JATS exists | 2 weeks |
| Public API for article metadata | When an indexer or aggregator requests it | 1 week |
| Second journal on the same platform | When the society launches one | Built in Phase 9 |

## Phase 9 — Multi-journal platform

**Why this phase exists:** one installation hosts many journals. Each journal has its own domain, admin, board, policies, settings and compliance identifiers. A platform owner sits above all journals, and creates and bills them. JBI is the first journal; its data, URLs, DOIs, references and OAI identifiers are unchanged. Instructed by Uzair on 2026-11-02, ahead of the Phase 6 entry gate, which is still open; the instruction arrived truncated (D-318).

**Entry gate:** Uzair's instruction (2026-11-02).

**Exit gate:** every item below ticked; all suites green; two journals isolated from each other in every test; signed by Uzair.

### 9.1 — Architecture

- [x] `journals` table (slug, name, short code, primary and extra domains, status, plan, owner, trial end) with JBI seeded as the first journal — migration 018 (D-319)
- [x] `journal_id NOT NULL REFERENCES journals` with an index on every table holding journal data, backfilled to JBI; `users` stays global; `user_roles.journal_id`; `platform_admin` held on no journal — migrations 017–018 (D-319, D-323)
- [x] Tenant resolution from the Host: domain → journal; `?journal=` / `X-Journal` on localhost and the platform domain; unknown host 404 — Express middleware before every guard (D-321)
- [x] Every data access takes the journal as a required parameter, not a global; a test greps every query on a journal table for `journal_id` — `tenancy-lint.spec.ts`, 330+ statements, no exceptions; schema test in `tenancy.spec.ts` (D-322)
- [x] Guards, serializers, gates, jobs and compliance exports per journal; OAI-PMH one endpoint per journal, sets per section; Scholar tags, Crossref prefix, DOAJ, preservation and the self-audit page per journal (D-324)
- [x] File storage under `journals/<journal_id>/…` (D-324)
- [x] Email: per-journal From name and address, templates and links, platform defaults behind them (D-324)
- [x] Caddy on-demand TLS, the `ask` endpoint checking the domain belongs to a journal — `deploy/Caddyfile`, `/platform/tls/ask` (D-329); **not run on a server:** no VPS (tracking 0.5)

### 9.2 — Platform portal (`/platform`, platform_admin only)

- [x] Journals: list, create (name, slug, code, owner email → owner invited, trial starts), edit, suspend, reactivate, cancel (D-331)
- [x] Suspended journal: public site shows a suspended page, workflow 403, data retained (D-326)
- [x] Domains: add and remove per journal, DNS instructions (A record → server IP), verify by resolving the A record (D-329)
- [x] Billing: plans (prices, yearly prices, article and user limits), Stripe Checkout, webhooks for invoice.paid / payment_failed / subscription.deleted moving the journal's status, 30-day trial, 7-day grace then suspension, invoices per journal, manual mode without Stripe keys — **prices are placeholders** (D-320, D-327, D-328); **no Stripe account exercised:** the client is mocked in the tests
- [x] Dashboard: journals by status, MRR, trials ending this week, suspended for non-payment (D-331)
- [x] Audit: every platform action logged against its journal (D-331)

### 9.3 — Journal owner self-service

- [x] Public `/start`: name, slug, email, plan → journal in trial, owner account, set-password link, landing in the journal's `/admin` with a setup checklist (ISSN, sections, board, policies, domain) (D-325, D-330)
- [x] The owner sees and changes the plan, sees invoices, adds and verifies domains — `/admin/billing` (D-318)

### 9.4 — Tests and docs

- [x] Isolation between two journals: public reads, OAI, workflow, admin, users, files, composite keys — `tenancy.spec.ts`
- [x] Platform portal, domains, `/start`, owner self-service, plan limits — `platform.spec.ts`; Stripe mode end to end against a mock — `billing.spec.ts`
- [x] Every earlier suite green on the multi-journal schema — counts in PHASE9_REPORT.md
- [x] Decisions D-318 to D-331; this section; PHASE9_REPORT.md

## Tracking

This table is the source of truth. Update the status here; the phase sections above are the definition of done. No dates — each phase takes as long as it takes, and the next one does not start until the previous exit gate is signed.

| # | Milestone | Owner | Status |
| --- | --- | --- | --- |
| 0.1 | Dr Chachar signs off §2.2, §2.3, §2.4, §5.7 | Dr Chachar | Superseded by 1R.0 |
| 0.2 | SECP Section 42 application filed | Dr Chachar | Not started |
| 0.3 | ISSN application filed | Dr Chachar | Not started |
| 0.4 | Domain bought, email domain verified | Uzair | Done |
| 0.5 | Repo, CI, local stack, staging VPS | Uzair | In progress — staging VPS open |
| 1.1 | Auth, MFA, roles, guards with 403 tests | Uzair | Done |
| 1.2 | Submission wizard and metadata scrubber | Uzair | Done |
| 1.3 | Screening, reviewer search, COI check, invitations | Uzair | Done |
| 1.4 | Review form, isolation serializers, decisions, revision rounds | Uzair | Done |
| 1.5 | Phase 1 demo to Dr Chachar — exit gate | Both | Not started |
| 2.1 | Public portal, all policy routes, DOAJ checkpoints | Uzair | Done |
| 2.2 | Admin portal | Uzair | Done |
| 2.3 | Role dashboards | Uzair | Done |
| 3.1 | Production stages, galleys, DOI minting | Uzair | Done |
| 3.2 | Publish gate, issue gate, in-house cap | Uzair | Done |
| 4.1 | Scholar tags with fixture and snapshot test | Uzair | Done |
| 4.2 | Crossref deposit, sandbox in CI, polling | Uzair | Done |
| 4.3 | OAI-PMH with validator in CI | Uzair | Done |
| 4.4 | DOAJ export, preservation deposit, self-audit page | Uzair | Done (mocks) |
| 1R.0 | R1–R9 confirmed in writing | Dr Chachar | Done — answered by the prototype on Uzair’s instruction (D-277); name checks not yet run |
| 1R.1 | Rename and rebrand | Uzair | Done — domain still agriome.org until a JBI domain is bought (D-280) |
| 1R.2 | Schema additions | Uzair | Done |
| 1R.3 | Workflow additions | Uzair | Done |
| 1R.4 | Public content and features ported | Uzair | Done — archiving policy still a draft (D-292) |
| 1R.5 | Admin additions | Uzair | Done — manual-entry gate change awaits Uzair’s review (D-266) |
| 1R.6 | Tests, REQUIREMENTS.md updated, Phase 1R exit gate | Uzair | Done — exit gate signed by Uzair, 2026-11-02 |
| 5.1 | Isolation and gate test suites green | Uzair | Done — green against the real stack, 2026-11-02 |
| 5.2 | Penetration findings closed, restore drill passed | Uzair | Partly — internal findings H-1 to H-8 closed; body-parser/multer upgrade after 2026-11-05; local restore drill passed, VPS drill blocked on 0.5 |
| 6.1 | Six board members and 20 reviewers onboarded to beta | Dr Chachar | Not started |
| 6.2 | Dry-run issue published on beta | Both | Not started |
| 7.1 | All go-live entry gate items confirmed | Dr Chachar | Not started |
| 7.2 | Production cutover, submissions open | Uzair | Not started |
| 7.3 | First live issue published | Dr Chachar | Not started |
| 7.4 | HEC application submitted | Dr Chachar | Not started |
| 7.5 | DOAJ application submitted | Dr Chachar | Not started |
| 9.1 | Multi-journal architecture: schema, tenant resolution, scoping | Uzair | Done — 2026-11-02; Caddy on-demand TLS not yet run on a server (0.5) |
| 9.2 | Platform portal: journals, domains, billing, dashboard | Uzair | Done — manual billing tested live; Stripe mode against a mock; plan prices are placeholders (D-320) |
| 9.3 | Journal owner self-service: /start, plan, invoices, domains | Uzair | Done |
| 9.4 | Phase 9 tests and report, exit gate | Uzair | Done — exit gate awaits Uzair |

## Risks

| Risk | Likelihood | Impact | Fallback |
| --- | --- | --- | --- |
| SECP registration takes longer than 4 months | Medium | Blocks go-live; nothing else | Build continues on staging; go-live date moves. Pursue Registrar of Societies in parallel as a backup entity. |
| Fewer than 18 board members say yes | High | HEC and DOAJ both check board composition | Start invitations in Phase 0, not Phase 6. Target 30 invitations for 18 acceptances. Dr Chachar's own network first. |
| Fewer than 5 manuscripts per quarter | High | Issue cannot publish; HEC recognition fails | Commission review articles from board members' networks for issues 1–2. Themed inaugural issue. Never pad with weak papers. |
| Reviewers do not respond | High | First decision slips past 30 days | Pool of 60+ from day one; 5 invitations per manuscript; automated reminders; section editors chase personally after the second reminder. |
| Review form or sections change after launch | Medium | Migration plus inconsistent history | Sign-off in Phase 0 is a hard gate. No build starts without it. |
| Scholar does not index despite correct tags | Low | Articles unfindable | Fixture copied from a live journal; Search Console; 30-day DOI check; manual inclusion request after first issue. |
| Crossref deposit fails silently | Low | DOIs do not resolve | Polling job, resolution check, publish gate blocks until confirmed. By design this cannot be silent. |
| Identity leak to a reviewer or author | Low | Reputationally terminal | Serializer tests walk the JSON; scrubber tested; file release gated on scrub; email headers tested. Penetration test in Phase 5. |
| Uzair unavailable for a period | Medium | Maintenance stalls | Runbook in the repo; second engineer briefed before go-live; alerting routed to two people. |
| Hijacked clone site appears | Low | Authors submit to a fake | Quarterly search; registered name and address on every page; ISSN record points only at agriome.org. |
| Email lands in spam | Medium | Reviewers never see invitations | SPF, DKIM, DMARC from Phase 0; test to Gmail, Outlook and a .edu.pk domain before cutover. |

## Dependencies on Dr Chachar

Everything below is his alone. Engineering cannot substitute for any of it, and each one gates a phase.

| Dependency | Gates | Needed before |
| --- | --- | --- |
| Answer R1–R9 (name, scope, review model, access model, licence, fees, article types, board mapping, review form) | Phase 1R start | **Now — this is the critical path** |
| Decide his own role: EiC or Founding Editor | Phase 7 entry | Phase 7, but earlier is better |
| State the funding source | Phase 2 exit (DOAJ checkpoint) | Phase 2 exit |
| File SECP Section 42 | Phase 7 entry | File in Phase 0; certificate before Phase 7 |
| File ISSN application | Phase 7 entry | File in Phase 0; numbers before Phase 7 |
| Recruit editorial board: 18 consented in writing | Phase 6 entry (6 of them), Phase 7 entry (all) | 6 before Phase 6; 18 before Phase 7 |
| Recruit advisory board, separate names | Phase 7 entry | Phase 7 |
| Recruit reviewer pool: 60 minimum | Phase 6 entry (20), Phase 7 entry (60) | 20 before Phase 6; 60 before Phase 7 |
| Source 5 manuscripts for the dry-run issue | Phase 6 | Phase 6 |
| Source 5 manuscripts for the first live issue | Phase 7 exit | Phase 7 |
| Attend the Phase 1 demo and Phase 6 walkthrough | Phase 1 exit, Phase 6 | Phase 1 exit; Phase 6 |
| Submit HEC and DOAJ applications | Recognition | After the first live issue |
