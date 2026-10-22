# Decisions

Decisions taken while building, with the reason for each. Defaults handed down
by Uzair at the start of Phase 1 are marked **(default)**; everything else was
decided during the build and is open to review.

## Process

- **D-001 Tracking row 0.1 set to Done** on Uzair's instruction at the start of
  Phase 1. No sign-off document is held in the repository.
- **D-002 Docker unavailable on the build machine.** Docker Desktop's WSL
  engine has no distribution and does not start. Every database step and
  integration test in Phase 1 ran against a local PostgreSQL 15.18 on
  `localhost:55432` (embedded binaries, started with `pg_ctl`). Redis, MinIO and
  Mailpit were **not** available locally; see D-030, D-040, D-050 for how each
  was covered in tests. The compose stack itself is still unverified.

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
  (see D-024), `JOBS_ENABLED` (see D-050), `TEST_DATABASE_URL` (integration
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
