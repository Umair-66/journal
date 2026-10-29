In progress (restore drill in CI; pen test and VPS drill need the server)

Last updated: 2026-10-21 · Owner: Uzair

## Summary

Agriome goes live as a working journal once eight phases are complete. The engineering phases are paced by Uzair; the first issue publishes when the SECP registration, board recruitment and five accepted manuscripts are in place, which gate going live and are not engineering.

The build is a custom portal: Next.js (SSR), NestJS, PostgreSQL, Redis + BullMQ, S3-compatible object storage, Caddy. No OJS. Three route groups in one deployment — public site, editorial workflow, admin.

Eight phases, each with an entry gate and an exit gate. A phase does not start until the previous one's exit gate is signed off. The tracking table at the end is the single source of truth for status; update it, not this prose.

**Non-negotiables carried through every phase:** every article passes the publish gate (two reviews, accept decision, DOI resolving, Crossref confirmed, Scholar tags validated, public PDF) or it does not publish; every issue has five research articles or it does not publish; the audit log is append-only; no file reaches a reviewer unscrubbed.

## Phase map

```
  0 Foundations ◆──▶ 1 Core workflow ◆──▶ 2 Portals ◆──▶ 3 Publishing
                                                              │
                                                              ◆
  7 Go-live ◀──◆ 6 Beta ◀──◆ 5 Testing ◀──◆ 4 Compliance ◀───┘
     ▲
     ┊ gates phase 7
  ┌──┴──────────────────────────────────────────────────────────────┐
  │ In parallel, non-engineering: SECP society · ISSN · 18 board    │
  │ members · 60 reviewers · 5 manuscripts per issue                │
  └─────────────────────────────────────────────────────────────────┘

  Phase 8, maintenance and roadmap, runs from go-live onward.
  ◆ = exit gate signed before the next phase starts.
```

Engineering runs top-left to bottom-left, one phase at a time. The band underneath is Dr Chachar's track; it has no engineering content and it alone decides when phase 7 can start.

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

- [x] Monorepo: `apps/web` (Next.js), `apps/api` (NestJS), `packages/shared` (types, validators), `packages/db` (migrations)
- [x] Docker Compose for local: Postgres 15, Redis, MinIO, Mailpit
- [x] CI: typecheck, lint, unit, migration dry-run on every PR
- [x] `REQUIREMENTS.md` and `CLAUDE.md` committed at the root
- [x] Initial migration applied (the schema already written)
- [ ] Staging VPS provisioned (Hetzner, 4 vCPU / 8 GB), Caddy with TLS

## Phase 1 — Core workflow

**Duration:** the longest engineering phase; four sub-stages below, in order.

**Entry gate:** Phase 0 exit gate signed.

**Exit gate:** a manuscript can be submitted, screened, reviewed by two people, decided, revised and accepted end-to-end on staging, with every step in the audit log. Demonstrated to Dr Chachar.

### 1a — Identity and access

- [x] Auth: email + password, email verification, password reset, session management
- [x] MFA (TOTP) mandatory for every editorial role
- [x] Role model from the schema: journal-wide roles and section-scoped roles
- [x] Guards: section editor cannot reach another section; author cannot reach another author's submission; reviewer cannot reach an unassigned manuscript. **Each guard gets a test that asserts the 403.**
- [x] Self-registration limited to Author and Reader. Everything else granted by a Journal Manager.
- [x] ORCID validation on every account
- [x] Audit event emitted on every auth action

### 1b — Submission

- [x] Five-step wizard: section + type → metadata + contributors → files → declarations → checklist + confirm
- [x] ORCID required for every contributor
- [x] File upload to private bucket, signed URLs only, SHA-256 recorded
- [x] **Metadata scrubber:** strips document properties from .docx on ingest, records a scrub report. File is not releasable to a reviewer until `metadata_scrubbed_at` is set.
- [x] Human-readable reference generated (AGR-YYYY-NNNN); UUID stays the URL key
- [x] `is_in_house` set automatically if submitter holds an editorial role
- [x] Submission confirmation email

### 1c — Screening and reviewer management

- [x] Screening queue for section editors and EiC
- [x] Similarity check: manual entry of total and max-source percentages in year 1; block move to review when over threshold
- [x] Desk-reject with letter template
- [x] Reviewer search by `reviewing_interests`, affiliation, country, past load
- [x] COI check on assignment: same institution as any contributor, or co-authorship in last 3 years → blocked
- [x] Invitation email, accept/decline links, response due 7 days
- [x] Replacement flow: cancel or mark unresponsive, invite another, history retained
- [x] Reminder scheduler: before due, after due, escalation to editor

### 1d — Review and decision

- [x] Review form from the approved fields; author-visible and editor-only comments in separate columns
- [x] Reviewer view strips all contributor data. **Serializer test asserts no contributor fields in reviewer payload.**
- [x] Author view strips all reviewer identity. **Serializer test asserts no reviewer fields in author payload.**
- [x] Email headers: all outbound mail from `noreply@agriome.org`; no reply-to that exposes a person
- [x] Decision screen: reports side by side, recommendation summary, decision + letter
- [x] Revision round: new round row, author uploads revision + response, same reviewers re-invited by default
- [x] Audit log complete: every assignment, report, decision, file, with actor and timestamp
- [x] Audit export: reports and decisions for a submission as a single PDF for HEC

## Phase 2 — Public portal and admin portal

**Duration:** three portals, built in the order below.

**Entry gate:** Phase 1 exit gate signed.

**Exit gate:** the public site passes every DOAJ site checkpoint on staging; an admin can suspend a user, freeze a submission and retract an article from the admin portal with the action in the audit log.

### Public portal (`agriome.org`)

- [x] SSR on every page — Scholar and DOAJ crawl HTML, not JavaScript
- [x] Home, aims and scope, editorial board (name, affiliation, ORCID, photo optional), contact with full street address
- [x] One route per policy page: ethics, authorship, COI, plagiarism, corrections, data, AI, fees, complaints, licensing, archiving. **Distinct URLs — DOAJ scores a combined page lower.**
- [x] Author guidelines, article types, submission checklist
- [x] Issue archive, issue page, article page with abstract, authors, DOI, licence, PDF link
- [x] Search across title, abstract, keywords, authors
- [x] ISSN displayed in the footer of every page, print and online separately
- [x] Brand applied: palette and type from §8.1 of the requirements
- [x] Mobile layout verified
- [x] Lighthouse accessibility ≥ 90

### Admin portal (`agriome.org/admin`)

- [x] Users: list, search, create, assign and revoke roles per section, suspend, reactivate, force password reset, revoke sessions, view activity log, merge duplicates
- [x] Submissions: view all regardless of stage, suspend (freeze), withdraw, reassign section or editor, override decision with mandatory justification, hard-block publication, flag misconduct
- [x] Published articles: correction, retraction, expression of concern — original stays online with watermark and a separate citable notice
- [x] Published articles: re-trigger a failed deposit (unblocked in Phase 4, D-202)
- [x] Issues: create, schedule, assemble, reorder, publish; blocked under five research articles unless overridden with justification
- [x] Configuration: sections, article types, review form fields, thresholds, email templates, policy pages (markdown editor)
- [x] Audit log: searchable, filterable, exportable; read-only
- [x] Every admin action is itself an audit event with the justification text

### Workflow portal (`agriome.org/journal`)

- [x] Dashboards per role: author (my submissions), reviewer (my reviews, due dates), section editor (my section's queue), EiC (everything, with stage counts)
- [x] Role switcher for users holding more than one role

## Phase 3 — Production and publishing

**Duration:** short; the gates are the substance.

**Entry gate:** Phase 2 exit gate signed.

**Exit gate:** an accepted manuscript moves through copyedit and proof to a published article page with a PDF galley, in a published issue, on staging.

- [x] Copyediting stage: copyeditor uploads edited file, author approves or comments
- [x] Proofing stage: layout editor uploads galley PDF, author and editor sign off
- [x] Galley stored in the **public** bucket; must be reachable unauthenticated (Scholar requirement)
- [x] DOI minting: `10.PREFIX/agriome.vXiY.N`, stored on the article before any deposit
- [x] Issue assembly: assign articles, order, set pages, assign issue DOI
- [x] Online-first: an accepted article publishes with a DOI before its issue closes, then gains volume/issue/pages when the issue publishes
- [x] **Publish gate** implemented as one function. Blocks on: fewer than 2 submitted reports in the final round, no accept decision, missing DOI, any declaration null, no galley, galley not publicly reachable. Throws; state does not change.
- [x] **Issue gate:** fewer than 5 research articles → blocked. Override requires admin justification and is audited.
- [x] In-house cap: block acceptance when it would push the calendar year over 10%
- [x] Issue countdown job: alert at 6, 4 and 2 weeks when an issue is short
- [x] Correction, retraction and expression-of-concern flows produce a new citable item with its own DOI, linked both ways

## Phase 4 — Compliance interfaces

**Duration:** five interfaces, each with its own validator.

**Entry gate:** Phase 3 exit gate signed; Crossref membership active with a prefix; preservation provider contracted.

**Exit gate:** every validator below is green in CI and the publish gate includes every deposit check.

### Google Scholar `citation_*` tags

- [x] Reference fixture: copy the `<head>` of a live OJS journal article and commit it as the known-good shape
- [x] Tag emitter on the article page: title, author (one per contributor, `Last, First`), publication\_date, journal\_title, issn, volume, issue, firstpage, lastpage, doi, pdf\_url, language, abstract\_html\_url
- [x] Snapshot test against the fixture; CI fails on drift
- [x] `citation_pdf_url` fetched in the test: must return 200, `application/pdf`, no redirect, no auth
- [x] Added to the publish gate
- [ ] Post-launch: Search Console verified; 30-day job checks Scholar for each DOI and alerts on absence

### Crossref

- [x] XML builder for journal article deposits per Crossref schema; validated against the XSD before any send
- [ ] BLOCKED: CI posts a sample to the Crossref **sandbox** on every build — needs sandbox credentials, which come with Crossref membership (D-190)
- [x] Live deposit job: POST, store batch id, poll submission log until success or failure, store result (against the mock client until credentials exist, D-190)
- [x] DOI resolution check after success: `doi.org/<doi>` must 302 to the article page (doi.org mocked in tests)
- [x] Retry with backoff, then alert
- [x] Added to the publish gate: article does not publish until deposit is confirmed

### OAI-PMH

- [x] Controller implementing Identify, ListMetadataFormats, ListSets, ListIdentifiers, ListRecords, GetRecord
- [x] Dublin Core (`oai_dc`) output mapped from articles; sets per section
- [x] Resumption tokens, `from`/`until`, deleted-record support for retractions
- [ ] Open Archives validator run against staging in CI
- [ ] Nightly harvest job asserts record count matches `articles`

### DOAJ

- [x] Article metadata export per DOAJ's schema; schema-validated
- [ ] BLOCKED: Upload via DOAJ API after the journal is accepted into DOAJ (month 12+); until then, export only — export built; upload needs DOAJ acceptance and an API key (D-200)
- [x] Deposit status stored; alert if absent 7 days after publish (starts when `doaj_accepted` is set, D-213)

### Preservation

- [x] Preservation client interface per article; receipt stored (mock provider, D-190)
- [ ] BLOCKED: Deposit to Portico or CLOCKSS — no provider contracted yet; the real client is written once one is (Phase 4 entry gate)
- [x] Alert if no receipt 14 days after publish

### Self-audit page

- [x] `/admin/compliance`: every HEC and DOAJ checkpoint as a live green/red assertion — ISSN present, policies at distinct URLs, HTTPS, board members have affiliation and ORCID, last four issues on time, articles per issue, in-house %, deposit status per article
- [x] Nightly job re-checks every published article against the full publish gate and alerts on drift

## Phase 5 — Testing

**Duration:** continuous from Phase 1; a dedicated hardening pass at the end.

**Entry gate:** Phase 4 exit gate signed.

**Exit gate:** all suites green; penetration findings of high or critical severity closed; restore drill passed.

### Continuous (every PR, from Phase 1 onward)

- [ ] Unit: services, guards, serializers, gate functions. Target 80% on `apps/api`
- [ ] Integration: every endpoint against a real Postgres in CI
- [ ] Migration dry-run on a seeded copy
- [ ] Compliance validators: Scholar snapshot, Crossref XSD + sandbox, OAI validator, DOAJ schema

### Isolation tests (the ones that protect the journal)

- [ ] Reviewer payload for any submission contains zero contributor fields — asserted by walking the JSON
- [ ] Author payload contains zero reviewer identity fields
- [ ] Section editor requesting another section's submission → 403
- [ ] Author requesting another author's submission → 403
- [ ] Reviewer requesting an unassigned submission → 403
- [ ] File with `metadata_scrubbed_at` null is not served to a reviewer role
- [ ] Scrubber test: upload a .docx with author name in properties, assert the served file has none
- [ ] Outbound email headers contain no personal reply-to
- [ ] Signed URL for a private file expires and cannot be reused

### Gate tests

- [x] Publish with one review → throws
- [x] Publish with no DOI → throws
- [x] Publish with Crossref unconfirmed → throws
- [x] Publish with unreachable PDF → throws
- [x] Issue with four research articles → blocked; override logs justification
- [x] Acceptance pushing in-house over 10% → blocked
- [x] Audit event UPDATE or DELETE → database raises

### End-to-end (Playwright)

- [ ] Full lifecycle: register → submit → screen → assign two reviewers → both review → major revision → resubmit → accept → copyedit → proof → issue → publish → article page renders with tags
- [ ] Reviewer declines, replacement invited, reminders fire on a clock-advanced test
- [ ] Admin suspends a user mid-review; their session dies; assignment can be reassigned
- [ ] Retraction: original stays, watermark shows, notice has its own DOI, OAI marks deleted

### Hardening pass

- [x] Dependency audit, OWASP top-10 review, rate limiting on auth and upload (SECURITY_REVIEW.md)
- [ ] External penetration test or structured internal one with the findings tracked to closure
- [ ] Load: 50 concurrent users submitting and reviewing — the ceiling is 30, this is margin
- [x] Backup and restore scripts (`scripts/backup.sh`, `restore.sh`), restore into a fresh database checked in CI (`restore-drill.sh`)
- [ ] BLOCKED: Backup: nightly `pg_dump` + bucket sync off-server; **restore drill onto a fresh VPS, journal loads** — needs the VPS and an off-site target (deploy/README §7)
- [ ] Log aggregation and alerting wired: deposit failures, gate failures, issue countdown, job queue depth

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
| Second journal on the same platform | When the society launches one | 3 weeks — multi-tenancy |

## Tracking

This table is the source of truth. Update the status here; the phase sections above are the definition of done. No dates — each phase takes as long as it takes, and the next one does not start until the previous exit gate is signed.

| # | Milestone | Owner | Status |
| --- | --- | --- | --- |
| 0.1 | Dr Chachar signs off §2.2, §2.3, §2.4, §5.7 | Dr Chachar | Done |
| 0.2 | SECP Section 42 application filed | Dr Chachar | Not started |
| 0.3 | ISSN application filed | Dr Chachar | Not started |
| 0.4 | Domain bought, email domain verified | Uzair | Not started |
| 0.5 | Repo, CI, local stack, staging VPS | Uzair | In progress |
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
| 4.1 | Scholar tags with fixture and snapshot test | Uzair | Done (post-launch Scholar checks remain) |
| 4.2 | Crossref deposit, sandbox in CI, polling | Uzair | Done against mocks (CI sandbox BLOCKED: Crossref credentials) |
| 4.3 | OAI-PMH with validator in CI | Uzair | In progress (endpoint and tests done; validator in CI needs staging) |
| 4.4 | DOAJ export, preservation deposit, self-audit page | Uzair | Done against mocks (DOAJ upload and preservation provider BLOCKED) |
| 5.1 | Isolation and gate test suites green | Uzair | Done |
| 5.2 | Penetration findings closed, restore drill passed | Uzair | In progress (restore drill in CI; pen test and VPS drill need the server) |
| 6.1 | Six board members and 20 reviewers onboarded to beta | Dr Chachar | Not started |
| 6.2 | Dry-run issue published on beta | Both | Not started |
| 7.1 | All go-live entry gate items confirmed | Dr Chachar | Not started |
| 7.2 | Production cutover, submissions open | Uzair | Not started |
| 7.3 | First live issue published | Dr Chachar | Not started |
| 7.4 | HEC application submitted | Dr Chachar | Not started |
| 7.5 | DOAJ application submitted | Dr Chachar | Not started |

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
| Sign off sections, article types, review form, thresholds, policies | Phase 1 start | Phase 1 |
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
