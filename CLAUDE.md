# Journal of Bioscience Integration (JBI) — instructions for Claude Code

The Journal of Bioscience Integration (JBI; formerly planned as Agriome) is a peer-reviewed academic journal
published from Pakistan. This repository is the journal's publishing platform,
built from scratch. No OJS.

## Read these first, every session

1. `DELIVERY_PLAN.md` — the phases, their checklists, entry and exit gates, and
   the tracking table at the end. **The tracking table tells you which phase is
   current.** Work only on that phase.
2. `REQUIREMENTS.md` — what the system must do and why. Every line is tagged
   [STATED], [DRAFTED], [REQUIRED] or [OPEN]. [REQUIRED] items come from HEC,
   DOAJ, Crossref and the ISSN Centre and are not negotiable.

## Stack

- `apps/web` — Next.js, App Router, **server-side rendered on every public
  page** (Google Scholar crawls HTML, not JS)
- `apps/api` — NestJS
- `packages/shared` — types and zod validators shared by web and api
- `packages/db` — PostgreSQL migrations, plain SQL, numbered
- Redis + BullMQ for jobs; S3-compatible object storage (MinIO locally);
  Caddy for TLS in deployment
- TypeScript strict everywhere. pnpm workspaces.

## Four rules that are enforced structurally, not by convention

1. **Submission IDs are UUIDs.** Never expose a sequential ID in a URL.
   `submissions.reference` (JBI-YYYY-NNNN) is for humans and emails only.
2. **Identity is a property of the view, not the record.** A reviewer payload
   never contains contributor fields. An author payload never contains reviewer
   identity. Write the serializer, then write the test that walks the JSON and
   asserts the fields are absent.
3. **Files are not served to a reviewer until `metadata_scrubbed_at` is set.**
   The scrubber strips document properties from .docx on ingest.
4. **`audit_events` is append-only.** The database trigger rejects UPDATE and
   DELETE. Never work around it.

## How to work

- Pick up the current phase from the tracking table in `DELIVERY_PLAN.md`.
  Build its checklist items in the order listed. Do not start the next phase.
- When a checklist item is done, tick it in `DELIVERY_PLAN.md` (`- [x]`).
- Every endpoint gets a test. Every guard gets a test that asserts the 403.
  Every gate function gets a test that asserts it throws.
- Migrations are additive. Never edit a migration that has been applied.
- Commit after each checklist item with a message that names the phase and the
  item, e.g. `phase-1a: role guards with 403 tests`.
- When a phase's checklist is complete, stop and say so. The exit gate is
  signed by Uzair, not by you.

## Do not

- Do not invent ISSN numbers, DOI prefixes, publisher names or addresses.
  Placeholders stay as `0000-0000`, `10.XXXXX`, `[Publisher name]` until the
  real values arrive.
- Do not add OJS, or any journal-management dependency. This is a from-scratch
  build and that decision is final.
- Do not deposit to Crossref production, DOAJ or a preservation service from
  any environment other than production. Sandbox credentials only in dev and
  staging.
- Do not change the review form fields, the sections, or the similarity
  thresholds without an explicit instruction — they are approved by the
  Editor-in-Chief and changing them after launch means a migration.

## People

- **Uzair** — technical lead. Signs phase gates. Your point of contact.
- **Dr Zaid Chachar** — Editor-in-Chief. Domain expert. Approves editorial
  content (sections, policies, review form). Not a developer.
