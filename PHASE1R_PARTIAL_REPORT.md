# Phase 1R partial report: reconciliation with the JBI prototype

Date: 2026-10-31 · Prepared for: Uzair · Branch: `main`

## Status

Everything in Phase 1R that does not depend on R1–R9 is built, tested and
committed, on your instruction of 2026-10-30. Nothing that waits on R1–R9 was
started. Nothing was renamed, and no policy page text was touched.

**Phase 1R is not complete.** Its entry gate (R1–R9 answered in writing) is
not met, and the rename (1R.1), the sections and article types, the policy
text and the REQUIREMENTS.md update all wait on those answers. The exit gate
is yours to sign once they are done.

| Commit | |
| --- | --- |
| `b54c0f7` | phase-1r.2: schema additions (migration 012) |
| `d7acaac` | phase-1r.3: workflow additions |
| `9c66659` | phase-1r.5: admin additions |
| `c932d0f` | phase-1r.4: public site features |

Decisions are D-240 to D-276 in `DECISIONS.md`. Ticks and the tracking table
are updated in `DELIVERY_PLAN.md`.

## Three things to look at first

1. **The publish gate changed for articles entered by hand (D-266).** A
   manually entered article (back-content, an editorial) has no reviews in
   this system, so it could never pass the `reports` and `accept_decision`
   checks. For those articles only, both checks are replaced by
   `manual_entry_record`: a peer-review note the admin must write (where and
   how it was reviewed and who holds the reports, or that it was not
   reviewed). Every other check still applies. "Every article passes the
   publish gate" still holds; "the gate means two reviews in this system" no
   longer does. If you would rather manual entries never publish, or need a
   second person to sign the note, it is a small change.
2. **Single-anonymised review and CLAUDE.md rule 3 (D-263).** The plan says
   single-anonymised "skips the scrubber gate". The code that releases files
   to reviewers is unchanged: a file still needs `metadata_scrubbed_at`.
   Under `single_anonymised`, an author's file is released when it is
   uploaded — the field is set even if comments or tracked changes remain —
   and its scrub report records `released_under: single_anonymised`.
   Document properties are still stripped, and the title page and cover
   letter are never released. The default is double-blind until R3 is
   answered.
3. **Two Phase 1–4 tests were edited** (both still pass):
   - `apps/api/test/submission.spec.ts`, "requires every checklist item":
     it unticked `line_numbers`, which is no longer a checklist item. It now
     unticks `scope`. The assertion (400) is unchanged (D-253).
   - `apps/web/test/public-pages.test.tsx`, the board page: the page now
     reads `/public/board-members`. The test gained a fixture for it with the
     same two people. Its four assertions are unchanged (D-270).

## What was built

### 1R.2 — Schema (migration 012)

All the additions in the plan, except the two that wait.

- **users:** `title`, `expertise`, `wants_review`, `wants_alerts`.
- **sections:** `subtopics` (empty until R2).
- **New `with_editor` stage.**
- **submissions:** `subtopic`, `withdrawn_at`, `withdrawal_reason`.
  `handling_editor_id`, `cover_letter` and `checklist` already existed.
- **File kinds:** five new ones.
- **Review attachments:** `review_assignments.attachment_file_id`.
- **New tables:** `submission_notes`, `board_members` (with `degrees` and
  `orcid` added for DOAJ and HEC; hidden by default for §11 consent),
  `announcements`, `contact_messages`.
- **articles:** `suspended_at`, `entered_manually`, `peer_review_note`.
- **Site settings** in the existing `journal_settings`, not a second table
  (D-244). `review_model` defaults to `double_blind`; publishing model and
  frequency are placeholders.

### 1R.3 — Workflow

- **Registration and profile:** title, expertise, "willing to review" and
  alerts. Willingness puts someone in reviewer search but grants nothing; an
  editor's invitation grants the reviewer role (D-251).
- **Submission:**
  - a sub-topic, required only when the section lists any (none do until R2);
  - an optional cover letter file;
  - the prototype's nine checklist items, plus four anonymisation items under
    double-blind (D-252, D-253).
- **Author withdrawal** until a final decision. After one, the gate throws
  (422) (D-254).
- **Handling editor** as an explicit step, moving the manuscript to
  `with_editor`. Sending to review makes the sender the handling editor if
  none was named (D-255).
- **People search** across reviewers, editors and willing reviewers, with
  open review load (D-256).
- **Invite a reviewer by email:** it uses an existing account, or creates one
  with the reviewer role only and a set-password link. The conflict-of-
  interest check runs first (D-257).
- **Editors' notes:** in the editors' history and the HEC export, never in an
  author or reviewer payload (D-258).
- **Desk reject** was already its own decision kind (D-047). It now also
  works from `with_editor` (D-259).
- **One review attachment:** scrubbed, removable until the report is in. It
  reaches the author only when an editor forwards it, once it is cleared and
  the round is decided, under a neutral name (D-260).
- **Revisions** as clean + tracked + response. The Phase 1 `revision` kind
  still counts as the clean manuscript (D-261).
- **Author timeline:** from an allowlist of audit actions, without actor or
  payload (D-262).
- **`review_model`:** both models built (D-263).

### 1R.5 — Admin

- **Site settings panel:** the site switches first; every change audited
  with before and after (D-264).
- **Board management:** add, edit, show, hide, photo, reorder, remove.
  Showing someone needs a confirmation that consent is on file (D-265).
- **Announcements** CRUD and the **contact inbox** (D-269).
- **Manual article entry,** published through the gate as above. It counts
  against the in-house cap when an author is an editor or on the board
  (D-266).
- **Article suspension:** one name, "suspend". The article leaves the public
  site and OAI-PMH reports it deleted; an unpublished one is refused by the
  gate's publication block (D-267).
- **Reset link:** emailed, or shown on screen only where
  `SMTP_ENABLED=false`, which production refuses (D-268).

### 1R.4 — Public features

- **Board page** from `board_members`, grouped by role (D-270). The DOAJ
  board checkpoint now reads the same table.
- **Announcements page**, linked as "Updates" in the header (D-271).
- **Contact form:** stored, and emailed to the editorial address once it is
  a real one. It is rate-limited and has a honeypot (D-272).
- **"Cite this article":** APA, BibTeX and RIS (D-273).
- **Site notice bar** (D-274).
- **Fees page switch** (D-275).
- **Submissions-closed state,** in the api (403) and the pages (D-276).

## What waits on R1–R9

| Waits on | What |
| --- | --- |
| **R1** name | The whole of 1R.1, which covers: <ul><li>the rename;</li><li>the `AGR-` reference prefix and the DOI suffix pattern;</li><li>brand assets;</li><li>the journal title, also used in citations, Scholar tags and OAI-PMH;</li><li>email signatures.</li></ul> Also the prototype's policy and information text, which uses the new name. |
| **R2** scope | The nine subject areas replacing the seven sections, and their sub-topic lists. The column and the validation are ready; the data is not. Also the subject-areas section on aims and scope. |
| **R3** review model | Whether to switch `review_model` to `single_anonymised`, which is one admin setting. The reviewer page and the draft policies still say "double-anonymous". |
| **R4** access model | <ul><li>The policy text (open access, fees, copyright);</li><li>the `publishing_model` value;</li><li>the open-access page rewrite;</li><li>the DOAJ export flag, if R4 is subscription or hybrid.</li></ul> |
| **R5** licence | Nothing changed. `articles.licence` still defaults to CC BY 4.0, and the footer still says so. |
| **R6** fees | The fees page text. The switch to hide the page is built. |
| **R7** article types | Extending `article_type` to the ten types. Editorials are entered by hand under one of the existing five until then. |
| **R8** board mapping | Which role groups form the editorial board and which the advisory board. The page groups by role; the "boards separate" checkpoint stays manual. |
| **R9** review form | Nothing changed; our five scored fields are kept. |
| **R1–R9** | The REQUIREMENTS.md update (1R.6). |

Not started because they were not in the instruction: the indexing page
reading the ISSN from settings, and the 1R.4 item that depends on R4.

## Tests

| Package | Before | After |
| --- | ---: | ---: |
| `apps/api` | 328 passed, 5 opt-in skipped | **398 passed**, 5 opt-in skipped |
| `apps/web` | 47 | **64** |
| `packages/shared` | 36 | **43** |
| `packages/db` | 17 | **17** |

Typecheck and lint are clean. The full api suite was also run on the
`phase-1r.5` commit by itself; it passed.

New test files:

| File | Tests | What they cover |
| --- | ---: | --- |
| `apps/api/test/schema-1r.spec.ts` | 6 | migration 012: columns, enum order, safe defaults, constraints; sections and article types untouched |
| `apps/api/test/workflow-1r.spec.ts` | 31 | every 1R.3 route, its 403s and gates, both review models |
| `apps/api/test/admin-1r.spec.ts` | 19 | every 1R.5 action with its audit event and 403 |
| `apps/api/test/public-1r.spec.ts` | 9 | settings-driven site, board members, announcements, contact form |
| `packages/shared/src/citation.test.ts` | 7 | APA, BibTeX and RIS |
| `apps/web/test/*-1r-pages.test.tsx` | 17 | the new and changed pages render server-side |

The isolation suite gained two JSON-walk tests. They check that notes and
review attachments reach neither side, with the attachment carrying the
reviewer's name in its properties and filename. The gate unit tests gained
withdrawal, handling-editor and manual-entry cases.

**Environment.** Docker was not running, so the suites ran against a private
PostgreSQL 17 cluster in a scratch directory on port 55432. `.env` and the
Windows PostgreSQL service were not touched (D-240). CI uses PostgreSQL 15,
and this run did not use it.

**Pre-existing time-of-day flake.** `admin.spec.ts` "audit log is searchable"
fails between 00:00 and 05:00 PKT on a database set to the Karachi time zone.
It computes "today" in UTC, while the filter uses the database's zone. The
compose and CI databases run in UTC, so it passes there. Not changed.

## Known gaps and loose ends

- **OAI-PMH and reinstated articles:** reinstating a suspended article does
  not move its OAI datestamp forward. An incremental harvester that saw the
  deletion picks the record up again only on a full harvest (D-267).
- **`wants_alerts`** is stored, but nothing sends issue alerts yet.
- **The old `GET /public/board`** (consented editorial users) is no longer
  used by the site. It was kept so its Phase 2 test stands; retire it when
  convenient (D-270).
- **The prototype** is at `reference/jbi-prototype/`, as the plan and the
  audit say (it arrived at `reference-jbi-prototype/` and was moved). It is
  excluded from lint; its own code fails our rules.
- **Housekeeping after this run:** the revision-2 plan (with these ticks),
  the README, the audit, the prototype and this report were committed
  together as `docs: revision 2 plan, prototype audit, phase 1R partial
  report`; the root `001_initial_schema.sql`, a byte-for-byte copy of the
  applied migration, was deleted.
