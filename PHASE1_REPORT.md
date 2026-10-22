# Phase 1 report — Core workflow

Date: 2026-10-22 · Prepared for: Uzair · Branch: `main`

## Status

Every checklist item in 1a, 1b, 1c and 1d is built, tested and ticked in
`DELIVERY_PLAN.md`; tracking rows 1.1–1.4 are **Done**. Row 1.5, the exit gate
(a demonstration to Dr Chachar **on staging**), is not started. Staging does
not exist yet (Phase 0 item "Staging VPS provisioned" is still open), and the
local Docker stack has never run on the build machine. The gate is yours to
sign, and two things have to happen first: see "Before the exit gate" below.

| Commit | Sub-stage |
| --- | --- |
| `e8ca030` | phase-1a: auth, sessions, MFA, roles and auth audit trail |
| `5013a84` | phase-1b: submission wizard, scrubbed uploads, references, in-house flag |
| `df111e5` | phase-1c: screening, similarity gate, desk reject, reviewer search, COI, invitations, reminders |
| `ecb0f70` | phase-1d: review form, isolation serializers, decisions, revision rounds, audit export |

## What was built

### 1a — Identity and access

- Email + password accounts (Argon2id), email verification, password reset,
  and server-side sessions in an httpOnly cookie with a 30-day sliding expiry.
  Users can list and revoke their sessions.
- TOTP MFA (QR enrolment, AES-GCM-encrypted secrets), enforced for **every staff
  role** before any route except sign-out and the MFA routes themselves.
- Role model from the schema, with section-scoped section editors. Self-registration
  covers author and reader only; other roles are refused with 403. Role
  administration is an api plus one Journal Manager page, and a CLI creates
  the first Journal Manager.
- ORCID validated on every account (format plus check digit).
- An audit event for every auth action, failures included.
- The three resource guards (section, author, reviewer) were finished in
  1b–1d, once the resources existed, each with 403 tests.

### 1b — Submission

- Five-step wizard (api and web): section + type → metadata + authors → files
  → declarations → checklist + confirm. Drafts freeze on submission;
  incomplete submissions get a 422 listing what is missing.
- ORCID is mandatory for every contributor. Contributors are linked to existing
  accounts so the COI check and the in-house flag can see them. Abstract word
  limits per article type are enforced.
- Uploads go to the private bucket with type and magic-byte checks, a SHA-256
  of the stored bytes, and 15-minute signed download URLs only.
- **Metadata scrubber.** Removes core, app and custom document properties
  and their package entries from every .docx on ingest, and writes a scrub
  report. Comments and tracked changes, which carry names, are detected and
  block release until an editor clears the file.
- AGR-YYYY-NNNN references from a locked per-year counter, assigned at
  submission. UUIDs are the only ids in URLs.
- `is_in_house` is set if the submitter or any listed author holds an
  editorial role.
- Confirmation to the submitter, a notice to every co-author, and a notice to
  the section's editors.

### 1c — Screening and reviewer management

- Editorial queue (screening / under review / awaiting revision / closed),
  scoped by section, never showing an editor their own paper.
- Manual similarity entry. A **send-to-review gate** blocks at total ≥ 19% or
  single source > 5%, and also when no reviewer-releasable manuscript exists.
- Desk reject with a pre-filled letter.
- Reviewer search by interests or name, affiliation and country, showing open
  load, reviews completed and invitations declined in the last 12 months.
- **COI check** on assignment: the reviewer is an author, shares an
  institution with any author, or co-authored with one on an Agriome
  submission in the last three years. A conflict blocks the assignment with 422.
- Invitation emails with a link to the review page (sign-in required); 7 days
  to respond, 21 days to review after acceptance; accept or decline (decline
  needs a reason).
- Replacement: mark unresponsive or cancel, then invite another. History is kept.
- Reminder scheduler: one idempotent sweep run hourly by BullMQ. It sends
  reminders before and after each due date and escalates to the editors.

### 1d — Review and decision

- Review form with exactly the approved fields: five 1–5 scores,
  author-visible and editor-only comments in separate columns, a
  recommendation, and a COI declaration.
- **Reviewer view** and **author view** are allowlist serializers. JSON-walk
  tests assert that no identifying key or value from the other side appears
  anywhere in the payloads, the downloaded file or the emails.
- All mail is from `noreply@agriome.org` with no Reply-To, Sender or copies,
  tested on the raw message headers.
- Decision screen: the round's reports side by side, a recommendation tally,
  and a decision with an editable letter that includes the reviewers' comments
  as "Reviewer 1/2". A **decision gate** requires two reports in the round;
  accepting also requires a similarity check made in the current round.
- Revision rounds: the author uploads a revision and a response, then
  resubmits; round n+1 opens and the previous round's reviewers are re-invited
  automatically.
- A complete per-submission audit trail on the editor page, and an **HEC
  audit export**: one PDF with every round's reviewers, full reports, decisions
  and the audit trail (EiC and Journal Manager only).

Schema additions are migrations 002–005, all additive.

## Decisions

Full reasoning for each is in [`DECISIONS.md`](DECISIONS.md). Every decision,
in one line each:

**Process**
- D-001 Tracking row 0.1 set to Done on your instruction; no sign-off document is in the repo.
- D-002 Docker is unavailable on the build machine. Everything ran against a local PostgreSQL 15.18; Redis, MinIO and Mailpit were covered by test doubles.

**Stack**
- D-010 `pg` with hand-written SQL, no ORM; audit events are written in the same transaction as the change.
- D-011 Libraries added: cookie-parser, qrcode, pdfkit, jszip, bullmq (+ ioredis), server-only, Tailwind 4, tsx.
- D-012 otplib pinned to v12.
- D-013 One root `.env`; new variables `WEB_URL`, `MFA_ENCRYPTION_KEY`, `JOBS_ENABLED`, `TEST_DATABASE_URL`.
- D-014 The browser reaches the api through a Next.js `/api` rewrite, so the session cookie is first-party.

**1a**
- D-020 Argon2id at OWASP minimum parameters; constant-time handling of unknown emails.
- D-021 Hashed session tokens, 30-day sliding expiry, revocable; a password reset revokes every session.
- D-022 CSRF: SameSite=Lax plus an Origin check on state-changing requests.
- D-023 MFA is required for every staff role, not only editors, and is enforced on every route.
- D-024 TOTP secrets are encrypted at rest; ±30 s window; replay blocking deferred to Phase 5.
- D-025 Verification links last 24 h, reset links 1 h; a verified email is needed to submit; reset requests don't reveal whether an account exists.
- D-026 Passwords are 12–256 characters with no composition rules; rate limiting is deferred to Phase 5.
- D-027 ORCID is required on every account and its check digit verified; it is not checked against the ORCID registry.
- D-028 Self-registration accepts author and reader only; anything else gets 403 and is audited.
- D-029 Role admin api and page; only a site admin can grant site admin; CLI bootstrap; a partial unique index stops duplicate journal-wide grants.
- D-030 Seven sections seeded by migration; their slugs and abbreviations were made up and need approval.

**1b**
- D-031 References are assigned at submission (Asia/Karachi calendar year) from a locked counter; drafts have none.
- D-032 Files get public UUIDs; serial ids are never accepted in a path.
- D-033 Five api steps; drafts freeze on submission; incomplete submissions get a 422 with the missing items.
- D-034 Contributors are replaced wholesale and linked to accounts by email or ORCID; exactly one corresponding author.
- D-035 Abstract word limits are enforced; manuscript body word limits are not.
- D-036 All seven declarations are mandatory ("Not applicable" allowed).
- D-037 Checklist wording was drafted from §4/§5.7 and needs Dr Chachar's approval; the confirmed checklist is stored.
- D-038 50 MB limit, per-kind file types with a magic-byte check; the stored-bytes hash is recorded and the unscrubbed original is never kept.
- D-039 Scrubber per the default, plus custom.xml and `_rels` cleanup; comments and tracked changes are flagged, not rewritten.
- D-040 15-minute signed URLs with an attachment filename; MinIO is covered by an in-memory double plus an offline presigner test.
- D-041 In-house if the submitter or any listed author holds journal_manager, editor_in_chief or section_editor.
- D-042 Notifications on submission go to the submitter, co-authors and section editors; mail failures are logged and never fail the action.

**1c**
- D-043 The queue is scoped by section and never shows editors their own paper or drafts.
- D-044 Thresholds follow §5.7 wording: total < 19 and single source ≤ 5 pass. The 001 comment says "< 5.00" for single source; the requirements text won.
- D-045 The send-to-review gate also requires a reviewer-releasable manuscript.
- D-046 Editors can clear an unscrubbable file with a note; the title page can never be cleared.
- D-047 Desk reject only from submitted or screening, with a pre-filled letter.
- D-048 Reviewer search by interest or name, affiliation and country, with load and decline history; conflicted reviewers are listed last.
- D-049 COI on assignment blocks: reviewer is an author, same normalised institution, or Agriome co-authorship within 3 years. External bibliographies are not checked.
- D-050 Invitations need sign-in rather than a token in the link; 7 days to respond, 21 days to review.
- D-051 Replacement uses unresponsive or cancel with a reason; rows are never deleted.
- D-052 Reminder schedule (invitation −2 d, overdue, escalate +3 d; review −3 d, overdue, escalate +7 d); BullMQ wiring not run against Redis.
- D-053 Reviewers receive neutral filenames, never the originals.

**1d**
- D-060 The review form has exactly the approved fields plus the recommendation and COI columns 001 already requires (§2.2 does not contain the form; the list comes from the Phase 0 sign-off).
- D-061 The reviewer view is an allowlist; it excludes the reference, the cover letter, all declarations and original filenames.
- D-062 The author view is an allowlist; reviewer comments appear only after a decision, numbered per round.
- D-063 JSON-walk isolation tests cover payloads, downloaded files and emails.
- D-064 All mail is from noreply@agriome.org with no Reply-To, Sender, Cc or Bcc, tested on raw headers.
- D-065 Every post-review decision, reject included, needs two reports; accept also needs a similarity check in the current round. Deciding closes the round and withdraws open invitations.
- D-066 Resubmission opens round n+1 and goes straight back to review; previous reporters are re-invited as a system action, and conflicted ones are skipped.
- D-067 Every state change is audited in-transaction under `subject_type = 'submission'`; the append-only trigger is tested.
- D-068 The audit export is an uncompressed PDF, restricted to the EiC and Journal Manager; the export itself is audited.

## Tests and coverage

All green on the build machine. CI has never run: the repo has no remote.

| Package | Tests | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: | ---: |
| `apps/api` | 140 | 93.4% | 84.5% | 95.9% | 96.4% |
| `packages/shared` | 25 | 98.4% | 71.4% | 88.9% | 98.4% |
| `packages/db` | 17 | 63.2% | 47.1% | 75.0% | 63.5% |
| `apps/web` | 2 | 90.0%¹ | 50.0%¹ | 100%¹ | 100%¹ |
| **Total** | **184** | | | | |

¹ Of the files the web tests import. The web pages themselves have **no
automated tests**; Playwright end-to-end is Phase 5. They were checked by
typecheck, lint, a production build and a runtime smoke test (home, login,
register, signed-in account page, and registration through the proxy).

`packages/db` coverage counts unit tests only. The runner's database paths run
for real in the api test setup and in the CI migration job.

The api's 140 tests by file:

| File | Tests | Covers |
| --- | ---: | --- |
| `test/auth.spec.ts` | 34 | registration, verification, login/logout, sessions, reset, MFA guard, roles, CSRF, sections |
| `test/submission.spec.ts` | 27 | wizard, contributors, uploads, scrubbing, signed URLs, references, in-house flag, **author guard (403)** |
| `test/editorial.spec.ts` | 27 | queue, **section guard (403)**, similarity gate, clearance, desk reject, search, COI, invitations, **reviewer guard (403)**, replacement, reminders |
| `test/lifecycle.spec.ts` | 16 | review form, decision gate, revision round, audit export, append-only trigger, **end-to-end lifecycle** |
| `test/isolation.spec.ts` | 9 | **JSON-walk** of reviewer and author payloads, downloaded file, emails, mail headers |
| `src/workflow/gates.spec.ts` | 17 | every gate function throws (send to review, desk reject, invite, COI, decide) |
| `src/submissions/scrubber.spec.ts` | 6 | scrubber |
| `src/config.spec.ts`, `src/health/…` | 4 | env validation, health |

Lowest-covered api files: `storage.service.ts` 56% (the S3 put/get
methods, never called without MinIO), `jobs.module.ts` 56% (the BullMQ
wiring, off in tests), `mail.module.ts` 0% (the SMTP transport factory,
replaced in tests).

## Left unticked, and why

- **Phase 1 checklist: nothing.** All 30 items are ticked.
- **Tracking 1.5, the exit gate:** needs a demo on staging, which doesn't exist.
- **Phase 0 "Staging VPS provisioned":** still open from Phase 0, outside this
  run's scope. It blocks the exit gate.

### Built but not verified on real infrastructure

These are ticked because the code is complete and tested against doubles, but
none has run against the real service:

1. **The Docker Compose stack** has never started on this machine (Docker
   Desktop's WSL engine is broken). The MinIO images are a third-party rebuild
   (`pgsty/*`) because MinIO stopped publishing official ones.
2. **S3/MinIO:** uploads and downloads ran against an in-memory store. The
   signed URL format was tested offline, but a real PUT and GET has never run.
3. **Mailpit/SMTP:** messages were rendered and captured in-process; none was
   delivered over SMTP. The smoke test confirmed a failed send is logged and
   doesn't break the request.
4. **Redis/BullMQ:** the reminder sweep is tested directly; the hourly job
   scheduler has never run.
5. **CI:** the workflow (now with a Postgres service for the integration tests)
   has never run, because there is no remote.

### Known gaps (not in the Phase 1 checklist)

- Reviewers' `reviewing_interests` can only be set from the CLI. There is no
  profile page yet; Phase 2's admin portal is the natural place.
- Authors cannot withdraw a submission, and co-authors with accounts cannot
  view it; only the submitter can.
- Email templates are hard-coded (editable templates are in the Phase 2 admin
  portal).
- Auth rate limiting and TOTP replay protection are listed in the Phase 5
  hardening pass.
- The COI check sees only Agriome's own records and exact institution names.
- These drafted texts need Dr Chachar's approval: the section abbreviations
  (D-030), the submission checklist wording (D-037), and the letter and email
  templates.

## Before the exit gate

1. **Fix Docker Desktop** on the build machine (`wsl --update`, then reset
   Docker Desktop, or reinstall it). Then run `docker compose up -d`,
   `pnpm db:migrate`, `pnpm test`, and walk the demo below once locally. That
   is the first real run of MinIO, Mailpit and Redis.
2. **Push to a remote** so CI runs, and **provision staging** (Phase 0 item).
3. Demo on staging to Dr Chachar.

## Demo: register → submit → screen → two reviewers → both review → decide → revise → accept

Written for a local stack. On staging, replace `localhost` URLs and use the
staging mail catcher or inbox. Every address below is fake and is caught by
Mailpit; open **http://localhost:8025** whenever a step says "email".

### 0. Start

```sh
cp .env.example .env
pnpm install
docker compose up -d
pnpm db:migrate
pnpm dev                    # web http://localhost:3000, api http://localhost:4000
```

### 1. Create the journal staff and two reviewers

The ORCID iDs below are valid test values.

```sh
pnpm --filter @agriome/api user:create --email eic@demo.example --password 'demo passphrase one' \
  --given Demo --family Editor-in-Chief --orcid 0000-0002-1234-560X --affiliation 'Agriome' \
  --role editor_in_chief --role journal_manager

pnpm --filter @agriome/api user:create --email se@demo.example --password 'demo passphrase two' \
  --given Demo --family Section-Editor --orcid 0000-0002-1234-5618 --affiliation 'Agriome' \
  --role section_editor --section crop-genetics-genomics

pnpm --filter @agriome/api user:create --email reviewer1@demo.example --password 'demo passphrase three' \
  --given First --family Reviewer --orcid 0000-0002-1234-5626 --affiliation 'Rothamsted Research' \
  --country GB --role reviewer --interests 'wheat genetics,drought'

pnpm --filter @agriome/api user:create --email reviewer2@demo.example --password 'demo passphrase four' \
  --given Second --family Reviewer --orcid 0000-0002-1234-5634 --affiliation 'CIMMYT' \
  --country MX --role reviewer --interests 'wheat genetics,GWAS'
```

### 2. Register as an author

1. Open http://localhost:3000/register. Fill in the form: email
   `author@demo.example`, a 12+ character password, affiliation
   `University of Agriculture, Faisalabad`, country `PK`, ORCID
   `0000-0001-5109-3700`.
2. Email: open "Confirm your email address" and click the link.

### 3. Submit

1. Go to http://localhost:3000/submit. Step 1: section **Crop genetics and
   genomics**, type **Research article**.
2. Step 2: title, an abstract under 250 words, three keywords. The author
   appears as Author 1 — fill in the fields and mark them corresponding. Add a
   co-author with any valid ORCID (e.g. `0000-0002-1825-0097`).
3. Step 3: upload any .docx as **Anonymised manuscript** (Word's own document
   properties are enough to show the scrubber: the row shows "properties
   removed"), and any .docx or .pdf as **Title page**.
4. Step 4: fill in every declaration ("Not applicable" where so).
5. Step 5: tick every checklist item and press **Submit manuscript**. Note the
   reference (AGR-2026-0001 on a fresh database).
6. Email: the author has a confirmation, the co-author a "you are listed as an
   author" notice, and the section editor a "New submission received" notice.

### 4. Screen (section editor)

1. Sign out. Sign in as `se@demo.example`. You are sent to **/mfa**: press
   **Set up an authenticator app** and scan the QR, or run
   `pnpm --filter @agriome/api totp --email se@demo.example` and enter the
   code it prints.
2. Go to **Editorial**, then open the submission.
3. Under **Screening**: record similarity **25 / 3** and press **Send to
   review**. It is refused (over threshold). Record **8 / 2** and press **Send
   to review** again; the stage becomes *Under review*.

### 5. Assign two reviewers

1. Under **Reviewers → Find a reviewer**, search `wheat`. Both demo reviewers
   appear with their load.
2. Press **Invite** for each. Email: each reviewer has an invitation that
   shows title and abstract only, with a link to `/reviews/<uuid>`.
3. (Optional, to see the COI block) If in step 3 you gave the co-author the
   affiliation `Rothamsted Research`, First Reviewer is listed last, flagged
   "Conflict: same institution as …", and cannot be invited.

### 6. Both review

For each reviewer:

1. Sign in, open **My reviews**, then the manuscript. Press **Accept**.
2. Download the manuscript. It arrives as `manuscript-round-1.docx`; its
   File → Info shows no author. The title page is not listed.
3. Complete the report (five scores, recommendation **Minor revision**,
   comments for the author, confidential comments for the editor) and submit.
4. Email: the section editor receives "Review report submitted".

### 7. Decide (section editor)

1. Open the submission. **Reports and decision** shows both reports side by
   side and the recommendation tally.
2. Choose **Minor revision**. The letter is pre-filled with the reviewers'
   comments as "Reviewer 1/2", without names. Press **Record decision and send
   letter**.
3. Email: the author receives "Decision on AGR-…".

### 8. Revise (author)

1. Sign in as the author and open **My submissions**, then the paper. The
   decision letter and both reviewers' comments for the author are visible.
   Their confidential comments and names are not.
2. Under **Revision requested**, upload a .docx as **Revised manuscript** and
   one as **Response to reviewers**, then press **Resubmit revision**.
3. Email: both reviewers receive a new invitation (round 2), sent
   automatically.

### 9. Second round and acceptance

1. Each reviewer accepts round 2. The files now include
   `revision-round-2.docx` and `response-to-reviewers-round-2.docx`. Each
   submits a report recommending **Accept**.
2. As the section editor, choose **Accept** and record it. It is refused:
   the similarity check must be re-run on this round. Record similarity again
   (e.g. **7 / 2**), then **Accept**.
3. The author's page shows **Accepted**.

### 10. The record

1. On the editor page, **Audit log** lists every step in order: who, in which
   role, and when.
2. Sign in as `eic@demo.example` (MFA as in step 4), open the submission, and
   use **Download reports and decisions as PDF (HEC export)**. One PDF holds
   both rounds' reviewers, full reports, decisions and the audit trail.
3. As the section editor, the same link answers 403: the export is for the
   EiC and Journal Manager only.

The same flow runs as an automated test:
`test/lifecycle.spec.ts › end-to-end lifecycle`.
