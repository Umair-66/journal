# Decisions

Decisions taken while building, with the reason for each. Defaults handed down
by Uzair at the start of Phase 1 are marked **(default)**; everything else was
decided during the build and is open to review.

## Process

- **D-001 Tracking row 0.1 set to Done** on Uzair's instruction at the start of
  Phase 1. No sign-off document is held in the repository.
- **D-002 Docker — unavailable in Phase 1, fixed on 2026-10-26.** During
  Phase 1, Docker Desktop's WSL engine had no distribution and did not start,
  so every database step ran against a local PostgreSQL 15.18 on port 55432
  and storage, mail and jobs were covered by doubles (D-040, D-064, D-052).
  At the start of Phase 2, `wsl --install --no-distribution` was rejected by the
  old inbox WSL ("unrecognized option: no-distribution"), but `wsl --update`
  installed the Store WSL; after `wsl --shutdown` and a Docker Desktop
  restart the engine came up (24.0.6) and created `docker-desktop`. The
  compose stack now runs; migrations and the full suite pass on its Postgres;
  and an opt-in infrastructure test (`INFRA_TESTS=1`, `test/infra.spec.ts`)
  passes against real MinIO (private/public buckets, presigned GET), Mailpit
  (SMTP delivery, From and no Reply-To checked via its API) and Redis (the
  BullMQ job scheduler registers). A manual api run on the stack delivered a
  verification email to Mailpit and stored a scrubbed upload in MinIO.
- **D-003 Compose Postgres host port is configurable** (`POSTGRES_PORT`,
  default 5432). This machine runs its own PostgreSQL 17 Windows service on
  5432 (the cause of the "permission denied" bind seen in Phase 0), so the
  local `.env` uses 5433. The service was left alone.

## Stack and infrastructure

- **D-010 Data access: `pg` with hand-written SQL, no ORM.** The schema is
  plain numbered SQL (CLAUDE.md); an ORM would want to own migrations and
  would hide the queries the guards depend on. One `Database` service wraps a
  pool and a `tx()` helper; audit events are written inside the same
  transaction as the change they describe.
- **D-011 Library choices not covered by the defaults:** `cookie-parser`
  (session cookie), `qrcode` (MFA enrolment QR as a data URL), `pdfkit` (audit
  export), `jszip` (docx scrubber), `bullmq` (reminder scheduler, per
  CLAUDE.md), `server-only` (web), Tailwind CSS 4 with `@tailwindcss/postcss`,
  `tsx` (CLI scripts). Each is the most widely used option for its job.
- **D-012 otplib pinned to v12** (`authenticator` API). v13 changed the API;
  v12 is the version most deployed and documented.
- **D-013 One `.env` at the repo root** serves api, web and db runner, as in
  Phase 0. New variables: `WEB_URL` (links in emails), `MFA_ENCRYPTION_KEY`
  (see D-024), `JOBS_ENABLED` (see D-052), `TEST_DATABASE_URL` (integration
  tests; the suite drops and recreates the database, and refuses unless its
  name ends in `_test`).
- **D-014 Browser → api through a Next.js rewrite.** The web app proxies
  `/api/*` to the api, so the session cookie is first-party on the web origin
  and the api is never called cross-origin from a browser. Server components
  call the api directly with the visitor's cookie forwarded.

## 1a — Identity and access

- **D-020 Argon2id (default)** with the OWASP minimum parameters: 19 MiB
  memory, 2 iterations, parallelism 1. Unknown-email logins verify against a
  dummy hash so response time does not reveal whether an account exists.
- **D-021 Sessions (default).** Random 32-byte token in an httpOnly,
  SameSite=Lax cookie (`Secure` in production); only its SHA-256 is stored.
  30-day sliding expiry, written at most once a minute per session; the cookie
  is re-issued on every request so the browser's expiry slides too. Users can
  list and revoke their own sessions; a password reset revokes all of them.
- **D-022 CSRF:** SameSite=Lax plus an Origin check: any non-GET request that
  carries an `Origin` header must come from `WEB_URL` (403 otherwise).
  Requests without `Origin` are not browser-originated and are allowed.
- **D-023 MFA is required for every staff role**, not only editors:
  site_admin, journal_manager, editor_in_chief, section_editor, copyeditor,
  layout_editor, proofreader. Reviewers, authors and readers are not asked.
  A user holding any of those roles is refused (403, with a `code` telling the
  web app whether to enrol or verify) on every route except sign-out, `/auth/me`,
  session management and the MFA routes, until a TOTP code is verified in the
  current session — even when acting as an author.
- **D-024 TOTP secrets are encrypted at rest** with AES-256-GCM under
  `MFA_ENCRYPTION_KEY`. A ±1 step (30 s) window allows for clock drift.
  Replay of a code within its window is not yet blocked (Phase 5 hardening).
- **D-025 Email verification** links last 24 hours, password reset links 1
  hour; both single-use, stored hashed. A user can sign in before verifying,
  but cannot submit a manuscript until verified (guarded, 403). Password reset
  requests always answer 202 so they cannot be used to discover accounts.
- **D-026 Passwords: minimum 12 characters**, maximum 256. No composition
  rules (NIST 800-63B). Rate limiting on auth is Phase 5 (it is listed there).
- **D-027 ORCID is required on every account**, including self-registered
  readers, and validated for format and the ISO 7064 MOD 11-2 check digit. It
  is not verified against the ORCID registry (no network dependency in
  Phase 1; ORCID OAuth sign-in would be the way to prove ownership later).
  An `https://orcid.org/` prefix is accepted and stripped.
- **D-028 Self-registration** accepts `author` and `reader` only. Asking for
  any other role is refused with 403 and audited — not silently downgraded.
- **D-029 Role administration** in Phase 1 is an api (`/admin/users`) and a
  single web page for Journal Managers. Only a site admin can grant site admin.
  `section_editor` must carry a section; no other role may. The first Journal
  Manager is created from the command line (`pnpm --filter @agriome/api
  user:create`), recorded in the audit log with `via: cli`. A partial unique
  index (migration 002) stops duplicate journal-wide grants, which the
  original `UNIQUE (user_id, role, section_id)` allowed because NULLs differ.
- **D-030 Sections seeded by migration 003** from REQUIREMENTS.md §2.3.
  Slugs and three-letter abbreviations (GEN, BRD, PHY, NUT, BIO, PRO, HRT) were
  not in the requirements and were made up for the seed; change them with a
  migration if Dr Chachar prefers others.

## 1b — Submission

- **D-031 Reference assigned at submission, not at draft creation.** Migration
  004 makes `submissions.reference` nullable for drafts (a CHECK requires it on
  every non-`incomplete` row), so abandoned drafts do not burn numbers.
  Format AGR-YYYY-NNNN, zero-padded to four digits, from a per-year counter row
  incremented under a row lock (concurrency-tested). The year is the calendar
  year in **Asia/Karachi**, the journal's home time zone.
- **D-032 IDs in URLs (default).** Submissions were already UUIDs; files gain a
  `public_id uuid` (migration 004) and are addressed by it. Sequential ids are
  never accepted in a path (`ParseUUIDPipe`, 400).
- **D-033 Wizard is five api steps** matching the plan: type (section + article
  type) → metadata + contributors → files → declarations → checklist + submit.
  Drafts are editable until submitted, then frozen (409). Submitting validates
  completeness and answers 422 with the list of what is missing.
- **D-034 Contributors** are replaced wholesale on each save (no contributor ids
  in URLs). Each is linked to an existing account by email or ORCID, which is
  what lets the COI check and the in-house flag see authors who have accounts.
  Exactly one corresponding author; the same ORCID may not appear twice.
- **D-035 Abstract word limits from §2.4 are enforced** per article type.
  Manuscript body word limits are not (counting words inside a .docx reliably is
  out of scope for Phase 1).
- **D-036 Declarations are all mandatory** (cover letter, COI, funding, data,
  ethics, biosafety, AI). Authors write "Not applicable" where so; the Phase 3
  publish gate refuses any null declaration, so they are never left null.
- **D-037 Submission checklist** wording comes from the author-guideline
  requirements in REQUIREMENTS.md §4 and §5.7 (anonymisation, title page, line
  numbers, third-person self-citation, metadata removed, co-author approval, not
  under consideration elsewhere, sequence data deposited). The confirmed
  checklist is stored on the submission. The wording is drafting, for Dr
  Chachar to approve with the author guidelines.
- **D-038 Files.** 50 MB per upload. Allowed types per kind (manuscript,
  revision and response to reviewers: .docx only; title page: .docx or .pdf;
  figures: png/jpg/tiff/pdf; supplementary: pdf/docx/xlsx/csv/txt/zip). The
  extension must match the file's magic bytes. Storage key
  `submissions/<submission uuid>/<file uuid>.<ext>` in the private bucket.
  The SHA-256 recorded is of the stored (scrubbed) bytes; the original's hash is
  kept in `scrub_report.original_sha256`, and the unscrubbed original is never
  stored. A manuscript can be replaced (remove, re-upload) only before it is
  attached to a round.
- **D-039 Metadata scrubber (default, extended).** As specified: unzip, delete
  `docProps/core.xml` and `docProps/app.xml`, drop their `[Content_Types].xml`
  entries, re-zip. Two additions: `docProps/custom.xml` is deleted too (document
  management systems put names there), and the matching relationships are
  removed from `_rels/.rels` — leaving them makes Word report the file as
  corrupt. Comments, `word/people.xml` and tracked changes also carry author
  names; the scrubber does not rewrite the body, so it **reports** them as
  residual risks and leaves `metadata_scrubbed_at` null. Such a file is stored
  but not releasable to reviewers until an editor clears it (1c). Non-.docx
  files (PDF, images) are never auto-marked scrubbed for the same reason.
- **D-040 Signed URLs (default):** 15-minute presigned GETs with a
  `Content-Disposition: attachment` filename. Files are never streamed through
  the api. MinIO was unavailable (D-002), so integration tests use an in-memory
  storage double; the S3 presigner itself is tested offline (the URL carries
  `X-Amz-Expires=900` and a signature).
- **D-041 In-house flag** is set at submission when the submitter **or any
  listed author** (matched by account, ORCID or email) holds journal_manager,
  editor_in_chief or section_editor — HEC counts papers by editors, not only
  papers submitted by them.
- **D-042 Notifications on submission:** confirmation to the submitter; a
  notice to every other listed author (surfaces gift/ghost authorship, COPE);
  a notice to the section's editors and the EiC, excluding anyone who is an
  author of the paper. Mail failures are logged to `email_log` and never fail
  the action that triggered them.

## 1c — Screening and reviewer management

- **D-043 Screening queue** shows submissions in `submitted`/`screening` (with
  views for under review, awaiting revision and closed) for the editor's scope:
  everything for the EiC and Journal Manager, own sections for a section
  editor. It never shows an editor a submission they submitted or co-authored,
  and editors cannot open drafts.
- **D-044 Similarity thresholds.** REQUIREMENTS.md §5.7 says "total index below
  19%, no single source above 5%"; the schema comment in 001 says single
  source "< 5.00". The requirements text was followed: **total < 19 and single
  source ≤ 5** pass. Manual entry (default); recording it moves `submitted` →
  `screening`. Recording is also allowed during review, which is how the
  check is repeated before acceptance (see D-052).
- **D-045 Send-to-review gate** (`assertCanSendToReview`) blocks with 422 when
  similarity is missing or over threshold, and also when no anonymised
  manuscript in the current round is releasable to reviewers (scrubbed or
  cleared). Every reason is returned at once.
- **D-046 Manual clearance.** An editor can release a file the scrubber could
  not clear (comments/tracked changes, PDFs, images) with a note of what they
  checked; recorded in `scrub_report` and the audit log. The title page can
  never be cleared.
- **D-047 Desk reject** is allowed from `submitted` or `screening` only. The
  editor view carries a pre-filled letter (Phase 2 makes templates editable);
  the decision is stored with the letter, the submission closed, and
  `first_decision_at` set.
- **D-048 Reviewer search** matches reviewing interests (substring, case
  insensitive) or name, affiliation (substring) and country (exact), among
  active users holding the reviewer role. Each result carries current load
  (open assignments), reviews completed and invitations declined/unanswered in
  the last 12 months, and its COI reasons. Conflicted reviewers are listed
  last, flagged, and cannot be invited.
- **D-049 COI check (default rules).** Blocked (422, gate
  `conflict_of_interest`) when the reviewer is an author of the manuscript;
  shares an institution with any author — affiliations compared after
  lower-casing and stripping punctuation/accents, so exact-name matches only
  ("UAF" and "University of Agriculture, Faisalabad" are not matched); or
  co-authored with any author on a submission **to Agriome** in the last 3
  years. External co-authorship (Scopus, ORCID works) is not checked; Phase 1
  has no bibliographic data source.
- **D-050 Invitations.** Response due 7 days after invitation (default). The
  email carries title, abstract and section — never author names — and a link
  to `/reviews/<assignment uuid>`, which requires the reviewer to sign in.
  Accept/decline therefore needs an account, not a token in the link; the
  reviewer role is only ever granted to account holders (F11). Accepting sets
  the review due date to 21 days from acceptance (§2.2). Declining requires a
  reason. The assigning editor is emailed either way.
- **D-051 Replacement flow.** An editor marks an assignment `unresponsive` or
  `cancelled` (with an optional reason) and invites someone else. Rows are
  never deleted, so the editor view shows every invitation and its outcome.
  The same reviewer cannot be invited twice in one round (the 001 unique key).
- **D-052 Reminder scheduler.** One idempotent sweep (`RemindersService.run(now)`),
  run hourly by a BullMQ job scheduler when `JOBS_ENABLED=true`. Invitation:
  reminder 2 days before the response is due, an overdue reminder after, and
  escalation to the editors 3 days after. Review: reminder 3 days before the
  due date; after it the assignment becomes `overdue` and the reviewer gets an
  overdue reminder; escalation 7 days after. Escalations go to the assigning
  editor, the section editors and the EiC. Each message is sent once
  (`reminders_sent`, `escalated_at`, both reset on acceptance). Tested by
  calling the sweep with an advanced clock; **the BullMQ/Redis wiring itself
  has not been run**, because Redis was unavailable (D-002).
- **D-053 Reviewers never see original filenames.** Files reach reviewers as
  `manuscript-round-1.docx`, `figure-round-1-2.png` and so on, both in the view
  and in the download's Content-Disposition — authors often put their name in
  the filename. A reviewer's first download moves the assignment to
  `in_progress` and is audited.

## 1d — Review and decision

- **D-060 Review form fields.** The instruction listed "exactly the six in
  REQUIREMENTS.md §2.2"; §2.2 has no review form. The approved list is in
  DELIVERY_PLAN Phase 0 (originality, design, statistics, conclusions,
  clarity, 1–5) and matches the `review_reports` columns. Built exactly that:
  five 1–5 scores, `author_comments` (required), `editor_comments`
  (optional), plus the two columns 001 already makes part of every report —
  `recommendation` (NOT NULL) and the conflict declaration. No field was added
  or removed (CLAUDE.md). One report per assignment; no drafts; a submitted
  report cannot be edited.
- **D-061 Reviewer view** (`src/reviewer/reviewer-view.ts`) is an allowlist:
  title, abstract, keywords, section, article type, the reviewer's own dates
  and report, and releasable files. Excluded on purpose beyond the obvious
  contributor fields: the submission reference (it appears in author emails,
  so it would link the two), the cover letter and every declaration (funding,
  ethics and data statements name people, grants and institutions), original
  filenames (D-053), other reviewers, and anything from a round later than the
  assignment's. Files appear only after the invitation is accepted, only if
  `metadata_scrubbed_at` is set, never the title page, and never a file the
  author has uploaded but not yet resubmitted. Reviewers keep access to the
  files after submitting their report.
- **D-062 Author view** (`src/submissions/views/author-view.ts`) is an
  allowlist too. Reviewer comments are released only for rounds that have a
  post-review decision, numbered "Reviewer 1/2" per round, comments only — no
  scores, recommendation, dates, assignment ids, editor-only comments, COI
  details, internal notes or who decided.
- **D-063 JSON-walk tests** (`test/isolation.spec.ts`) collect every key and
  every string value of the reviewer and author payloads, list and detail, in a
  scenario with distinctive identities on both sides, and assert that no
  forbidden key and no identifying value (names, emails, ORCIDs, affiliations,
  user and assignment ids, confidential comment markers, the reference) appears
  anywhere. They also check the file a reviewer actually downloads, and the
  emails each side receives.
- **D-064 Email headers (default).** Every message is sent `From: Agriome
  <noreply@agriome.org>` with no Reply-To, Sender, Cc or Bcc, one recipient
  per message. Tested on the raw RFC 822 output of every message in a full
  review cycle. Messages say the mailbox is not monitored.
- **D-065 Decisions.** Accept, minor revision, major revision and reject need
  **two submitted reports in the current round** (`assertCanDecide`, 422) —
  including reject, so every post-review decision rests on two reports.
  Accepting additionally needs a similarity check recorded during the current
  round and within threshold ("screened again before acceptance", §5.7).
  Recording a decision closes the round, sets `first_decision_at` once, and
  withdraws any open invitations in the round. The letter template includes the
  reviewers' author comments as "Reviewer 1/2"; the editor edits it before
  sending.
- **D-066 Revision round.** The author uploads a revised manuscript and a
  response to reviewers (both required, .docx, scrubbed), then resubmits.
  Round n+1 opens, the pending files join it, and the submission returns
  directly to `under_review` (no second screening). Reviewers who **submitted**
  a report in the previous round are re-invited automatically with fresh
  7-day invitations; the assignment stays in the name of the original editor
  and the audit event is a system action (actor null). A re-invitation that now
  has a conflict of interest is skipped and audited. Editors can add or remove
  reviewers as usual.
- **D-067 Audit log.** Every state change in Phase 1 writes an event in the
  same transaction, with actor, acting role, time, IP and user agent:
  submission, file, screening, every assignment change, reminder and
  escalation, report, decision, resubmission, export. Per-submission events use
  `subject_type = 'submission'` so the trail is one query; the editor page
  shows it. The append-only trigger is exercised by a test.
- **D-068 Audit export** is an uncompressed A4 PDF (pdfkit, Helvetica) per
  submission: metadata, authors, each round's reviewers (with identity), full
  reports including confidential comments and COI, decisions with letters and
  internal notes, and the audit trail. Restricted to the EiC and Journal
  Manager because it carries reviewer identity; the export itself is audited.
  Standard PDF fonts cannot render non-Latin script (Urdu); titles and
  abstracts are in English by requirement.

## 2a — Public portal

- **D-100 Every public page is a server component with `dynamic =
  'force-dynamic'`** — rendered on each request from the api, no client-side
  data fetching, so crawlers see complete HTML. Public data comes from
  `/public/*` api routes that need no session.
- **D-101 Page content lives in the database** (`site_pages`, migration 006)
  as markdown, so the admin portal can edit it (2b). Markdown is rendered with
  `marked` with raw HTML escaped, links restricted to http(s), mailto,
  site-relative and fragment URLs, and images dropped.
- **D-102 Policies: twelve, each at `/policies/<slug>`** — the eleven in the
  delivery plan plus a separate peer-review policy (REQUIREMENTS.md §5.6 lists
  one; DOAJ checks it). `/policies` is an index of links only, never a
  combined page. The text was drafted from REQUIREMENTS.md §5.7, §5.6 and §4;
  **every policy and the author guidelines carry `[DRAFT — needs EiC
  approval]`**. The aims and scope page is built from §1, §2.2 and §2.3,
  which are signed off, so it carries no draft marker.
- **D-103 Placeholders, never values.** `journal_settings` holds ISSN online
  and print `0000-0000`, `[Publisher name]`, `[Street address]`, `[City]`,
  Pakistan, `[Contact email]` and `[Funding source — to be stated by the
  Editor-in-Chief]`; the preservation provider in the archiving policy is
  `[Preservation provider — Portico or CLOCKSS, to be contracted]`. The footer
  shows `ISSN 0000-0000 (Online) · ISSN 0000-0000 (Print)` on every page.
- **D-104 Editorial board** renders from users holding editor_in_chief,
  journal_manager (shown as "Managing Editor") or section_editor — but **only
  those with `board_listed_at` set**. REQUIREMENTS.md §11 forbids listing
  anyone who has not consented in writing; an admin sets the flag (2b).
  Name, degrees (new `users.degrees`), affiliation, country and ORCID; no
  photos, no email.
- **D-105 Public article payload** is an allowlist: title, authors (name,
  affiliation, ORCID — not email), abstract, keywords, DOI, licence, dates,
  issue/pages, PDF link, the six published declarations, and linked notices.
  Never the cover letter, reference, submission id, storage key or anything
  from review. A test caught and fixed an early version that spread the
  database row into the response.
- **D-106 Article URLs** are `/articles/<DOI suffix>` (e.g.
  `/articles/agriome.v1i2.3`): stable, readable, and derived from the
  permanent identifier. Issues are `/issues/<volume>/<number>`. Neither
  exposes a database id.
- **D-107 Search** is Postgres full-text search: `articles.search_vector`
  (title and author names weighted A, keywords B, abstract or notice text C),
  refreshed by `refresh_article_search()` when an article is published,
  queried with `websearch_to_tsquery` in both `english` (stemmed) and `simple`
  (exact, for names) configurations, GIN-indexed. Only published articles are
  searchable. 200-character query limit.
- **D-108 Brand.** The §8.1 palette as Tailwind theme variables; Spectral
  (headings and body) and Archivo (interface, labels, tables) self-hosted
  through `next/font` — no request to Google at runtime. Base element styles
  sit in `@layer base` so utilities override them (an unlayered `a` colour
  first made the header links fail contrast).
- **D-109 Accessibility and mobile.** Lighthouse 13.5 accessibility (mobile
  emulation, Chrome) scores **100 on all 15 public and sign-in pages** after
  fixing contrast, tap-target size and heading order. Mobile layout was
  checked with puppeteer-core at a true 390×844 device emulation: no page
  scrolls horizontally. A plain headless `--window-size=390` screenshot
  appears clipped because headless Chrome enforces a wider minimum window; it
  is not a layout bug. Neither tool is a project dependency — both ran from a
  scratch directory.
- **D-110 Notices and the article model** (migration 006): articles gain
  `kind` (article, correction, retraction, expression_of_concern),
  `related_article_id`, notice `title`/`notice_text`, `retracted_at`,
  `concern_at`, `issue_position` and `search_vector`; `submission_id` and
  `doi` become nullable (notices have no submission; a DOI is minted later in
  production). A CHECK keeps the two shapes apart. Article types get an
  editable `article_type_settings` table seeded from §2.4. Issues gain a
  `public_id` UUID for admin URLs.
- **D-111 DOIs.** Articles: `10.PREFIX/agriome.v{volume}i{issue}.{n}` (the
  delivery plan's pattern) with the prefix from `DOI_PREFIX`, default
  `10.XXXXX`. Notices are published at once and need not belong to an issue,
  so their DOI extends the original's: `….c1`, `….c2` (corrections), `….r`
  (retraction), `….e1` (expression of concern).
- **D-112 Galley links** are built from `PUBLIC_FILES_URL`, the public
  bucket's base URL as readers reach it (dev:
  `http://localhost:9000/agriome-public`).

## 2b — Admin portal

- **D-120 One guard, one rule.** Every `/admin/*` api route carries
  `@Roles('site_admin', 'journal_manager')` (with MFA, D-023); the web
  `/admin` layout redirects anyone else. Every action takes a `justification`
  (10–2000 characters; 400 without it) and writes an audit event through one
  helper (`AdminAudit`), in the same transaction as the change, with actor,
  acting role and the justification in the payload. Phase 1's role grant and
  revoke now require a justification too. Only a site admin may act on a site
  admin account or grant that role.
- **D-121 Users.** List and search (name, email, ORCID; role; status),
  create (no password: the person gets a 72-hour single-use link to choose
  one; using it also verifies the email), edit profile (including degrees and
  reviewing interests — the first way to set interests outside the CLI), grant
  and revoke roles, suspend (deactivates and ends every session; an admin
  cannot suspend themself), reactivate, force a password reset (clears the
  password, ends sessions, emails a 1-hour link), sign out everywhere, view
  activity (everything the user did and everything done to the account).
- **D-122 Merging duplicates.** `audit_events` is append-only and references
  users, so a duplicate cannot be deleted. Merge moves every changeable
  reference — submissions, handled submissions, contributor links, review
  assignments, assignments made, decisions, uploads, roles (union) — to the
  account kept, then deactivates the duplicate with `merged_into_id` set
  (migration 007). It refuses if both accounts were invited to review the same
  round (the unique key would collide). Audited on both accounts.
- **D-123 Board listing is an admin act.** `board_listed_at` is set from the
  user's admin page; the label says "only with written consent on file" and
  the justification records it (REQUIREMENTS.md §11).
- **D-124 Freezing a submission** (`frozen_at`) blocks every workflow write
  — author edits, uploads, submission and resubmission; editorial similarity,
  desk reject, send to review, invitations, cancellations, file clearance and
  decisions; reviewer responses and reports — with 409 `code: 'frozen'`.
  Reads still work, the reminder sweep skips frozen submissions, and admin
  actions still apply (that is how a submission is unfrozen, withdrawn or
  re-decided).
- **D-125 Reassignment** changes the section and/or sets a **handling editor**
  (new `submissions.handling_editor_id`). A handling editor reaches the
  submission through the editorial routes even outside their section, sees it
  in their queue and receives its notices. They must be an active editor and
  not an author of the paper. The previous section's editor loses access when
  the section changes.
- **D-126 Decision override** records any decision kind with the letter,
  bypassing the workflow gates; the internal note and the audit event both say
  "admin override" with the justification. Open review invitations are
  cancelled. A published article cannot be re-decided — it is corrected or
  retracted instead.
- **D-127 Withdraw, block publication, flag misconduct.** Withdrawal closes
  the submission and cancels open reviews. Blocking publication sets
  `publication_blocked_at`, which the Phase 3 publish gate refuses. A
  misconduct flag is visible to editors (and notifies them), never to the
  author.
- **D-128 Notices** (correction, retraction, expression of concern) are new
  article rows with their own DOI (D-111), published at once, linked to the
  original; only a published article with a DOI can receive one, never a
  notice. A retraction sets the original's `retracted_at` (public banner,
  struck-through title, text kept); a second retraction is refused. The
  submitting author is emailed. Audited against both the article and its
  submission.
- **D-129 "Re-trigger a failed deposit" is BLOCKED.** No deposit integration
  exists yet: Crossref, DOAJ and preservation deposits are Phase 4 and need
  real credentials, and CLAUDE.md forbids depositing from anywhere but
  production. The delivery-plan item was split so the rest of it could be
  ticked; the deposit part is marked `BLOCKED` with that reason.
- **D-130 Issues.** Create (volume/number unique), edit title and scheduled
  date, move `future` → `in_preparation`, add accepted articles, remove one
  (only while it has no DOI — a DOI encodes its issue and is permanent),
  reorder and paginate (every article listed once; page ranges ascending and
  non-overlapping), publish. Publishing runs the **issue gate**
  (`assertIssueGate`, wrapped by `IssuesService.assertIssuePublishable(issueId)`):
  fewer research articles than the minimum (5) blocks with 422 unless
  `override: { justification }` is given, which writes its own
  `admin.issue_gate_overridden` event with the counts; an empty issue, an
  article without a DOI, or an already-published issue blocks regardless.
  Phase 3 adds DOI minting on assignment and the per-article publish gate
  through hooks.
- **D-131 Configuration** — every change audited with before and after:
  sections (create, edit; scope, abbreviation, open/closed, order); article
  types (labels, word limits, abstract limit — the submission wizard enforces
  the edited limit); review form **wording only** (labels and guidance — the
  fields are fixed columns and changing them is a migration, CLAUDE.md);
  settings; email and letter templates; policy and site pages (markdown).
- **D-132 Settings with legal floors.** Thresholds are now read from
  `journal_settings` by the gates (similarity, reports required, invitation
  and review periods, in-house cap, issue minimum). Values HEC/DOAJ require
  can be tightened, never relaxed: reports required ≥ 2, research articles
  per issue ≥ 5, in-house cap ≤ 10%. ISSNs are validated (format and check
  character), the `0000-0000` placeholder still accepted.
- **D-133 Templates.** Every email and letter is a registry entry with named
  `{{placeholders}}`; an admin override replaces the default, deleting it
  restores the default. Overrides may only use the template's own
  placeholders (400 otherwise), so an edit cannot pull a reviewer's name into
  an author's email. The From address and the no-Reply-To rule are fixed in
  code, not in templates.
- **D-134 Audit log** — filter by action prefix, actor, subject type and id,
  date range and free text (payload, subject, actor name); 100 per page; CSV
  export (up to 50,000 rows) with every cell quoted and leading `= + - @`
  neutralised against spreadsheet formula injection. There is no write route;
  the trigger refuses UPDATE and DELETE.
- **D-135 Admin web UI** is one generic `AdminAction` form (fields plus a
  mandatory justification, plus a confirm tick for destructive actions) used
  across users, submissions, articles, issues and configuration, and an
  ordering widget for issues. Functional, not designed. Render smoke tests
  cover every admin page.

## 2c — Workflow dashboards

- **D-140 Dashboards at `/journal/<role>`** for author, reviewer, section
  editor, Editor-in-Chief and Journal Manager. The api serves a dashboard only
  for a role the user holds (403 otherwise) and scopes it exactly as the
  Phase 1 guards do: own submissions; own assignments; own sections plus any
  submission they handle; everything for the EiC and Journal Manager — and an
  editor never sees, from the editorial side, a paper they are an author of.
  Copyeditors, layout editors and proofreaders get their worklists in Phase 3's
  production pages rather than a separate dashboard.
- **D-141 What each shows.** Author: what needs their action (finish a draft,
  revise, approve a copyedit, sign off a proof) and every submission by stage.
  Reviewer: invitations and reviews in hand with due dates, overdue counted.
  Editors: a "needs attention" list (awaiting screening; needs reviewers;
  reports in and ready for a decision; reviewer overdue; accepted and ready
  for production) and stage counts per section. EiC and Journal Manager also
  see upcoming issues against the five-research-article minimum, and the
  year's in-house share against the 10% cap.
- **D-142 Role switcher.** A user with several roles sees a "View as" link
  per dashboard; `/journal` opens the most senior one. Switching changes the
  view only — every api call is still authorised on its own merits, so the
  switcher grants nothing.

## 3a — Production stages

- **D-150 Production rounds (default pattern).** Copyedits and proofs are
  versioned rounds in `production_rounds` (migration 008), like review rounds:
  staff upload a version, the author approves it or asks for changes with a
  comment, and a new version is a new row — the history is kept. A new
  version cannot be uploaded while the author has not answered the current
  one, nor after it is approved. Every step is audited and the author is
  emailed.
- **D-151 Who does what.** Editors (EiC, Journal Manager, the section's
  editor or the handling editor) can do everything and alone start production
  and move copyediting → proofreading. Copyeditors upload copyedits; layout
  editors upload proofs and publish the galley; proofreaders (or editors) give
  the editor-side proof sign-off. Production staff are journal-wide and see
  author identities — production follows acceptance, when review is over.
  Nobody acts on a paper they are an author of. Each guard has 403 tests.
  Copyeditors, layout editors and proofreaders need MFA (D-023).
- **D-152 File types.** Copyedits are .docx, proofs .pdf, both checked by
  magic bytes, stored in the private bucket and attached to the final review
  round. They are not scrubbed (no longer blind) and are never reviewer file
  kinds.
- **D-153 The galley is the signed-off proof.** When the current proof has
  both the author's approval and an editor's sign-off, publishing the galley
  copies that exact PDF to the public bucket at `galleys/<article uuid>.pdf`
  (the default key) and moves the submission to `scheduled`. The key is an
  unguessable UUID; the object is publicly readable from then on, a few days
  before the article page goes live — accepted as the cost of the publish gate
  being able to check the real public URL before publication.
- **D-154 The article row exists from the start of production**, with a
  `pending-<uuid>` slug and no DOI, so it can be placed in an issue and carry
  its galley.
- **D-155 DOI minting (default).** `DOI_PREFIX/agriome.v{volume}i{issue}.{n}`,
  minted when the article is placed in an issue (the DOI encodes the issue),
  stored on the article and never changed; nothing is deposited anywhere. `n`
  counts minted DOIs in the issue and skips any number already used, so a
  number is never reused. The issue's own DOI
  (`DOI_PREFIX/agriome.v{volume}i{issue}`) is minted with its first article.
  The public slug becomes the DOI suffix. An article with a DOI cannot be
  removed from its issue (D-130).
- **D-156 Online first (default).** An article in an issue, with a DOI and a
  public galley, can be published before the issue, through the publish gate.
  Its page shows "Online first" — no volume, issue or pages — until the issue
  is published, then shows them. Publishing an issue publishes its remaining
  articles through the same gate.
- **D-157 The production page** shows the next step for whoever opens it, the
  version history, the public galley URL, and the publish gate's live result
  (every failing check listed) before the publish button is enabled.

## 3b — Gates and issues

- **D-160 The publish gate is one function of an article id:**
  `PublicationService.assertPublishable(articleId)` (apps/api), which gathers
  the facts and calls the pure `publishGate(facts)`. It throws a typed
  `PublishGateError` (a `GateError`, HTTP 422) whose `failed` array names
  every failed check — `reports` (fewer than the required reports in the final
  round), `accept_decision`, `doi`, `declarations` (any of the seven null or
  blank), `galley`, `galley_reachable` — plus one addition,
  `publication_not_blocked` (an admin block, D-127). It runs before anything
  is written, so a refusal changes nothing (tested). Every path to publication
  goes through it: online first, and each not-yet-published article when an
  issue is published. Notices are published directly and are not gated.
- **D-161 "Galley publicly reachable"** is checked by fetching the public
  galley URL anonymously with redirects not followed: it must answer 200 with
  `Content-Type: application/pdf` — what Google Scholar needs. A login page
  (200, text/html) or a redirect fails. Tests stub `fetch` for that URL (the
  default instruction); the real MinIO path was checked by the opt-in
  infrastructure test (public bucket, anonymous 200).
- **D-162 The issue gate** — built in 2b (D-130) as
  `IssuesService.assertIssuePublishable(issueId, override?)` around the pure
  `assertIssueGate`: under five research articles throws unless
  `override: { justification }` is passed, which writes its own audit event.
  Phase 3 hooks the publish gate into issue publication. Both have throws
  tests for every failing condition and a passing test.
- **D-163 The in-house cap** is
  `PublicationService.assertInHouseCap(year)` around the pure
  `inHouseCapGate`: it throws if accepting one more in-house article would make
  in-house articles more than 10% (the `in_house_cap_percent` setting, which
  cannot exceed 10) of the calendar year's accepted articles, counted in the
  journal's time zone (Asia/Karachi). It runs on the accept decision for
  in-house submissions only; other decisions are unaffected. The reading is
  strict: the first acceptance of a year cannot be in-house unless at least
  nine others precede it; an admin decision override (audited) is the escape
  hatch.
- **D-164 Issue countdown (default).** `IssueCountdownService.run(now)`
  checks every unpublished issue scheduled for today or later; for one with
  fewer research articles than the minimum it writes an `issue_alerts` row per
  threshold crossed (6, 4, 2 weeks before the scheduled date), emails the
  Editor-in-Chief and Journal Managers once per run naming the nearest new
  threshold (via the editable `issue_countdown` template; Mailpit in dev), and
  audits it. The table's unique key makes it idempotent. A daily BullMQ job
  scheduler runs it; the infrastructure test confirms both schedulers
  (reminders, issue countdown) register on the real Redis.
- **D-165 Corrections, retractions and expressions of concern** were built
  in 2b (D-128): a new article of kind `correction | retraction |
  expression_of_concern`, its own DOI, linked both ways, the original kept
  with `retracted_at` and a public banner. Ticked here as the Phase 3 item.

## 4a — OAI-PMH (the only Phase 4 work started)

- **D-170 Scope.** OAI-PMH 2.0 only, as instructed. Crossref, Google Scholar
  tags, DOAJ export and preservation deposits are not started: they need real
  credentials, and nothing may be deposited outside production (CLAUDE.md).
- **D-171 Endpoint.** `GET` or `POST` (form-encoded) at `/oai` on the api,
  public; the web app rewrites `agriome.org/oai` to it so harvesters use the
  journal's own address. All six verbs. Protocol errors are XML `<error>`
  elements with HTTP 200, as the spec requires; on `badVerb` and
  `badArgument` the `<request>` element carries no attributes.
- **D-172 Records** are published articles **and notices** (corrections,
  retractions, expressions of concern are citable items with DOIs).
  Identifiers are `oai:agriome.org:<DOI suffix>`, stable for the life of the
  DOI. Datestamps are second-granularity UTC: the publication time, or the
  retraction time for a retracted article. Nothing unpublished or
  future-dated is ever exposed.
- **D-173 Retractions are deleted records.** A retracted article is reported
  with `<header status="deleted">` and no metadata, dated at retraction;
  `deletedRecord` is `persistent`. The article page itself stays online with
  its banner, and its retraction notice is a normal record linked to it by
  `dc:relation`.
- **D-174 Sets** are the sections (`setSpec` = section slug, with the scope
  as `setDescription`); a notice belongs to its original's section.
- **D-175 Dublin Core mapping.** title; creator "Family, Given" per author;
  subject per keyword plus the section; description = abstract (or notice
  text); publisher = the publisher setting (a placeholder until set); date =
  publication date; type `Text` and the info:eu-repo semantics type; format
  `application/pdf`; identifier = article URL and `https://doi.org/<DOI>`;
  source = journal title with volume/issue/pages, and the online ISSN; language
  `en`; relation (notices → original); rights = the CC BY 4.0 URL.
- **D-176 Resumption tokens** are stateless (the query and an offset,
  base64url-encoded), 100 records a page, with `completeListSize` and
  `cursor`, and an empty token on the last page of a split list. A token that
  does not decode, or points past the end, is `badResumptionToken`; a token
  with any other argument is `badArgument`. `ListSets` is never split.
- **D-177 `adminEmail`.** OAI-PMH requires a valid address and the contact
  email is still the `[Contact email]` placeholder; until a real one is set,
  `Identify` reports `MAIL_FROM` (noreply@agriome.org). No address was
  invented. Found by schema validation.
- **D-178 Validation.** Integration tests cover every verb and error code,
  parse every response and check it is well-formed. In addition,
  `tools/oai-validate.sh` validates live responses against the official
  OAI-PMH, oai_dc, oai-identifier and simple Dublin Core XML Schemas with
  xmllint in Docker (a wrapper schema imports all four, so the strict
  wildcards inside `<metadata>` and `<description>` are validated too): all
  nine response types validate. The Open Archives online validator and a
  nightly harvest job (the remaining Phase 4 OAI items) need a public staging
  URL and were not attempted.

## 4a — Google Scholar tags

- **D-180 Reference fixture.** `apps/web/test/fixtures/scholar-head.html` is
  the `<head>` of a live OJS article page in a DOAJ-listed journal (Studia
  Biologica, ISSN 2311-0783, OJS 2.x), fetched on 2026-10-28 from
  `publications.lnu.edu.ua/journals/index.php/biology/article/view/1050`
  (found through the DOAJ article API). The snapshot test compares the set of
  tag names the article page emits with the fixture's, with two documented
  differences: the fixture's `citation_date` is the older name for
  `citation_publication_date` (Scholar accepts both; the brief names the
  latter), and `citation_author_institution` is not emitted (D-182). Both sets
  also appear as an inline snapshot, so any added or dropped tag fails CI.
- **D-181 One builder.** `scholarTags()` in `packages/shared` builds the tags
  for the article page and `missingScholarTags()` checks them for the publish
  gate, so a passing gate means the page carries every required tag. Required:
  title, author, publication_date, journal_title, issn, doi, pdf_url,
  language, abstract_html_url. Volume, issue and pages are emitted when known
  but not required, because an online-first article has none yet (Scholar
  treats them as optional). Authors are `Family, Given`, one tag per
  contributor in order; dates `YYYY/MM/DD`; language `en` (REQUIREMENTS §5.3:
  titles and abstracts in English); `citation_issn` once per distinct ISSN (the
  placeholder `0000-0000` until assigned — never invented); keywords as one
  `citation_keywords`, as OJS does. The journal title is the constant used by
  OAI-PMH and the site header.
- **D-182 No `citation_author_institution`.** Next's metadata API emits each
  tag name once, with repeated values grouped together, which separates every
  institution from its author; Scholar pairs them by position. A wrong pairing
  is worse than none, and the tag is optional.
- **D-183 Tags in `<head>` for every client.** Next 15 streams metadata into
  `<body>` for clients it believes run JavaScript, Googlebot among them.
  `htmlLimitedBots: /.*/` in `next.config.mjs` makes metadata blocking and
  in-`<head>` for everyone. Verified on a production build with a Googlebot
  user agent: all fourteen tags in `<head>`, none in `<body>`.
- **D-184 Publish-gate check `scholar_tags`.** Built from the records (title,
  contributors, issue, DOI, galley, ISSN settings), not from the page, so it
  holds before the page exists. A tag missing only because there is no DOI or
  no galley is reported under that check alone, not twice. `citation_pdf_url`
  and `citation_abstract_html_url` must be absolute.
- **D-185 `citation_pdf_url` fetch.** The publish gate already fetches the
  galley anonymously with redirects off (D-161). The opt-in infrastructure
  test now also fetches a galley at the exact `citation_pdf_url` form from
  real MinIO and requires 200 `application/pdf` with no redirect; it passes.
  The post-launch items (Search Console, 30-day Scholar presence check) need
  the live domain and are left unticked.

## 4b — Deposits (Crossref, DOAJ, preservation) against mocks

- **D-190 No real deposit anywhere.** Each service sits behind an interface
  (`CrossrefClient`, `PreservationClient`, `apps/api/src/deposits/clients.ts`).
  Every test app overrides both with `MockCrossrefClient` and
  `MockPreservationClient`. Outside tests: the HTTP Crossref client refuses to
  send or poll without `CROSSREF_USERNAME`/`CROSSREF_PASSWORD` (none are set
  anywhere), and the preservation client refuses until a provider is
  contracted. The env schema refuses `CROSSREF_SANDBOX=false` unless
  `NODE_ENV=production`, so development and staging can only ever reach
  `test.crossref.org` (CLAUDE.md).
- **D-191 Crossref XML, schema 5.3.1.** One `journal` per deposit:
  `journal_metadata` (title, ISSNs that pass the ISSN pattern, deduplicated),
  `journal_issue` (date, volume, issue, issue DOI when minted), and
  `journal_article` (titles, contributors with sequence, affiliation and
  ORCID, JATS abstract, online publication date, pages, CC BY 4.0 via
  AccessIndicators `license_ref applies_to="vor"` and `free_to_read`,
  `doi_data` → the article page). The registrant is the `publisher_name`
  setting (placeholder until set); the depositor is `CROSSREF_DEPOSITOR_NAME`
  and `CROSSREF_DEPOSITOR_EMAIL`, falling back to `MAIL_FROM`. The timestamp is
  milliseconds since the epoch, so every re-deposit is higher.
- **D-192 Schema validation before every send.** The full 5.3.1 schema set
  (23 files: Crossref's, JATS, MathML 3, AccessIndicators, fundref, relations,
  clinical trials, xml.xsd) is vendored in `packages/shared/schemas/crossref`
  with every `schemaLocation` rewritten to a relative path, so validation is
  offline. `xmllint-wasm` (libxml2 compiled to WebAssembly, MIT, no native
  build) validates each deposit before it is sent; a deposit that fails is
  refused with 422 `crossref_schema` and the errors, and nothing is sent.
  libxml2's "MathML imported twice" parser warning is ignored.
- **D-193 The placeholder prefix cannot be deposited.** Crossref's DOI pattern
  is `10\.[0-9]{4,9}/…`, so `10.XXXXX` fails validation and is refused before
  sending — a useful guard. Tests that deposit use `10.5555`, Crossref's
  documented test prefix, set per test (never as the journal's prefix).
- **D-194 Deposit state** is one row per article and target in `deposits`
  (migration 009): status pending → submitted → succeeded/failed, the batch id
  (our `doi_batch_id`), attempts, next attempt, message, confirmed and
  DOI-resolved times, receipt id, alerted time. Each change is also an audit
  event on the article.
- **D-195 Polling and resolution.** `checkCrossref` reads the submission log
  for the batch (`/servlet/submissionDownload?type=result`); `completed` with
  every record `Success` is success, any `Failure` is failure, anything else
  is still pending. On success it fetches `https://doi.org/<doi>` without
  following redirects and records whether it answers 302 to the article page.
  A DOI that does not resolve yet does not block anything; the job re-checks
  it. In tests doi.org is a stubbed fetch.
- **D-196 Retry and alert.** A failed send or preservation call stays pending
  with exponential backoff (5, 10, 20, 40, 80 minutes, capped at a day); after
  six attempts the deposit is failed and the Editor-in-Chief and Journal
  Managers get a `compliance_alert` email (new template). A Crossref rejection
  alerts at once. A BullMQ job (`deposits`, every 10 minutes) sends due
  deposits, polls submitted ones, re-checks resolution and retries
  preservation.
- **D-197 Publish gate.** New checks `crossref_confirmed` (status succeeded)
  and `preservation_receipt` (a receipt id). They are skipped only when
  `PUBLISH_GATE_SKIP_DEPOSITS=true`, which the env schema refuses in
  production. `.env.example` sets it for development; the test setup sets it
  for every suite except `test/deposits.spec.ts`, which runs with the checks
  on. So the order to publish is: place in an issue (DOI) → galley → Crossref
  deposit confirmed → preservation receipt → publish.
- **D-198 Preservation before publication.** The brief puts the preservation
  receipt in the publish gate, so the galley — already public at an
  unguessable URL (D-153) — is deposited before the page goes live. Portico
  and CLOCKSS normally ingest published content; when a provider is chosen
  their ingest model may require moving this check after publication, which
  is a one-line gate change.
- **D-199 Re-deposit on issue publication.** When an issue publishes, its
  articles gain final pages; a new issue hook (`afterPublish`) queues a fresh
  Crossref deposit for each article already registered, which the job sends.
  `IssuesService.useHooks` now merges hooks instead of replacing them.
- **D-200 DOAJ export only.** `GET /admin/deposits/doaj-export.json` (site
  admin and Journal Manager) returns DOAJ API v4 article records for published
  articles (or `?article=<id>`), as a file to upload by hand once the journal
  is accepted into DOAJ; each export is recorded per article as `submitted`
  with "upload awaits DOAJ acceptance". The record shape was transcribed into
  a JSON Schema (`packages/shared/schemas/doaj/incoming-article.schema.json`)
  from DOAJ's IncomingAPIArticle model, including its prose rules (title
  required, an eissn or pissn required, ORCID as a URL, at most six keywords),
  and validated with ajv in tests. DOAJ has no machine-readable schema for this
  model; the transcription is dated and sourced in the file.
- **D-201 Deposits panel.** The staff production page shows each deposit's
  status, batch, receipt and whether the DOI resolves, with buttons to deposit
  with Crossref, check its result, and deposit for preservation — editors and
  layout editors only (403 for every other role, tested). Notices have no
  submission and may be deposited by the Editor-in-Chief and Journal Managers
  only.
- **D-202 D-129 unblocked: re-trigger a deposit.** With the deposit services
  in place, the admin portal's published-articles list shows each article's
  Crossref, preservation and DOAJ status, and `POST
  /admin/articles/:id/redeposit` (site admin and Journal Manager, with a
  justification) re-sends a Crossref or preservation deposit. The
  `admin.redeposit` audit event is written after the deposit call, with its
  resulting status. The page also links the DOAJ export.

## 4c — Self-audit

- **D-210 `/admin/compliance` is live.** Every load recomputes every
  checkpoint from the database, settings and the public site; nothing is
  cached or ticked by hand. Each checkpoint has a source (HEC, DOAJ or both),
  a state and a reason. The states are pass, fail and **manual**: manual is
  for a checkpoint no query can decide, and the reason says who decides it
  (SECP registration, editorial and advisory board separation, mobile layout,
  which Lighthouse checks). Placeholders are reported as failures with the
  placeholder value, so the page is red today on ISSN, publisher, contact,
  funding, HTTPS (in development) and draft policies. That is correct.
- **D-211 The checkpoints** (REQUIREMENTS §5.3 and §5.6):
  - **HTTPS:** `WEB_URL` must be https; Caddy redirects HTTP and sends HSTS.
  - **ISSN:** both numbers real (valid check character, not `0000-0000`) and
    different from each other.
  - **Publisher:** name, street and city not placeholders.
  - **Contact:** a real address that is not free webmail, plus the postal
    address.
  - **Funding:** stated.
  - **Pages:** aims and scope, and author guidelines, published and not
    marked draft.
  - **Policies:** each of the twelve has a page answering 200 at
    `/policies/<slug>` (fetched live from `WEB_URL`), and none is still
    marked draft.
  - **Peer-review policy:** names the review type.
  - **Editorial users:** every active, unsuspended editorial-role user has an
    affiliation and an ORCID.
  - **Board page:** at least one listed member, each with degrees recorded;
    listed members hold a PhD (by their recorded degrees).
  - **Archive:** every published issue has at least one research article.
  - **Preservation:** every published article has a receipt.
  - **Articles per issue:** at least the minimum in each published issue.
  - **Schedule:** the last four issues that are published or past due were
    published by their scheduled date (Karachi calendar); one past due and
    unpublished counts as missed.
  - **Review reports:** two or more submitted in the final round for each
    published article.
  - **In-house share:** at or under the cap for the current journal year.
  - **English:** by construction.

  A deposit table lists Crossref status and DOI resolution, preservation,
  DOAJ export, and open alerts for each published article.
- **D-212 Site admin and Journal Manager only**, like the rest of the admin
  portal. The Editor-in-Chief gets every alert by email. EiC, section editor,
  reviewer and author are 403-tested.
- **D-213 Nightly job** (`compliance`, every 24 hours). It re-runs the full
  publish gate (`assertPublishable`, including the live galley fetch and the
  deposit checks) on every published, unretracted article, and opens a
  `publish_gate_drift` alert naming the failed checks. It also opens:
  - `preservation_missing`, when there is no receipt 14 days after
    publication;
  - `doaj_missing`, when there is no DOAJ deposit 7 days after publication.
    This one waits until the new `doaj_accepted` setting is 1, because until
    the journal is in DOAJ every article would alert.

  Alerts live in `compliance_alerts` (migration 010), at most one open per kind
  and article. A new alert emails the EiC and Journal Managers once; a repeat
  night does not. When the condition clears, the job resolves the alert.
  Retracted articles are excluded: a retraction is meant to fail nothing.

## 5a — Hardening

- **D-220 Dependency audit.**
  - **Fixed:** zod upgraded to 4.6.7, and postcss forced past its advisories
    with a workspace override.
  - **Not yet fixable:** next 15.5.28 (critical RCE fix), body-parser 2.4.0,
    multer 2.5.0 and nodemailer 10.1.4 are younger than the 14-day
    `minimumReleaseAge`. Adding an exception for next was attempted and
    refused by the environment's safety policy. That is the right outcome:
    the rule exists for exactly this kind of pressure.
  - **Mitigations:** Caddy refuses `/_next/image` (the site does not use the
    image optimiser); uploads and auth are rate-limited; bodies are capped.
    Upgrade dates are in SECURITY_REVIEW.md (A06): next after 2026-10-28
    17:36 UTC, the others on or after 2026-11-05.
- **D-221 Rate limits** with `@nestjs/throttler` 6.7.1:
  - **What is limited:** sign-in, registration, email verification and
    resend, password reset (request and complete) and the MFA routes are
    limited to 10 a minute per client address. Every upload route
    (submission files, copyedits, proofs) is limited to 20 an hour.
  - **Opt-in only.** Only routes marked `@RateLimit(...)` are limited.
    Ordinary reads are not, because server-side rendering calls the api from
    the web server's single address for every visitor.
  - **Counting:** per `req.ip` (`trust proxy` 1). In production Caddy routes
    `/api` straight to the api so that is the client's address. Counters are
    in memory, one api instance per server.
  - **Switch:** `RATE_LIMIT_ENABLED`, false only in tests (and optionally the
    local demo); the env schema refuses false in production.
- **D-222 Helmet on the api.** CSP `default-src 'none'; frame-ancestors
  'none'` (it serves no pages), nosniff, HSTS, `Cross-Origin-Resource-Policy:
  same-site`, no X-Powered-By. The web app sends nosniff, `X-Frame-Options:
  DENY`, Referrer-Policy and Permissions-Policy from `next.config.mjs`. A
  nonce-based CSP for the web app is left open (SECURITY_REVIEW finding 3).
- **D-223 CSRF, three layers** on state-changing requests (replaces the
  Origin-only check of D-022):
  1. a foreign Origin is refused;
  2. `Sec-Fetch-Site: cross-site` is refused;
  3. a browser request (one with Origin or Sec-Fetch-Site; Node's fetch sends
     only Sec-Fetch-Mode, so scripts are not mistaken for browsers) that carries the
     session cookie must also carry `X-Agriome-CSRF: 1`. The web app's single
     client-side `api()` helper always sets it. CORS allows only the web
     origin and only the content-type and CSRF headers, so another site
     cannot set the header.

  Non-browser clients without a session — harvesters, scripts — are
  unaffected.
- **D-224 Backups.** Three scripts:
  - `scripts/backup.sh`: a custom-format `pg_dump` plus `mc mirror` of both
    buckets (stored by role, so they can be restored into differently named
    buckets), with a SHA-256 manifest, keeping the newest 14.
  - `scripts/restore.sh`: refuses a non-empty target database or a checksum
    mismatch.
  - `scripts/restore-drill.sh`: backs up, restores into a fresh
    `<db>_restore_drill` database and `-drill` buckets, then compares every
    table's row count and both buckets' object counts and checks the audit
    trigger.

  The tools run from the PATH or, with `TOOLS_IN_DOCKER=1`, in the
  `postgres:15-alpine` and `pgsty/mc` images. The drill passed locally
  against the compose stack (27 tables, 5 + 3 objects) and runs in CI as the
  `restore-drill` job. The off-server copy and the drill onto a fresh VPS need
  the server (BLOCKED in the plan).
- **D-225 OWASP review** in `SECURITY_REVIEW.md`, one section per 2021
  category plus CSRF, each pointing at the code and tests that handle it,
  with a findings table.

## 6–7 preparation — beta seed, preflight, deployment

- **D-230 Test data is marked, not guessed.** Migration 011 adds `is_test` to
  `users` and `submissions`. `scripts/seed-beta.ts` creates 8 board users
  (an Editor-in-Chief and a section editor for each of the seven sections),
  20 reviewers spread over the sections' interests, and 2 test authors:
  - **Names:** every name says "Test", and every email is
    `…@beta-test.invalid` (a reserved TLD that can never deliver).
  - **ORCIDs:** from `0000-0009-…`, which ORCID does not issue, with valid
    check characters.
  - **Manuscripts:** 5, titled `[TEST] …`, with fictional abstracts. They are
    submitted **through the running api**, so they pass the real wizard,
    scrubber and storage, and get real references.

  Everyone shares one `--password`; staff enrol in MFA as usual. The seed is
  refused when `WEB_URL` is the production host.
- **D-231 The wipe respects the audit log.** `scripts/wipe-beta.ts` (dry run
  by default, `--confirm` to act):
  - deletes every test submission and everything under it, together with its
    stored files;
  - deletes test users with no remaining references. A test user the
    append-only audit log names as an actor cannot be deleted (foreign key),
    so they are anonymised ("Removed test account", an `.invalid` email,
    personal fields cleared) and deactivated instead;
  - refuses outright if any test article was deposited with Crossref.

  Both scripts export functions, and `test/beta-scripts.spec.ts` seeds through
  the test api and wipes.
- **D-232 Preflight.** `scripts/preflight.ts` scans three places for
  `0000-0000`, `10.XXXXX`, `[Publisher` and `[Street`:
  - **the site's source:** `apps/api/src`, `apps/web` app, components and
    lib, and `packages/shared/src`. Not tests, docs or migrations: migrations
    are history, and their effect is checked in the database;
  - **the environment;**
  - **the database:** settings, site pages, email templates, article and
    issue DOIs.

  A source line that holds a placeholder as logic (a fallback, a detector, a
  format hint) carries `preflight-allow: <reason>`. There are eleven, each
  reviewed, and a test asserts the source is otherwise clean.

  In CI it runs with `--warn` and `continue-on-error`. At go-live both are
  removed, so a placeholder fails the build.
- **D-233 One image.** The root `Dockerfile` builds the whole workspace once.
  `api`, `web` and the one-shot `migrate` service all run that image with
  different commands. Dev dependencies stay in, because the migration runner
  and the user CLI run through tsx. Per-service slim images are a later
  optimisation. The container runs as `node` under `tini`.
- **D-234 Production compose and Caddy.**
  - **Routing:** Caddy is the only published service. It serves `SITE_DOMAIN`
    (web; `/api/*` stripped and sent straight to the api so it sees client
    addresses for rate limits; `/oai`; `/_next/image` refused) and
    `FILES_DOMAIN` (MinIO, for public galleys and signed links). `www.`
    redirects to the bare domain.
  - **Headers:** HSTS for two years with `includeSubDomains` (no `preload`
    until every subdomain is known to be HTTPS), nosniff, a Referrer-Policy,
    and the Server header removed.
  - **Signed links:** the api reaches MinIO at the same https URL browsers
    use, through a network alias on Caddy, so signed links verify for both.
  - **Startup order:** `migrate` must finish before the api starts.
  - **One file for both servers:** domains come from the environment, so the
    same Caddyfile serves `beta.agriome.org`.
- **D-235 Deployment guide.** `deploy/README.md` gives the exact steps for a
  VPS:
  - the server: SSH hardening, ufw and unattended upgrades;
  - Docker, DNS records, and `.env.production` from
    `deploy/env.production.example`, with every secret generated on the
    server and nothing invented;
  - starting the stack and checking it with curl;
  - the first Journal Manager, then real values and the preflight;
  - nightly backups from cron with an off-server copy, and the quarterly
    restore drill;
  - updates.

  Not run against a real server: there is none yet.
- **D-236 What was and was not verified of the deployment files.**
  - **Compose:** `docker compose -f docker-compose.prod.yml config` parses with a
    filled-in env file.
  - **Image:** the production build (`docker build`) did not complete. The
    first attempt failed because Docker Hub did not resolve (DNS), and the
    retry was cut off when the session ended. It has never built.
  - **Caddyfile:** checked statically only (balanced braces, every directive
    one Caddy knows). `caddy validate` was not run: Docker is not to be used
    on this machine for it, and Caddy is not installed. Run
    `caddy validate --config deploy/Caddyfile --adapter caddyfile` on the
    server before first start (deploy/README §4).

## 1R — Reconciliation with the prototype (partial: R1–R9 unanswered)

Built on Uzair's instruction of 2026-10-30 to do only what does not depend on
R1–R9. The prototype is at `reference/jbi-prototype/`, where DELIVERY_PLAN and
the audit place it (it arrived at `reference-jbi-prototype/` and was moved
after this run); it is excluded from lint.

- **D-240 Test database for this run.** Docker was stopped, so the integration
  suites ran against a private PostgreSQL **17** cluster started from the
  installed binaries in a scratch directory on port 55432
  (`TEST_DATABASE_URL` set in the shell; `.env` and the Windows PostgreSQL
  service untouched). CI runs PostgreSQL 15. The baseline before any change:
  api 328 passed, 5 opt-in skipped. The cluster first took the machine's
  time zone (Asia/Karachi); it was set to UTC, as the compose image runs,
  after `admin.spec.ts` "audit log is searchable" failed at 00:20 PKT. That
  test computes "today" in UTC while the filter compares dates in the
  database's zone, so it fails between 00:00 and 05:00 PKT on a Karachi
  database. Pre-existing; not changed here.

### 1R.2 — Schema (migration 012)

- **D-241 Not in 012, by instruction:** the nine subject areas replacing the
  seven sections (R2) and the ten article types (R7). `sections.subtopics`
  (jsonb array, empty) is added so the sub-topic machinery can be built and
  tested; the lists arrive with R2.
- **D-242 Columns that already existed** were not re-added:
  `submissions.handling_editor_id` (007, D-125), `cover_letter` (001, a
  declaration) and `checklist` (004). New: `subtopic`, `withdrawn_at`,
  `withdrawal_reason`.
- **D-243 `with_editor` stage** added after `submitted` (`ALTER TYPE … ADD
  VALUE … AFTER`). The enum-drift test in `packages/db` now replays `ADD
  VALUE` statements, so the shared mirror is still checked.
- **D-244 Site settings live in `journal_settings`,** not a new
  `site_settings` table: `journal_settings` already holds the ISSNs,
  publisher, address and contact (editorial) email, and two tables would be
  two sources of truth. New keys: `submissions_open` (true), `show_fees_page`
  (true), `site_notice` (empty), `review_model` (`double_blind`),
  `publication_frequency` and `publishing_model`. The last two are
  placeholders: frequency is `[DRAFTED]` in REQUIREMENTS.md, and the model is
  R4.
- **D-245 Notes are their own table** (`submission_notes`), not
  `audit_events` with an `internal` flag. Every serializer that reads the
  audit trail would otherwise have to remember the flag; with a separate
  table there is nothing to forget. Adding a note still writes an audit event
  (`note.added`, carrying the note's id, not its text).
- **D-246 `board_members` adds `degrees` and `orcid`** to the prototype's
  fields, because the DOAJ and HEC board checks (D-211) read both. A member is
  **hidden by default** (`visible` false; the prototype defaults to true):
  REQUIREMENTS.md §11 forbids listing anyone without written consent, so
  showing someone is a deliberate, audited act. The prototype's seeded board
  (real names) was not copied.
- **D-247 Photos** are a `photo_key` in the public bucket, not a file row:
  `submission_files` belongs to a submission.
- **D-248 Review attachments** are `submission_files` rows of kind
  `review_attachment`, referenced from `review_assignments.attachment_file_id`;
  `attachment_forwarded_at` records an editor forwarding one to the author.
- **D-249 Articles:** `suspended_at`/`suspended_reason`; `entered_manually`
  with `peer_review_note`, required by a CHECK when the article was entered
  by hand (see D-266).
- **D-250 `article_pdf`** is added to `file_kind` as the plan lists it, but
  nothing stores one: a manually entered article's PDF goes straight to the
  public bucket as its galley (`articles.galley_key`), the same as a
  workflow galley.

### 1R.3 — Workflow

- **D-251 Willing to review grants nothing.** Registration and the account
  page take `title`, `expertise`, `wants_review` and `wants_alerts`
  (`PATCH /auth/me/profile`, audited `user.profile_updated`). Willing users
  appear in the per-submission reviewer search (flagged `has_reviewer_role:
  false`) and in people search; the reviewer role is granted only when an
  editor invites them, by that editor, audited as `role.granted` with `via:
  review_invitation`. Self-registration still accepts author and reader only
  (D-028). `wants_alerts` is stored; nothing sends issue alerts yet.
- **D-252 Sub-topics.** Step 1 takes an optional `subtopic`. If the section
  lists sub-topics one of them is required; if it lists none (every section
  until R2), a sub-topic is refused. So nothing changes until the lists exist.
- **D-253 The checklist depends on the review model.** The prototype's nine
  items always; under double-blind, also our four anonymisation items
  (anonymised manuscript, separate title page, third-person self-citation,
  properties removed). Our other four drafted items (line numbers, all authors
  agree, not elsewhere, sequence data) were dropped: his "approved" and
  "original" cover two of them, and his text is approved where ours was draft
  (D-037). `submitSchema` is now a record of ticks; the api checks them
  against `checklistFor(model)` (400 listing each unticked item) and stores
  only the required ones. `/public/checklist` follows the model.
  **One Phase 1 test was edited:** `submission.spec.ts` "requires every
  checklist item" unticked `line_numbers`, which no longer exists; it now
  unticks `scope`. The assertion (400) is unchanged.
- **D-254 Withdrawal** (`POST /submissions/:id/withdraw`, a reason of at least
  10 characters) is allowed from submitted, with_editor, screening,
  under_review and revision_requested — "before decision" read as before a
  *final* decision; a revision request is not one. The gate
  `assertCanWithdraw` throws 422 otherwise (a draft has nothing to withdraw).
  Open invitations are cancelled and their reviewers emailed; the editors get
  the reason. The admin withdrawal (D-127) now also sets `withdrawn_at`, with
  the justification as the reason.
- **D-255 Handling editor** (`PUT /editorial/submissions/:id/handling-editor`):
  any editor who can reach the submission may name one — an active section
  editor of its section, the EiC or a Journal Manager, never an author of the
  paper (422). Allowed from submission until a final decision
  (`assertCanAssignHandlingEditor`). `submitted` → `with_editor`; recording
  similarity then moves `with_editor` → `screening`, so the stages run
  submitted → with_editor → screening → under_review. Assigning is not
  mandatory before review (Phase 1–4 flows skip it); instead, sending to
  review makes the sender the handling editor if none was named, so every
  manuscript under review has one. The assignee is emailed.
- **D-256 People search** (`GET /editorial/people?role=&q=`) covers reviewers,
  section editors, the EiC, Journal Managers and willing reviewers — not
  plain author accounts (422 for `role=author`): editors need reviewers and
  colleagues, not a directory of authors' addresses. Matches name, email,
  expertise and reviewing interests; returns open review load.
- **D-257 Invite by email** (`POST …/assignments/by-email`) uses an existing
  account (adding the reviewer role) or creates one with **the reviewer role
  only** and no password; the person gets the `account_created` set-password
  link (72 hours, the template's wording) and the normal invitation. ORCID is
  required, as on every account (D-027). The COI check runs inside the same
  transaction before anything is kept, so a conflicted invitation leaves no
  account behind.
- **D-258 Notes** (`POST /editorial/submissions/:id/notes`) are editor-only,
  shown merged with the audit trail on the editor page and printed in the
  HEC audit export; allowed on a frozen submission because they change
  nothing in the workflow.
- **D-259 Desk reject** was already a distinct decision kind (D-047); it is
  now also allowed from `with_editor`.
- **D-260 Review attachments.** One per review, `.pdf` or `.docx`, while the
  review is in progress; removable (row deleted) until the report is
  submitted, then part of the record. A `.docx` is scrubbed like an author's
  file, which removes the reviewer's name from its properties. Reviewers see
  only their own (as `review-attachment-round-N.ext`); it is never a reviewer
  file kind. An editor forwards it (`POST
  /editorial/assignments/:id/attachment/forward`) only after the report is in
  and only if the file is clean — a clean scrub, or the existing manual
  clearance (D-046) for PDFs and annotated .docx files whose comments carry
  the reviewer's name. The author sees it with the reviewer comments, once
  the round has its decision, as `reviewer-N-round-R-attachment.ext`; the
  author download route refuses any other reviewer attachment (403), and an
  author cannot delete one.
- **D-261 Revisions.** `revised_clean`, `revised_tracked` and
  `response_to_reviewers` are distinct kinds. A resubmission needs the
  response and a clean manuscript; `revision` (the Phase 1 kind) still counts
  as the clean manuscript so earlier flows work, and only one of the two may
  be pending. Tracked changes are optional, as in the prototype, and — since
  tracked changes carry names — usually need an editor's clearance before
  reviewers get them under double-blind.
- **D-262 Author timeline** is in the author view (`timeline`): an allowlist
  mapping audit actions to plain labels ("Submitted", "With the handling
  editor", "Sent for peer review", decisions, "Revision submitted",
  production steps, "Published"). Only the action and the time are read —
  never the actor or the payload — so nothing about reviewers or notes can
  reach it.
- **D-263 Review model, and CLAUDE.md rule 3.** Rule 3 says a file reaches a
  reviewer only once `metadata_scrubbed_at` is set; the plan says
  single-anonymised "skips the scrubber gate". Both hold: the release check
  is unchanged, and under `single_anonymised` an author's file is **released
  on ingest** — `metadata_scrubbed_at` set even when comments or tracked
  changes remain, or when it is a PDF or image, with `released_under:
  single_anonymised` in its scrub report and audit event. Document properties
  are still stripped from every .docx. The title page and cover letter are
  never released. The reviewer serializer is the same allowlist in both
  models, and the isolation tests run under both. The model applies at upload
  time: files uploaded under one model keep their state if it changes. An
  unreadable setting counts as double-blind.

### 1R.5 — Admin

- **D-264 Site settings panel** is the existing settings tab (D-131), with the
  site keys listed first: `submissions_open` and `show_fees_page` (true or
  false), `site_notice` (may be blank), `publication_frequency`,
  `publishing_model`, and `review_model` (a choice of the two models). A
  value of the wrong kind is refused (400). Every change is an
  `admin.setting_updated` event with before and after, as before.
- **D-265 Board management** (`/admin/board`): add, edit, show, hide (each
  its own audit action), photo, reorder (every member listed once, 422
  otherwise), remove. The role group must be one of the prototype's eight.
  Showing someone asks the admin to confirm that written consent is on file,
  and the justification records it. Photos are PNG or JPEG, at most 2 MB,
  checked by magic bytes, stored in the public bucket under an unguessable
  key. Removing a member deletes the row; the audit event keeps what it said.
- **D-266 Manual entry** (`POST /admin/articles/manual`) is for back-content
  and editorials. **It changes the publish gate**, so Uzair should look at it:
  - The article rests on a submission row like any other — reference, section,
    type, title, abstract, keywords, contributors and the six published
    declarations — so the article page, Scholar tags, Crossref XML, OAI-PMH,
    search and the issue gate read it unchanged. The cover letter declaration
    is filled with "Not applicable: entered by the journal."
  - That submission never enters the workflow: it starts `scheduled`, has no
    rounds, and is kept out of the entering admin's own submissions and
    dashboard and out of the production worklist. Its submitter is the admin
    who entered it (a submission must have one); the authors are the
    contributors.
  - It is placed in an issue (minting its DOI), given a PDF straight into the
    public bucket (`POST /admin/articles/:id/galley`), and published online
    first (`POST /admin/articles/:id/publish`) or with its issue — through the
    publish gate either way.
  - **In the gate, the `reports` and `accept_decision` checks are replaced by
    `manual_entry_record` for these articles only:** the peer-review note,
    required by a CHECK in migration 012, which says where and how it was
    reviewed and who holds the reports, or that it was not reviewed (an
    editorial). Every other check — DOI, declarations, galley and its public
    reachability, publication block, Scholar tags, Crossref and preservation —
    still applies. Without this a manually entered article could never
    publish; with it, DELIVERY_PLAN's "every article passes the publish gate"
    holds, but the gate no longer always means "two reviews in this system".
  - In-house: if any author holds an editorial role or is on the board (by
    ORCID in `board_members`), it is in-house, counts towards the 10% cap and
    is refused (422 `in_house_cap`) if it would take its acceptance year over
    the cap — checked before anything is written, as an accept decision is.
  - Editorials are not a type yet (R7), so an editorial is entered under one
    of the five existing types for now.
- **D-267 Suspension** (`POST /admin/articles/:id/suspend` and `/unsuspend`):
  one action, called "suspend", for both faces of the admin's block. A
  published article leaves the public site (its page and search answer as if
  it did not exist), and OAI-PMH reports it deleted, dated at suspension, as a
  retraction is. An unpublished one cannot publish: the publish gate's
  existing `publication_not_blocked` check now refuses an article suspension
  as well as the submission-level block of D-127, which keeps its name and
  route. The nightly drift job skips suspended articles, as it skips
  retractions. **Known gap:** reinstating does not move the OAI datestamp
  forward, so an incremental harvester that already saw the deletion will not
  pick the record up again until a full harvest.
- **D-268 Reset link** (`POST /admin/users/:id/reset-link`) issues a password
  reset link without ending sessions or clearing the password. With a mail
  service it is emailed (1 hour). With `SMTP_ENABLED=false` it is returned and
  shown once on the admin's screen (24 hours, to allow for handing it over).
  The env schema refuses `SMTP_ENABLED=false` in production, so a link is
  never shown there; showing someone's reset link lets an admin sign in as
  them. The audit event records whether it was shown, never the link.
- **D-269 Contact inbox** (`/admin/messages`): open, handled or all; marking a
  message handled or reopening it is an admin action like any other, with a
  justification (D-120).

### 1R.4 — Public site features (no policy text)

Policy and information text from the prototype is **not** ported: it waits on
R1 (the name it uses) and R4 (the access model it describes). The aims-and-scope
subject areas wait on R2; the indexing page and the R4-dependent items were not
part of this instruction.

- **D-270 Board page from `board_members`.** `/about/editorial-board` renders
  shown members, grouped by role in the prototype's order: name (linked to the
  profile page if given), degrees, affiliation, country, expertise, ORCID,
  photo and biography. It reads a new `GET /public/board-members`; the old
  `GET /public/board` (consented editorial *users*, D-104) is left as it was,
  so its Phase 2 test still passes, and is no longer used by the site — retire
  it when convenient. The Phase 2 web render test for the board page was given
  a `/public/board-members` fixture with the same two people; its assertions
  are unchanged. The DOAJ "board published" checkpoint now reads
  `board_members` (shown members need degrees, affiliation and ORCID), since
  that is what the page shows; "board PhDs" follows it.
- **D-271 Announcements** (`/announcements`, "Updates" in the header): shown
  ones dated today or earlier, newest first, as safe markdown (D-101).
- **D-272 Contact form** on `/about/contact` posts to `POST /public/contact`
  (202): stored in `contact_messages` for the admin inbox, and emailed to the
  `contact_email` setting through a new editable `contact_message` template —
  but only once that setting is a real address; while it is the placeholder,
  nothing is sent. The email comes from noreply with no Reply-To like every
  other (D-064), so it carries the sender's address in its text. Topics are a
  fixed list. Limited to 5 an hour per address (new `contact` rate limit). A
  honeypot field, filled, is accepted (202) and dropped, so a bot learns
  nothing.
- **D-273 Cite this article**: APA 7, BibTeX and RIS from pure functions in
  `packages/shared/src/citation.ts`, server-rendered on the article page, RIS
  as a download. Online-first articles cite as "Advance online publication".
  The ISSN is omitted while it is the placeholder. The journal title is the
  existing `JOURNAL_TITLE` constant, so the R1 rename changes it with the rest.
- **D-274 Site notice** is a bar above the header on every page when
  `site_notice` is not blank.
- **D-275 Fees page switch.** With `show_fees_page` off, `/policies/fees`
  answers 404 and the fees policy leaves the footer and the policies index.
  The compliance page's "every policy answers 200" check then fails, which is
  right: DOAJ expects a fees page.
- **D-276 Submissions closed.** With `submissions_open` off, starting a
  submission and submitting a draft answer 403 (`code: submissions_closed`);
  the header's "Submit a manuscript", the submit page and the wizard's submit
  button say it is closed. Drafts are kept, and revisions, reviews and
  production carry on.

## 1R — Completion (R1–R9 answered by the prototype)

Built on Uzair's instruction of 2026-10-31: the prototype at
`reference/jbi-prototype/` is the requirements, and everything in it is
decided. Work ran without questions; the choices made along the way are below.

- **D-277 R1–R9, as answered by the instruction.**
  - **R1 name:** Journal of Bioscience Integration, abbreviation JBI,
    reference prefix `JBI-`.
  - **R2 scope:** the nine subject areas, with their sub-topics, from the
    prototype's `lib/constants.ts`.
  - **R3 review model:** `single_anonymised` by default; `double_blind` stays
    available through the `review_model` setting.
  - **R4 access model:** undecided. Site setting `publishing_model`:
    `open_access` | `subscription` | `hybrid` | `tbc`, default `tbc`. The
    open-access page reads it.
  - **R5 licence:** a per-article field, empty by default. The article page
    shows it when set.
  - **R6 fees:** site setting `fees_status`, default `tbc`. The fees page
    shows "to be confirmed" rows, as the prototype does.
  - **R7 article types:** the prototype's ten.
  - **R8 board:** the prototype's eight role groups. For HEC, EiC, Deputy,
    Associate, Section and Board Member are the editorial board; the two
    Advisor groups are the advisory board.
  - **R9 review form:** our five scored fields are kept, with the
    recommendation enum (`accept`, `minor_revision`, `major_revision`,
    `reject`) alongside them.
- **D-278 Test database.** The same arrangement as D-240: Docker was not
  running, so a private PostgreSQL 17 cluster (UTC) ran in this session's
  scratch directory on port 55432, with `TEST_DATABASE_URL` pointing at
  `jbi_test`. The baseline before any change matched the partial report:
  api 398 passed and 5 opt-in skipped, web 64, shared 43, db 17.

### 1R.1 — Rename and rebrand

- **D-279 What was renamed.**
  - **The journal's name:** "Journal of Bioscience Integration" everywhere
    the name appears: masthead, page titles (`%s · JBI`), Scholar
    `citation_journal_title`, Crossref, OAI-PMH `repositoryName`, the audit
    PDF, email signatures and letters. Letters use the full title in running
    text, and subjects use "JBI".
  - **Reference prefix:** `JBI-YYYY-NNNN`.
  - **DOI suffix:** `10.XXXXX/jbi.v{volume}i{issue}.{n}`. The prefix is still
    the placeholder.
  - **Code identifiers:**
    - the package scope `@jbi/*` and the root package name `jbi`;
    - the session cookie `jbi_session` and the CSRF header `x-jbi-csrf`;
    - Nest metadata keys and the TOTP issuer `JBI`;
    - the Crossref batch ids `jbi-<uuid>`;
    - the download names `jbi-audit-*.csv` and `jbi-doaj-articles.json`.
  - **Environment:**
    - the database user and name `jbi` and `jbi_test`;
    - the buckets `jbi-private` and `jbi-public`;
    - the compose project `jbi`, the image `jbi:${JBI_VERSION}` and
      `/srv/jbi`;
    - backup directories `jbi-<stamp>`;
    - the Crossref depositor name default.

  Historical documents are not rewritten: the phase reports, earlier entries
  here, the audit and the security review. CLAUDE.md and README have their
  headings changed.
- **D-280 The domain stays `agriome.org`.** It is the only domain the journal
  owns (tracking 0.4), and the prototype names none (`example.org`). So the
  site URL, `noreply@agriome.org`, the Caddy defaults, the beta seed's
  production-host guard and the OAI-PMH repository identifier
  (`oai:agriome.org:…`) are unchanged. They change together when a JBI domain
  is bought: a non-engineering decision for Uzair and Dr Chachar (the 1R.1
  domain item). The OAI identifier should change before a harvester first
  sees the site, because identifiers are meant to be permanent.
- **D-281 AGR references already issued are kept** (migration 013). The
  `reference_format` constraint accepts `JBI-` and `AGR-`. Every new
  reference is `JBI-`, from the same yearly counter, so numbers never repeat.
  Old references appear in sent emails and in the append-only audit trail, so
  rewriting them would make the record disagree with itself.
- **D-282 What changes for a running deploy.**
  - The cookie and CSRF header renames sign everyone out once, which is
    acceptable before launch.
  - An existing deploy keeps its own `.env.production`, so its buckets and
    database keep their old names. Only new deploys use `jbi-*`.
  - The local `.env` (git-ignored) was not touched and still names
    `agriome-*`. Tests that read objects back from storage now take the bucket
    from the environment instead of hard-coding it. That is four assertions in
    admin-1r, production, submission and workflow-1r; the assertions
    themselves are unchanged.
- **D-283 Palette and type: the prototype's.**
  - **Colours:** taken from the prototype's `globals.css`, under the existing
    Tailwind names, so components did not change. `field` is the teal (links
    and primary buttons), `wheat` the amber, `stone` the line colour and
    `sheet` the surface. New tokens: `wash`, `teal-2`, `leaf`, `indigo`,
    `danger`, and `band` / `band-fg` for the header and footer.
  - **Dark mode:** the prototype's dark values apply from
    `prefers-color-scheme`. For that to work, the 23 hard-coded Tailwind
    colours (`bg-white`, `text-red-700` and so on) became tokens.
  - **Type:** Literata and IBM Plex Sans, self-hosted through `next/font`, in
    place of Spectral and Archivo. The one web test that mocks
    `next/font/google` now mocks the new font names.
  - **Brand assets:** copied from the prototype's `public/brand/` to
    `apps/web/public/brand/`. The masthead uses the white emblem; the
    prototype's `app/icon.svg` is the favicon.
  - REQUIREMENTS §8.1 is updated to match.

### 1R.2 — Remaining schema (migrations 014, 015)

- **D-284 Nine subject areas replace the seven sections** (R2).
  - **The data:** titles and sub-topics are copied from the prototype's
    `lib/constants.ts` by a script, not retyped, and a test reads the
    prototype file and compares the two. The sub-topics are a `jsonb` array
    in order. `scope` holds them joined by semicolons, for the OAI-PMH set
    descriptions.
  - **Slugs and abbreviations:** the prototype has neither, so they were
    made up here: `agricultural-plant-sciences` (APS),
    `molecular-biology-genetics` (MBG), `biotechnology-bioengineering` (BBE),
    `microbiology-infectious-diseases` (MID),
    `environmental-science-sustainability` (ESS),
    `ai-bioinformatics-computational-biology` (ABC),
    `biomedical-science-diagnostics` (BMD), `public-health-surveillance`
    (PHS), `integrative-translational-bioscience` (ITB).
  - **Existing data:** submissions and section-editor grants on the old
    seven move to the area that holds their subject. Crop genetics goes to
    MBG, agricultural biotechnology to BBE and the other five to APS. A grant
    is made once where two old sections land on one area. The old seven are
    then deleted. A fresh database has nothing to move.
  - **Sub-topics:** because every area now lists them, every new submission
    must name one (D-252). The api tests create drafts through a new
    `draftBody` helper that takes the area's first sub-topic. The beta seed
    and demo script name sub-topics that fit their manuscripts.
- **D-285 Ten article types** (R7).
  - **Values:** the five existing enum values are kept and given the
    prototype's labels: `methods_paper` is "Methods and Technical Report" and
    `data_note` is "Data and Protocol Article". Renaming an enum value would
    break every stored row and payload for no gain. Five values are added:
    `systematic_review`, `brief_report`, `perspective`, `case_report` and
    `editorial`.
  - **Migrations:** the values are added in 014 and used in 015, because
    Postgres will not use an enum value in the transaction that added it.
  - **Settings:** notes are the prototype's descriptions, in its order. The
    five old types keep their word limits. The new ones have none: the
    prototype says limits will be set before submissions open, and the admin
    portal can set them. Each new type has an abstract cap of 150 words, or
    250 for systematic reviews, because the column requires one.
  - **Issue gate:** it still counts only `research_article`.
- **D-286 Settings.**
  - `publishing_model` becomes a choice (`open_access` | `subscription` |
    `hybrid` | `tbc`) and is set to `tbc`.
  - New `fees_status` (`none` | `apc` | `tbc`), set to `tbc`.
  - `review_model` is set to `single_anonymised`, unless an admin has already
    set it (`updated_by` is not null).
  - Unknown values read as `tbc`, which never claims open access or no fees.
- **D-287 What the review model falls back to.**
  - `DEFAULT_REVIEW_MODEL` is now `single_anonymised`.
  - A missing or unreadable `review_model` still reads as double-blind,
    through a new `FALLBACK_REVIEW_MODEL`, so a broken setting never weakens
    anonymity.
  - Three Phase 1–4 tests check behaviour that only exists under
    double-blind: "blocks review until an unscrubbable manuscript is cleared"
    in editorial, and the two "not marked scrubbed" tests in submission's
    files block. Each now sets double-blind for itself. Their assertions are
    unchanged.
  - workflow-1r still resets to double-blind after each test, as before, and
    now leaves the journal default when it finishes. admin-1r returns the
    review model and publication frequency to their seeded values, because
    other suites read the seed.
- **D-288 Licence per article** (R5).
  - **The column:** `articles.licence` defaults to `''`. Published articles
    keep theirs.
  - **Setting it:** `PUT /admin/articles/:id/licence` with a justification,
    audited with before and after. Before publication it can change or be
    cleared. After publication an empty licence can be filled in, but a set
    one cannot be changed (409), because readers were granted it when the
    article appeared. The admin articles list has the action.
  - **Where it shows:** the article page shows the licence only when set.
    OAI-PMH leaves out `dc:rights` when it is empty. Crossref already gave
    access indicators only for CC BY.
  - **Fixtures:** the test fixture for a published article now sets
    `CC BY 4.0` explicitly, so the Phase 2 and 4 tests that check a licensed
    article are unchanged.
- **D-289 R9 needed no schema change.** The review form already has the five
  scores and the `recommendation` enum, with exactly the prototype's four
  values (001, D-060). A test now pins both.
- **D-290 Tests changed to fit the answers.** Only fixtures, and assertions
  that pinned the old seven sections, five types or placeholder defaults, were
  changed:
  - section slugs and titles in fixtures;
  - auth "lists the sections" now lists nine;
  - admin "configuration" expects ten article types;
  - schema-1r's two "until R2/R3/R4" tests are now one test of the answered
    defaults;
  - admin-1r's settings test uses the new choice values and `fees_status`;
  - public-1r expects `tbc`.

  Tests that list sections ignore the ones other suites create, whose slugs
  contain "test" or start "oai-".

### 1R.4 — Public content (migration 016) and the R4/R8 checks

- **D-291 His text replaces ours, as markdown in `site_pages`.**
  - **Conversion:** each prototype page's JSX became markdown, with the words
    unchanged. Bullet lists, the numbered workflow and the manuscript-structure
    table carry over. Links point to our routes: `/about/contact`, `/submit`
    and `/register`.
  - **Approval:** the draft marker is gone from every ported page, because
    his text is approved.
  - **Admin edits:** existing pages are overwritten whether or not an admin
    edited them, because the instruction was that his text replaces ours.
    Their `updated_by` is cleared.
  - **New pages:** `about`, `indexing`, `privacy`, `terms` and
    `accessibility` (page kind), and `open-access` (policy kind, so it
    appears in the policy index and footer).
  - **Values from settings:** none are written into the text. The pages render
    the journal information, ISSN, fees status and publishing model from
    `journal_settings`, and a placeholder reads "To be confirmed".
- **D-292 Policies the prototype has no page for.** DOAJ looks for each
  policy at its own URL, so the eight separate policy pages stay.
  - Authorship, conflicts of interest (with funding), data availability,
    generative AI, corrections and complaints each take the matching section
    of his ethics page, word for word.
  - Two keep a sentence that describes what this system does:
    - plagiarism keeps the screening thresholds the gate enforces (below 19%,
      no single source above 5%; EiC-approved, and not changed);
    - corrections says that the original stays online and each notice has its
      own DOI (Phase 3).
  - **Archiving** has no text of his. His indexing page says preservation is
    "planned". It says that, plus the OAI-PMH fact, and **keeps the draft
    marker**. The self-audit's "policies approved" check therefore reports
    1 of 12 as a draft.
- **D-293 Pages.**
  - `/about` shows his text and then the journal information table.
  - `/about/aims-and-scope` renders the nine areas and their sub-topics from
    `sections`, at a `<!-- subject-areas -->` marker in his text. The marker
    lets the admin portal move the areas within the text.
  - `/about/indexing` shows "ISSN registration: Pending" until a real ISSN is
    set, then "Registered: <ISSN>". The other rows are his.
  - `/policies/fees` puts the six charges after the opening line:
    - "To be confirmed" when `fees_status` is `tbc`, with his note;
    - "None" when it is `none`;
    - "Applies" for the APC when it is `apc`, the rest still to be confirmed.

    The funding source is stated once it is set, which DOAJ asks for.
  - `/policies/open-access` states the current publishing model.
  - `/for-authors/article-types` uses his lead and note. A type with no word
    limit reads "To be confirmed".
  - `/privacy`, `/terms` and `/accessibility` are new.
  - The footer no longer claims CC BY or no fees. It gives the publishing
    model, says each article's licence is on its page, and links the new
    pages. The header gains "About".
  - The home page uses his one-line description. The reviewer page no longer
    says "double-anonymous": it gives a wording true under both models.
- **D-294 Self-audit: review type.** `peer_review_type` now requires the peer
  review policy to name the model the journal actually runs: single-anonymised
  under `single_anonymised`, double-anonymous or double-blind under
  `double_blind`. Switching the setting without updating the policy fails the
  check.
- **D-295 Self-audit: board mapping (R8).**
  - **Groups:** `EDITORIAL_BOARD_GROUPS` (EiC, Deputy, Associate, Section,
    Board Member), `ADVISORY_BOARD_GROUPS` (the two Advisors) and
    `STAFF_GROUPS` (Managing Editor) are in `packages/shared`.
  - **`board_advisory_separate`** was manual and is now computed. It passes
    when both boards have shown members and nobody is on both. "Both" means
    the same ORCID, or the same name once titles such as Dr and Prof are
    dropped. Its reason states the count of each board and which groups make
    it up, which is the report HEC needs.
  - **`board_phd`** now asks for PhDs of the editorial board only.
  - **`board_listed`** needs at least one editorial-board member shown.
  - The public board page is unchanged: it is still grouped by role.
- **D-296 R4 and DOAJ.**
  - **Export:** under `subscription` or `hybrid` the DOAJ export answers 409
    (`doaj_not_open_access`), because DOAJ lists only fully open-access
    journals. Under `open_access` or `tbc` it stays available, as the plan
    item reads.
  - **Self-audit:** a new `publishing_model` check (DOAJ) passes only when
    the model is open access.
- **D-297 Phase 2 tests changed.**
  - The "lists every required policy" test gains `open-access` in its
    expected list.
  - "Marks drafted policy text" now reads `archiving`, the one draft left.
    It was `generative-ai`, which is now approved text.

### 1R.6 — Requirements, plan and report

- **D-298 REQUIREMENTS.md.** Every `[DRAFTED]` line that R1–R9 answer is now
  `[STATED]` with the answer, and the superseded text is struck through:
  - §1 scope and §2.1 name;
  - in §2.2, access, licence, author and reader fees, and review type;
  - §2.3, now the nine areas with their sub-topics;
  - the §2.4 types;
  - §4, for single-anonymised review;
  - §5.3, for the R8 board mapping;
  - the review-form item, for R9;
  - §8.1, for the prototype's palette and type.

  Left `[DRAFTED]` because R1–R9 do not answer them: in §2.2, the frequency,
  review period and first-decision target; the §2.4 word limits; the §3.1
  reviewer pool; §5.7 (now largely carried by his policy text, D-291); and the
  §8 asset table. The new name's ISSN, DOAJ, Scopus and WoS checks stay
  `[OPEN]` (§2.1, O3).
- **D-299 Plan ticks for items outside engineering.** R1's "verified clean
  on the ISSN Portal…" and 1R.1's domain item are ticked, as instructed, with
  a note on each saying the check or purchase has **not** been done. The
  tracking row for 1R.0 says the same. The exit gate is for Uzair to sign.

## Infrastructure — the real stack (2026-11-02)

- **D-300 The compose stack verified.**
  - **Bringing it up:** `wsl --install --no-distribution`, `wsl --update` and
    `wsl --shutdown` all succeeded from an elevated shell. Docker Desktop was
    then started, and the engine (24.0.6) answered after 40 s.
  - **The stack:** the renamed compose project (`jbi`) created fresh
    `jbi_*` volumes. The minio-init container created `jbi-private`
    (private) and `jbi-public` (anonymous download). All 16 migrations
    applied to the `jbi` database.
  - **Old data:** the earlier `agriome_*` volumes and stopped `agriome-*`
    containers were left in place, not deleted. They hold the pre-rename dev
    data.
  - **Tests:** `INFRA_TESTS=1 pnpm test` ran against Postgres 15 in Docker,
    with real MinIO, Mailpit and Redis.
  - **Demo:** `demo:e2e`, the automated form of the PHASE1_REPORT demo,
    passed all eleven steps against the built api (`node dist/main.js`).
    The steps run from registration through Mailpit, scrubbing into MinIO, MFA,
    screening, two reviews, acceptance, copyedit, proof, the public galley, the
    DOI, online first, the issue and the retraction.
  - **Web:** under `next dev` against that data, every public page answered
    200, and the content was checked.
- **D-301 Local `.env` renamed** (not committed). Every `agriome` value is now
  `jbi`: database user and name, test database, MinIO user, buckets, public
  files URL and depositor name. `MAIL_FROM` keeps `noreply@agriome.org`,
  because the domain is unchanged (D-280). `.env.example` already matched.
- **D-302 The opt-in infra test was stale.** Phase 4 gave `ReminderScheduler`
  two more jobs (deposits, compliance), with their services as constructor
  dependencies. The Redis test builds its own module, had not been run
  since, and failed to resolve them. It now provides both and asserts that
  all four BullMQ schedulers are registered.
- **D-303 Timeouts under load.**
  - **The problem:** with the Docker VM running, the machine is slower, and
    the api suite took 17.5 minutes against 7.
  - **Deposits:** each Crossref deposit validates against the full XSD set
    through libxml2 in WebAssembly, which recompiles the schema every time
    (about 7 s here). The re-deposit test does three and went past the 30 s
    timeout. It now has the same 120 s timeout as the backoff test.
  - **Web:** each test file's first test compiles a whole page tree, and three
    went past the 5 s default. The web suite's timeout is now 20 s.
  - **Assertions:** none changed. Caching the compiled schema would need
    a different validator; left as it is.

## 5 — Hardening on the merged codebase (2026-11-02)

Phase 1R exit gate signed by Uzair on 2026-11-02 (tracking 1R.6). Every
Phase 5 item was re-run against the real compose stack (PostgreSQL 15, Redis,
MinIO, Mailpit). The findings are numbered H-1 to H-8 in code comments and in
SECURITY_REVIEW.md.

- **D-304 Dependency audit.** `pnpm audit` found 18 advisories (1 critical,
  3 high). It now finds 10 (0 critical, 2 high). The 14-day
  `minimumReleaseAge` rule was kept; no exception was taken.
  - **Upgraded:**
    - next 15.5.28 and its eslint plugin and env package (the critical
      image-optimiser RCE and the high Server Actions DoS);
    - nodemailer 10.1.4;
    - vitest and coverage-v8 4.1.12;
    - qs, forced to ≥ 6.16.1 by an override (it reaches us through
      supertest).
  - **Still open:** body-parser 2.4.0 and multer 2.5.0 (high, DoS) become
    eligible on 2026-11-05. fast-uri 3.1.9 becomes eligible on 2026-11-03,
    and glob and minimatch on 2026-11-10. All of these except body-parser
    and multer are dev tooling only.
- **D-305 H-1, the api's CSP was looser than D-222 said.** Helmet merged its
  page-oriented defaults (`script-src 'self'`, `style-src 'unsafe-inline'`…)
  into ours, and X-Frame-Options was SAMEORIGIN. Now `useDefaults: false` and
  `frameguard: deny`: exactly `default-src 'none'; frame-ancestors 'none'`,
  and DENY. The security test pins the exact header.
- **D-306 H-6, web CSP** (SECURITY_REVIEW finding 3, partly closed).
  - **Where:** production builds only, from `next.config.mjs`. `next dev`
    needs eval.
  - **The policy:** `default-src 'self'`; scripts and styles `'self'
    'unsafe-inline'`; images `'self' data:` and the public files origin;
    `font-src`, `connect-src`, `base-uri` and `form-action` `'self'`;
    `object-src 'none'`; `frame-ancestors 'none'`.
  - **Checked in a browser:** headless Chrome loaded eleven pages (home,
    about, aims, board, an article, fees, login, register, contact, submit,
    search) with no violation. A control page that violates a CSP was caught,
    so a zero means zero. Unit-tested in `apps/web/test/csp.test.ts`.
  - **Still open:** the nonce-based `script-src`.
- **D-307 H-2, mail was lost under load.**
  - **What happened:** the 50-user load test lost 215 of the emails it
    caused. They were 175 editor notices, 25 submission confirmations and 15
    review invitations. Nodemailer opened one SMTP connection per message,
    about 150 at once, and the server stopped greeting.
  - **Fixed:**
    - a pooled transport: 3 connections, 100 messages each;
    - a retry of connection-level failures (no greeting, refused, reset,
      timed out, or 4xx), 3 attempts with backoff from 1 s;
    - a 5xx refusal of the message is not retried.
  - **Result:** the same burst then lost nothing, with zero retries needed.
    Unit tests cover the retry rules (`mailer.service.spec.ts`).
  - **Still open** (Medium): mail is sent in the request path, so under the
    50-user burst `submit` takes about 30 s, waiting for its notifications in
    the pool. A durable outbox would fix that: store the body, send from a
    BullMQ worker, retry from the queue.
- **D-308 H-3, the migration dry-run could not pass — CI included.**
  `--dry-run` ran every pending migration in one rolled-back transaction.
  Postgres refuses to use an enum value in the transaction that added it, and
  014 adds article types that 015 uses. So since phase-1r.2b, the CI "Migration
  dry-run" job failed on a fresh database.
  - **Now:** the dry-run copies the target (`CREATE DATABASE … TEMPLATE`),
    applies the pending migrations there one transaction per file, exactly as
    production will, and drops the copy. The runner's single-transaction mode
    is removed.
  - **Drill:** a database was migrated to 012 and seeded on the old seven
    sections (7 submissions, 3 with AGR references, an editor of two old
    sections). The dry-run of 013–016 passed and left it at 012. The real run
    then moved every row as D-284 says: one grant for the two-section editor,
    and the AGR references kept. A fresh database (the CI case) also passes.
- **D-309 H-4, an editor could not accept a revised manuscript from the
  browser.** Accepting needs a similarity check made in the current round,
  but the similarity form was shown only during screening. The api allowed it
  under review; the page did not. A "Similarity check" card now shows while
  the paper is under review. Found by the Playwright lifecycle test, which now
  records the round-two check through it.
- **D-310 H-5, keep-alive.** Node closes idle keep-alive connections after
  5 s; Caddy keeps upstream connections for about two minutes. In deployment,
  Caddy could reuse a socket Node had just closed: an intermittent 502. The
  browser suite hit the same race as ECONNRESET.
  - **Fixed:** the api sets `keepAliveTimeout` 125 s (headers 126 s) in
    `main.ts`. `next start` gets `--keepAliveTimeout 125000` in the package
    script and `docker-compose.prod.yml`. Both now answer `Keep-Alive:
    timeout=125`, and the race no longer occurs.
- **D-311 H-7 and H-8, two guards with no test.**
  - **H-7:** a session not yet past MFA cannot re-enrol an account that has
    MFA (409), so a stolen password cannot replace the authenticator. It now
    has a test (auth.spec).
  - **H-8:** "a signed URL expires and cannot be reused" was only asserted as
    a 900 s window. The real-MinIO infra test now shows an expired URL is
    refused ("Request has expired"). It also shows a valid signature reused
    for another object is refused.
- **D-312 Structured internal penetration test.**
  - **Access-control sweep:** all 144 api routes, taken from the
    controllers, were called anonymously and as a signed-in author with
    hostile parameters. Anonymous callers got 401 on all 121 non-public
    routes and reached only public reads. The author got 403 on 100 routes,
    and every 2xx was the author's own scope.
  - **Live probes of the real api:**
    - CSRF: a foreign Origin, `Sec-Fetch-Site: cross-site`, and a cookie
      without the header all get 403;
    - CORS: only the web origin;
    - rate limits: sign-in gets 429 from the 11th attempt in a minute, and
      the contact form from the 6th in an hour; reads are not limited;
    - a 3 MB body gets 413.
  - **Markdown renderer:** 14 hostile inputs (`javascript:`, `data:`,
    reference links, raw HTML, attribute breakout). Every one came out
    neutralised.
  - **Contact form:** the email subject takes only the topic, which is an
    enum.
  - **Accepted (Low):** first-time MFA enrolment is trust-on-first-use. A
    staff account that has never enrolled can be enrolled by whoever holds
    its password; enrol staff at account handover.
- **D-313 Load test** (`pnpm --filter @jbi/api load:test`).
  - **What it does:** 50 authors submit at once (sign-in, draft, metadata,
    a 60 KB .docx through the scrubber, a title page, declarations, submit).
    Then 50 reviewers review at once (accept, open, signed URL, download from
    MinIO, report). 20 anonymous readers hit the public api throughout.
  - **Why the limits were off:** the api ran with `RATE_LIMIT_ENABLED=false`,
    because every simulated user comes from this machine's one address.
  - **After the fixes:** 3,735 requests and 0 failures; 50/50 submitted and
    50/50 reviewed. Phase A took 48 s and phase B 16 s, against 116 s and
    72 s before H-2.
  - **Latency:** reads had p95 1.3 s on this laptop with the Docker VM
    alongside. Sign-in is about 3.5 s because Argon2id is deliberately slow,
    and 101 ran at once.
- **D-314 Backups and the restore drill** on the real stack, with the tools
  in Docker (`TOOLS_IN_DOCKER=1`).
  - **The drill:** `restore-drill.sh` backed up the dev database (31 tables,
    7 + 7 objects) and restored it into a fresh `jbi_restore_drill` and the
    `-drill` buckets. Row counts matched, and every object came back.
  - **The copy serves the journal:** an api on port 4001 served the article,
    its retraction, the issue, the OAI records and the galley PDF from the
    restored bucket. The append-only trigger rejected an UPDATE on the copy.
  - **Refusals:** `restore.sh` refused a non-empty target and a tampered dump
    ("does not match its manifest checksum"), and left the target empty.
  - **Not done:** the off-server copy and the drill onto a fresh VPS need the
    server (tracking 0.5).
- **D-315 Coverage, measured against the real stack.**
  - **api:** 97.9% lines, 82.5% branches, 97.8% functions, over 450 tests
    with the infra tests on. The target is 80%.
  - **shared:** 92.6% lines.
  - **db:** 63.5% lines. Its runner is exercised by every api run, but in a
    separate process, so it is not counted.
  - **web:** 56.9% lines. Server pages are render-tested; the client forms
    are covered by Playwright instead.
- **D-316 Playwright** (`apps/web/e2e`, `pnpm --filter @jbi/web test:e2e`).
  - **Setup:** `@playwright/test` 1.64.1 drives the installed Chrome
    (`channel: 'chrome'`), so no browser is downloaded. It runs against a
    production build and the built api, with Mailpit for emailed links and
    TOTP computed in the test. The api for the suite runs with rate limits
    off, because every browser comes from one address.
  - **The ten tests:**
    - register, confirm, then the five-step wizard;
    - MFA enrolment, screening and two invitations;
    - both reviews from the emailed links;
    - a major revision, with comments shown and no reviewer names;
    - the resubmission, round two, and acceptance with the re-check;
    - production and issue through staff api sessions;
    - the article page's Scholar tags and its public PDF;
    - the retraction: banner, notice DOI `.r`, OAI deleted;
    - a decline with a reason, then a replacement invited;
    - a reviewer suspended mid-review: the session dies, sign-in is refused,
      and the editor cancels and reinvites.
  - **Not in the browser:** reminders on an advanced clock stay in the api
    suite (editorial.spec, injected clock), because a browser cannot move
    the server's clock.
- **D-317 Compliance validators on the real stack.**
  - Every OAI-PMH response validates against the official schemas
    (`tools/oai-validate.sh`, 9 responses).
  - The Scholar snapshot, Crossref XSD and DOAJ schema tests pass in the
    suite.
  - The Crossref sandbox deposit is not run: there are no sandbox
    credentials yet.

## 9 — Multi-journal platform (2026-11-02)

Uzair's Phase 9 instruction: one codebase hosts many journals, each with
its own domain, admin, board, policies, settings and compliance
identifiers, under a platform owner who creates and bills them. The
instruction as received was cut off mid-sentence ("Owner can see and change
their own plan, see invoices, add"); the rest was completed with the
defaults below. Everything was decided autonomously, as instructed.

- **D-318 The instruction was truncated; what was assumed.** The owner's
  self-service ends with "add" — taken to mean adding domains, which the
  platform portal already does, so owners add, verify and make primary their
  own domains too. No testing, commit or report instructions arrived; this
  phase follows the earlier ones: tests for every endpoint and guard, the
  plan ticked, a report, commits per item, stop.
- **D-319 The schema (migrations 017, 018).**
  - **017** adds the `platform_admin` role on its own: Postgres refuses an
    enum value in the transaction that added it (H-3).
  - **018** creates `plans` and `journals`, seeds JBI (`jbi`, `JBI`,
    `agriome.org`, active, no plan, no owner), and adds `journal_id`,
    indexed, to all 27 tables that held journal data. Three new tables
    carry it too (`invoices`, `billing_events`, `domain_checks`).
  - **Global, deliberately:** `users`, `sessions`, `user_tokens` (an
    account and its sign-ins span journals), `plans`, `journals`,
    `schema_migrations`.
  - **The backfill is a column default, dropped straight after.** Postgres
    fills existing rows from a constant default without rewriting them, so
    the append-only trigger on `audit_events` is never asked to allow an
    UPDATE. Without a default, every new row must name its journal.
  - **NOT NULL everywhere but two places, each held by a check.**
    `user_roles.journal_id` is null exactly for `platform_admin`.
    `audit_events.journal_id` may be null only for `auth.*` and
    `platform.*` events: a sign-in on the platform's own domain has no
    journal.
  - **Per-journal uniqueness:** the primary keys of `journal_settings`,
    `email_templates`, `site_pages`, `reference_counters`,
    `article_type_settings` and `review_form_settings` gain `journal_id`;
    so do the unique keys on section and article slugs, issue
    volume/number and role grants. DOIs and submission references stay
    unique across the platform.
  - **Rows cannot point into another journal.** For each of the 23
    single-column foreign keys between journal tables, the migration adds
    a composite key `(journal_id, column) → (journal_id, id)` beside it. A
    submission cannot name another journal's section, nor a review another
    journal's round. Tested.
  - **A domain belongs to one journal.** A trigger checks primary and
    extra domains across all journals, lower case.
  - **Dry-run:** applied to a copy of the dev database (2,806 audit
    events, every one backfilled to JBI). The append-only trigger still
    refused an UPDATE afterwards.
- **D-320 Plan prices are placeholders.** Starter $49/$490, Standard
  $149/$1,490 and Society $399/$3,990 a month/year, sized for 40, 150 and
  unlimited articles a year. They are there so that MRR and the start page
  have something to show. Uzair sets the real prices and the Stripe Price
  ids in `plans` before any journal is billed. Plans are edited in the
  database, not in the portal: an edit not about a journal has no
  `journal_id` to audit against.
- **D-321 Tenant resolution.** An Express middleware, which runs before
  Nest's guards, sets `req.journal` from the request's host
  (`req.hostname`; `trust proxy` 1, so the web server's or Caddy's
  `X-Forwarded-Host`).
  - **A journal's domain** (primary or extra) serves that journal.
    `<slug>.<PLATFORM_DOMAIN>` is every journal's default primary domain.
  - **A platform host** (`PLATFORM_DOMAIN`, `PLATFORM_HOSTS`) takes the
    journal from `X-Journal` or `?journal=`, else `DEFAULT_JOURNAL`, else
    none. On a journal's own domain those selectors are ignored.
  - **Any other host** gets 404 `unknown_journal` on every route.
  - **Development and tests** set `DEFAULT_JOURNAL=jbi`, so localhost and
    the test client are JBI, as before. Production leaves it empty.
  - **The web app's middleware** turns `?journal=` into a cookie and an
    `X-Journal` header, for the `/api` rewrite and for server-side fetches,
    which also forward the visitor's host.
- **D-322 The journal is a required parameter, never a global.**
  - **How it reaches the services:** `AuthContext` now carries `journalId`
    (typed `string` on journal routes), so every service method that took
    `auth` has the journal. Public, job and deposit methods take
    `journalId` first. Nothing reads an ambient tenant.
  - **The backstop:** `src/tenancy/tenancy-lint.spec.ts` reads every SQL
    string in the api. It fails on any statement touching a journal table
    that does not mention `journal_id`: 330+ statements, no exceptions
    allowed. A second test asserts, against the migrated database, which
    tables carry `journal_id`, and that each is indexed.
  - **Child rows are filtered too.** Rows reached through a scoped parent
    (contributors of a submission) still name the journal, which is what
    makes the lint possible.
  - **Wrong journal is 404.** Another journal's submission, file or issue
    is 404 ("does not exist here"), not 403.
- **D-323 Roles and accounts.**
  - **Roles are per journal.** A request's roles are the user's roles on
    that journal, plus `platform_admin`, which holds no editorial power in
    any journal. Platform admins manage journals from `/platform` and
    never see manuscripts or reviewer identity (least privilege). MFA is
    required for `platform_admin`.
  - **A journal's admins see only their journal's people:** accounts
    holding a role there. Another journal's users are 404.
  - **Shared accounts are protected.** Actions that change the account
    itself (suspend, reactivate, force reset, end sessions, merge, edit
    the profile) are refused with 409 `shared_account` when another
    journal also uses the account. Roles on the journal stay the admin's
    to change.
  - **Existing accounts can be added.** "Create user" with an email and
    ORCID that already belong to an account adds that account's roles,
    instead of refusing it.
  - **Lookups stay inside the journal.** Reviewer search, people search,
    review load, co-authorship conflicts and in-house checks count this
    journal's records only. A "willing to review" account appears to a
    journal's editors only once it holds a role there.
- **D-324 What else became per journal.**
  - **Settings:** every `SettingsService` read takes the journal. Two new
    settings: `doi_prefix` (blank falls back to `DOI_PREFIX`) and
    `mail_from`, which must be at one of the journal's domains or the
    platform's, so a journal cannot send as someone else.
  - **Crossref:** one platform account deposits for every journal's
    prefix, as a sponsoring member does. Credentials stay in the
    environment; the title, ISSNs and registrant come from the journal.
  - **DOIs and references:** DOIs follow
    `10.PREFIX/{slug}.v{V}i{I}.{n}`, so JBI's are unchanged. References
    use the journal's short code (`JPP-2026-0001`).
  - **Mail:** each message goes under the journal's name, with its
    templates and its links. Templates use `{{journal}}`,
    `{{journal_short}}` and `{{site}}` instead of naming JBI; a journal's
    overrides are its own, with the platform defaults behind them.
  - **OAI-PMH:** one repository per journal, at its domain's `/oai`,
    identifiers `oai:<primary domain>:<slug>` (JBI's unchanged), sets
    from its own sections.
  - **Compliance:** the self-audit page asserts the journal's own site
    URL, settings, pages, board, issues and articles.
  - **Storage:** new objects go under `journals/<journal_id>/…`. Objects
    stored before Phase 9 keep their keys, which the rows record.
  - **Jobs:** reminders, countdown, deposits and the nightly re-check run
    for each journal in trial or active. A suspended journal's work pauses.
- **D-325 A new journal starts closed and blank.**
  - **Settings:** placeholder ISSNs, publisher and address (CLAUDE.md:
    never invented). Submissions are closed, and review is
    double-anonymous until the journal chooses.
  - **Copied from JBI:** the ten article types and the review form
    wording, both generic.
  - **Pages:** every public page JBI has, under the same addresses, as a
    `[DRAFT — needs EiC approval]` placeholder. JBI's own text names JBI
    and is not copied. The self-audit stays red until each page is written.
  - **Sections:** none; the owner creates them.
  - **The setup checklist** on the journal's `/admin` shows ISSN,
    sections, board, policies and domain until each is done.
- **D-326 Suspension.** A suspended or cancelled journal answers 403
  `journal_suspended` on every journal route, public and workflow alike.
  - **Still answering:** routes marked `@AllowSuspended`: sign-in and
    account routes, the journal's identity (`/public/journal`), and the
    owner's billing and domain pages, so a suspended journal can still pay.
  - **What readers see:** the web app shows a suspended page instead of
    the journal.
  - **Data:** kept.
- **D-327 Billing.**
  - **No Stripe SDK:** four REST calls (Checkout session, subscription
    read and update) and a hand-written webhook signature check
    (HMAC-SHA256 over `t.payload`, 5-minute tolerance). This keeps the
    dependency count down and the 14-day rule out of the way. Both are
    unit-tested.
  - **Manual mode:** with no `STRIPE_SECRET_KEY` the webhook is 404 and
    checkout 409. The platform admin sets any status by hand, and an
    owner's plan change applies at once. Stripe mode refuses the manual
    override: status follows the subscription.
  - **The webhook** is idempotent (`billing_events`, keyed by Stripe's
    event id) and audited.
    - `checkout.session.completed`: subscribed, active.
    - `invoice.paid`: invoice recorded; a trial, or a suspension for
      non-payment, becomes active. A suspension made by hand is never
      lifted by a payment.
    - `invoice.payment_failed`: a 7-day grace period starts and the owner
      is emailed.
    - `customer.subscription.deleted`: cancelled, data kept.
    - An event for no journal of ours: acknowledged, ignored.
  - **The sweep:** an hourly job (Stripe mode only) suspends a journal
    whose grace has run out (`non_payment`), or whose trial ended with no
    subscription (`trial_expired`).
  - **MRR:** active journals' monthly prices, yearly at a twelfth. In
    Stripe mode, subscribed journals only.
  - **Locking:** the journal row is locked `FOR NO KEY UPDATE`, never
    `FOR UPDATE`. Rows that reference the journal (mail log, audit) take a
    key-share lock, and `FOR UPDATE` made the webhook wait on its own
    notification mail (found by the billing test). Owner mail goes after
    commit.
- **D-328 Plan limits.** `max_users`: anyone holding a role on the journal.
  Adding one more (registration, admin create or grant, reviewer
  invitation) is refused with 409 `plan_limit`. `max_articles_per_year`:
  checked when an article is first published. Notices and back-content
  entered by hand do not count.
- **D-329 Domains and certificates.**
  - **Adding domains:** the platform admin, and the journal's own admins,
    add domains (at most ten extra). Addresses under the platform's domain
    are refused.
  - **Verifying:** a domain is verified when its A record resolves only to
    `SERVER_IPS`. Only a verified domain can become primary; the old
    primary stays as an extra domain.
  - **Certificates:** Caddy's `on_demand_tls` asks
    `/platform/tls/ask?domain=`, which answers 200 for a journal's domain
    (not cancelled) or the platform's, and 404 otherwise. So the server
    cannot be made to request certificates for arbitrary names. The
    `https://` catch-all serves every such domain with the same routes as
    JBI's.
- **D-330 /start.**
  - **What it does:** creates the journal in a 30-day trial and the owner's
    account, and emails a set-password link that ends in `/admin`
    (`next=`). The short code is suggested from the name.
  - **Existing accounts:** an email that already has an account is refused
    (409 `account_exists`) unless that person is signed in, who then owns
    the journal. So nobody can be made the owner of a journal they did not
    ask for.
  - **Rate limit:** 5 sign-ups an hour per address.
- **D-331 What a platform admin's portal shows.**
  - **Pages:** journals (list by status, create, edit, suspend, reactivate,
    cancel, manual status), domains with their DNS record and verification,
    invoices, and the platform audit (every `platform.*` event with its
    journal).
  - **The dashboard:** journals by status, MRR, trials ending this week,
    and journals suspended for non-payment.
  - **Bootstrapping:** the first platform admin is made with
    `user:create --role platform_admin`.

## Deployment: web app on Vercel, the rest on one VPS

- **D-340 The browser talks only to the journal's own domain.**
  - **Decision:** the web app's middleware proxies `/api/*` and `/oai` to
    `API_URL` (`api.<platform domain>` on the VPS). There is no
    `NEXT_PUBLIC_API_URL`.
  - **Why:** the session cookie stays first-party on each journal's
    domain, where server-side rendering on Vercel reads it. A cookie set on
    the api's host would be invisible to SSR, would be shared by every
    journal, and is blocked or partitioned as third-party by Safari and
    Firefox on journals' own domains.
- **D-341 The journal's host and the visitor's address cross two proxies.**
  - **Mechanism:** Vercel → Caddy → api. Caddy replaces `X-Forwarded-*`
    with its own view. The web app sends the journal's host and the
    visitor's address as `X-JBI-Host` and `X-JBI-Client-IP` with
    `WEB_PROXY_SECRET`. The api trusts them only when the secret matches
    (constant-time; several accepted while rotating). Otherwise the
    request is what Caddy says it is.
  - **Production:** the api refuses to start without the secret.
- **D-342 Journals' own domains go through Vercel's API**
  (`DOMAIN_PROVIDER=vercel`, the default).
  - **Adding:** adding a domain adds it to the Vercel project. A refusal
    (another project holds it) removes it from the journal again.
  - **Showing:** Vercel's TXT challenge and A/CNAME record are stored in
    `domain_checks` (migration 019) and shown to the journal's admin.
  - **Checking:** the worker re-checks unverified domains every 10 minutes.
  - **Removing:** removing a domain detaches it.
  - **Not added:** `<slug>.<platform domain>` addresses are the
    wildcard's and are never added one by one.
  - **Caddy:** Caddy's on-demand TLS remains behind `DOMAIN_PROVIDER=caddy`
    (`deploy/self-hosted/`).
- **D-343 Cookies and CORS stay ready for direct calls.**
  - **Cookie:** `COOKIE_SAMESITE` (default `lax`; `none` forces `Secure`)
    and `COOKIE_DOMAIN` (applied only to hosts under it).
  - **CORS:** credentials, for the web origins, `*.<platform domain>` and
    journals' own domains.
  - **Direct calls:** a direct cross-origin call to the api's host is for
    the journal its `Origin` names.
  - **Not the production path.** The cross-origin tests keep it working.
- **D-344 Releases.**
  - **Image:** one image per commit (`jbi:<sha>`) runs the api (jobs off),
    the worker (jobs on) and the migrations.
  - **Releasing:** `deploy/deploy.sh` migrates, starts the new release,
    and waits for `/health/ready` inside the container and through Caddy.
  - **Rolling back:** on failure it starts the previous image without its
    migrate step. Migrations are additive and are never rolled back.
  - **CI:** CI runs it over SSH after every check passes on `main`.

## Deployment on free tiers (Render, Supabase, Upstash, Brevo)

- **D-350 One process may run the jobs.** `RUN_WORKER_IN_PROCESS`
  (default false) starts the BullMQ workers in that process.
  - **Self-hosted:** compose sets it per service: api false, worker true.
  - **Render's free tier:** it allows one service, so the api sets it true.
  - **Master switch:** `JOBS_ENABLED` stays (off in tests).
- **D-351 Any S3-compatible store.** The S3 client works with Supabase
  Storage's S3 endpoint (path prefix, region, path-style) as well as MinIO.
  - **Checksums:** sent only when an operation requires one. The SDK's
    default CRC32 headers break non-AWS stores.
  - **Public URLs:** built by `publicFileUrl` from any `PUBLIC_FILES_URL`
    base.
  - **Names:** the providers' own variable names are accepted as aliases
    (`S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PRIVATE_BUCKET`,
    `S3_PUBLIC_BUCKET`, `SMTP_PASS`, `PORT`).
- **D-352 Hosted Redis.** `rediss://` connects with TLS, verified against
  the host name.
  - **Polling:** workers wait 60 s between empty polls and check for
    stalled jobs every 5 minutes. That is about 300K commands a month idle,
    inside Upstash's free 500K.
- **D-353 Mail through Brevo on port 2525.** Render's free tier blocks
  outbound SMTP on 25, 465 and 587. In production a non-TLS connection
  must upgrade with STARTTLS before logging in.
- **D-354 Health checks answer on any host.** Render asks them on the
  service's own name; every other route still needs a known host.
- **D-355 Cross-site from a listed Origin is allowed.** `*.vercel.app` and
  `*.onrender.com` are different sites, so a browser marks even the web
  app's calls cross-site.
  - **Refused:** cross-site is refused only without an Origin. An Origin
    must still be listed, or be a journal's own domain.
  - **Unchanged:** signed-in writes still need the CSRF header.
- **D-356 Vercel domain credentials are optional.** Without them,
  journals' own domains are recorded but not attached, and the api warns
  at start.
- **D-357 Opt-in VPS deploys.** The CI VPS deploy runs only with the
  repository variable `DEPLOY_TO_VPS=true`.

## The api as Vercel serverless functions (no card-free container host)

- **D-360 One function, one Nest application per instance.**
  - **Entry:** `apps/api/api/index.ts` hands requests to `dist/serverless.js`,
    built by `nest build`. Vercel's own compile of the entry would not emit
    decorator metadata.
  - **Boot:** the application boots on the first request and is reused by
    that instance. A failed boot is retried on the next request.
  - **Routing:** `apps/api/vercel.json` rewrites every path to the function.
- **D-361 `QUEUE_DRIVER=none`.** No Redis. `GET /internal/cron`, with
  `Authorization: Bearer <CRON_SECRET>`, runs each scheduled job once, in
  turn; a failing job does not stop the others.
  - **Without a secret:** the endpoint answers 404.
  - **Host:** it answers on any host, like `/health`.
  - **Schedule:** Vercel Cron calls it daily.
  - **Redis:** `REDIS_URL` is required only for `bullmq`.
- **D-362 Transaction pooler.** `DATABASE_POOL_MAX` (1 on functions),
  through Supabase's transaction pooler. This is safe because no query uses
  a named prepared statement or session state outside a transaction.
  Migrations need a session, so they run in the build through
  `MIGRATION_DATABASE_URL` (the session pooler).
- **D-363 Direct uploads.** `UPLOADS_DIRECT` exists because Vercel limits
  request bodies to 4.5 MB.
  - **Grant:** `POST /uploads` grants a presigned PUT under
    `journals/<journal>/uploads/<user>/<uuid>`.
  - **Taking the file:** every upload endpoint takes multipart, or JSON
    naming a staged object. The object must be the caller's, is read once,
    size-checked, then deleted. Checks, `.docx` scrubbing and storage are
    unchanged.
  - **Web app:** it uploads direct when offered (CSP `connect-src`
    `DIRECT_UPLOAD_ORIGIN`), and posts multipart otherwise.
  - **Checked:** Supabase's S3 endpoint answers the browser's CORS
    preflight.
- **D-364 Supabase S3 session-token sign-in** (`S3_SESSION_TOKEN`). Access
  keys cannot be made through the Management API.
