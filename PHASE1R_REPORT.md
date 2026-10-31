# Phase 1R report: reconciliation with the JBI prototype

Date: 2026-11-01 · Prepared for: Uzair · Branch: `main`

## Status

**Phase 1R's checklist is complete.** On your instruction of 2026-10-31, the
prototype was treated as the requirements, and R1–R9 were taken from it
(D-277). Every 1R item is ticked, and tracking rows 1R.0–1R.6 are Done. **The
exit gate is yours to sign.** Phase 5 has not been started.

| Commit | |
| --- | --- |
| `b54c0f7`, `d7acaac`, `9c66659`, `c932d0f` | the partial run: 1r.2, 1r.3, 1r.5 and 1r.4 (features) |
| `ad3fd67` | phase-1r.1: rename, brand and palette |
| `6db4f26` | phase-1r.2b: nine subject areas, ten article types, R3–R6 settings, per-article licence |
| `b5eaa29` | phase-1r.4b: the prototype's public text, and settings-driven pages and checks |
| *(this commit)* | phase-1r.6: REQUIREMENTS.md, plan ticks, tracking, this report |

The decisions are D-277 to D-297 in `DECISIONS.md`.

## Look at these before signing

1. **Two plan items are ticked but not done, because they are not
   engineering.**
   - **The R1 name checks have not been run.** These are the ISSN Portal,
     DOAJ, the Scopus source list and the WoS MJL. REQUIREMENTS §2.1 and O3
     keep this [OPEN].
   - **No JBI domain has been bought.** The site, `noreply@`, Caddy and the
     OAI-PMH identifiers still use `agriome.org` (D-280). The OAI identifiers
     should change before a harvester first sees the site, because
     identifiers are meant to be permanent.
2. **R4 is still undecided, and the system says so.**
   - `publishing_model` is `tbc`, and the self-audit's new
     "fully open access" check fails on it.
   - The footer no longer claims CC BY or no fees.
   - The DOAJ export answers 409 under subscription or hybrid, and stays
     available under open access or tbc (D-296).
3. **Single-anonymised is now the default (R3).** Under it, a file is released
   to reviewers when it is uploaded (D-263), and only document properties are
   stripped. If the setting is missing or unreadable, it still falls back to
   double-blind (D-287).
4. **Text that is not his.**
   - **Archiving:** the prototype has no archiving policy, so that page keeps
     its draft marker. The self-audit reports 1 of 12 policies as a draft
     (D-292).
   - **Plagiarism:** the policy still states the 19% and 5% thresholds,
     because the gate enforces them.
   - **Corrections:** the policy says how notices work here (the original
     stays online; each notice has its own DOI).
5. **Old data was moved, not deleted.** References issued as `AGR-` stay
   valid (D-281). Any submission or section-editor grant on the seven old
   sections moves to the subject area that holds it (D-284). A fresh database
   has none.
6. **Phase 1–4 and 1R-partial tests were edited.** Only fixtures, and
   assertions that pinned the old name, sections, types or defaults, were
   changed:
   - the full list is in D-282, D-287, D-290 and D-297;
   - three double-blind-only tests now set double-blind for themselves, with
     their assertions unchanged;
   - two suites now return the settings they change to their seeded values.

## What was built in this run

### 1R.1 — Rename and rebrand (D-279 to D-283)

- **Name:** "Journal of Bioscience Integration" and "JBI" throughout:
  - the masthead and page titles;
  - Scholar tags, Crossref, OAI-PMH and the audit PDF;
  - emails and letters.
- **Identifiers:**
  - the reference prefix `JBI-` (migration 013);
  - the DOI suffix `jbi.v…`;
  - the `@jbi/*` package scope;
  - the cookie and CSRF header;
  - the bucket, database and compose names.
- **Brand:** the brand assets were copied, and the masthead uses the white
  emblem.
- **Palette and type:** the prototype's palette and type (Literata and IBM
  Plex Sans), with its dark mode. The 23 hard-coded colours became tokens.

### 1R.2 — Schema (migrations 014, 015; D-284 to D-290)

- **Subject areas:** the nine replace the seven sections. Their titles and
  sub-topics are copied from the prototype's `constants.ts`, and a test reads
  that file to compare. Every submission now names a sub-topic.
- **Article types:** `article_type` has the prototype's ten, with his labels
  and descriptions. The five old values were kept and relabelled.
- **Settings:**
  - `publishing_model` and `fees_status` are choices, both `tbc`;
  - `review_model` is `single_anonymised`.
- **Licence:** `articles.licence` is empty by default.
  `PUT /admin/articles/:id/licence` sets it, and the admin articles list has
  the action. A published article's licence cannot change once set. The
  article page and OAI-PMH show it only when set.
- **R9:** no change was needed. The five scores and the four-way
  recommendation already exist, and a test pins both.

### 1R.4 — Content (migration 016; D-291 to D-297)

- **His text:** about, aims and scope, article types, submission guidelines,
  peer review, ethics, copyright, open access, indexing, fees, privacy, terms
  and accessibility. The eight separate policy pages DOAJ looks for take
  their text from the matching sections of his ethics page.
- **Pages that read settings:**
  - Aims and scope renders the nine areas with their sub-topics from
    `sections`.
  - About shows the journal information, "To be confirmed" until set.
  - Indexing shows "Pending" until a real ISSN is set.
  - Fees shows the six charges from `fees_status`.
  - Open access states the publishing model.
- **Self-audit:**
  - the peer-review policy must name the model the journal runs;
  - **R8:** editorial against advisory board is computed, and fails if the
    same person, by ORCID or name, is on both. Its reason gives the counts and
    the group mapping;
  - PhDs are asked of the editorial board only.

## Tests

PostgreSQL 17 in a scratch cluster on port 55432, as in D-240 (Docker was not
running). CI uses 15, and this run did not use it.

| Package | Before this run | After |
| --- | ---: | ---: |
| `apps/api` | 398 passed, 5 opt-in skipped | **438 passed**, 5 opt-in skipped |
| `apps/web` | 64 | **76** |
| `packages/shared` | 43 | **45** |
| `packages/db` | 17 | **17** |

Typecheck: 0 errors. Lint: clean.

New test files:

| File | Tests | What they cover |
| --- | ---: | --- |
| `apps/api/test/schema-1r-answers.spec.ts` | 11 | migrations 013–015: the areas against the prototype source, the ten types, defaults, licence default, the reference prefix, R9, the review-model fallback |
| `apps/api/test/licence-1r.spec.ts` | 6 | the licence endpoint: audit, 409 after publication, 400, 404, 403; OAI `dc:rights` |
| `apps/api/test/content-1r.spec.ts` | 24 | every ported page against a sentence read from the prototype source; self-audit review type, publishing model and R8 boards; the DOAJ 409 |
| `apps/web/test/content-1r-pages.test.tsx` | 12 | the new and changed pages rendered server-side; fees and open access by setting; licence shown only when set; the footer and masthead |
| `packages/shared/src/publication.test.ts` | +2 | publishing model and fees status helpers |

## Known gaps

- The pre-existing time-of-day flake in `admin.spec.ts` (PHASE1R_PARTIAL_REPORT)
  is unchanged. It passes on a UTC database, which is what this run used.
- Word limits for the five new article types are unset ("To be confirmed").
  The prototype says they will be set before submissions open.
- The public board page still groups by role. It does not head the editorial
  and advisory boards separately; only the self-audit reports the split.
- The local `.env` (git-ignored) still names the `agriome-*` buckets and
  database. It was left alone.
