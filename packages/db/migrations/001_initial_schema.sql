-- Agriome — initial schema
-- PostgreSQL 15+
--
-- Four constraints are enforced structurally here, not in application code:
--   1. Submission IDs are UUIDs, never sequential (enumeration = manuscript leak)
--   2. Review reports separate author-visible from editor-only fields
--   3. audit_events is append-only (HEC audit, 5-year retention)
--   4. Section editors are scoped to a section via user_roles.section_id

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ---------------------------------------------------------------- enums

CREATE TYPE role_name AS ENUM (
  'site_admin',
  'journal_manager',
  'editor_in_chief',
  'section_editor',
  'reviewer',
  'author',
  'reader',
  'copyeditor',
  'layout_editor',
  'proofreader'
);

CREATE TYPE submission_stage AS ENUM (
  'incomplete',          -- author has not finished the submission wizard
  'submitted',           -- awaiting editorial screening
  'screening',
  'desk_rejected',
  'under_review',
  'revision_requested',
  'accepted',
  'rejected',
  'withdrawn',
  'copyediting',
  'proofreading',
  'scheduled',           -- accepted into an issue, not yet published
  'published'
);

CREATE TYPE article_type AS ENUM (
  'research_article',
  'short_communication',
  'review',
  'methods_paper',
  'data_note'
);

CREATE TYPE file_kind AS ENUM (
  'manuscript_anonymised',
  'title_page',
  'figure',
  'supplementary',
  'revision',
  'response_to_reviewers',
  'copyedited',
  'proof',
  'galley_pdf'
);

CREATE TYPE review_status AS ENUM (
  'invited',
  'accepted',
  'declined',
  'in_progress',
  'submitted',
  'overdue',
  'cancelled',           -- editor withdrew the assignment
  'unresponsive'         -- no answer, replaced
);

CREATE TYPE recommendation AS ENUM (
  'accept',
  'minor_revision',
  'major_revision',
  'reject'
);

CREATE TYPE decision_kind AS ENUM (
  'desk_reject',
  'send_to_review',
  'accept',
  'minor_revision',
  'major_revision',
  'reject'
);

CREATE TYPE issue_status AS ENUM ('future', 'in_preparation', 'published');

-- ---------------------------------------------------------------- people

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL UNIQUE,
  password_hash   text,                        -- null until first set
  given_name      text NOT NULL,
  family_name     text NOT NULL,
  affiliation     text,
  country         char(2),                     -- ISO 3166-1 alpha-2
  orcid           text UNIQUE,                 -- 0000-0000-0000-0000
  -- Reviewing interests drive reviewer search (F4). A reviewer with none
  -- set is effectively invisible to editors.
  reviewing_interests text[],
  is_active       boolean NOT NULL DEFAULT true,
  email_verified_at timestamptz,
  mfa_secret      text,                        -- required for editorial roles
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT orcid_format CHECK (
    orcid IS NULL OR orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$'
  )
);

CREATE INDEX users_reviewing_interests_idx ON users USING gin (reviewing_interests);

CREATE TABLE sections (
  id            serial PRIMARY KEY,
  slug          text NOT NULL UNIQUE,
  title         text NOT NULL,
  abbreviation  text NOT NULL,
  scope         text NOT NULL,
  peer_reviewed boolean NOT NULL DEFAULT true,
  accepts_submissions boolean NOT NULL DEFAULT true,
  sort_order    int NOT NULL DEFAULT 0
);

-- A role may be scoped to one section. section_id IS NULL means journal-wide.
-- This is what stops a section editor reaching another section's submissions.
CREATE TABLE user_roles (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        role_name NOT NULL,
  section_id  int REFERENCES sections(id) ON DELETE CASCADE,
  granted_by  uuid REFERENCES users(id),
  granted_at  timestamptz NOT NULL DEFAULT now(),

  UNIQUE (user_id, role, section_id),
  -- Only section_editor may carry a section scope.
  CONSTRAINT section_scope_valid CHECK (
    section_id IS NULL OR role = 'section_editor'
  )
);

CREATE INDEX user_roles_user_idx ON user_roles(user_id);

-- ---------------------------------------------------------------- issues

CREATE TABLE issues (
  id              serial PRIMARY KEY,
  volume          int NOT NULL,
  number          int NOT NULL,
  year            int NOT NULL,
  title           text,
  status          issue_status NOT NULL DEFAULT 'future',
  scheduled_for   date NOT NULL,
  published_at    timestamptz,
  doi             text UNIQUE,

  UNIQUE (volume, number)
);

-- ----------------------------------------------------------- submissions

CREATE TABLE submissions (
  -- UUID, not serial. Sequential ids allow enumeration of unpublished work.
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Human-facing reference shown in the UI and emails. Not a URL key.
  reference         text NOT NULL UNIQUE,      -- e.g. AGR-2027-0041
  section_id        int NOT NULL REFERENCES sections(id),
  article_type      article_type NOT NULL,
  title             text NOT NULL,
  abstract          text NOT NULL,
  keywords          text[] NOT NULL DEFAULT '{}',
  language          char(2) NOT NULL DEFAULT 'en',

  submitter_id      uuid NOT NULL REFERENCES users(id),
  stage             submission_stage NOT NULL DEFAULT 'incomplete',
  current_round     int NOT NULL DEFAULT 1,

  submitted_at      timestamptz,
  first_decision_at timestamptz,               -- for the 30-day target metric
  accepted_at       timestamptz,
  closed_at         timestamptz,

  -- Declarations (F2)
  cover_letter      text,
  conflict_statement text,
  funding_statement text,
  data_statement    text,
  ethics_approval   text,
  biosafety_approval text,
  ai_disclosure     text,

  similarity_total  numeric(5,2),              -- threshold: < 19.00
  similarity_max_source numeric(5,2),          -- threshold: < 5.00
  similarity_checked_at timestamptz,

  -- Set when the submitter holds an editorial role at submission time.
  -- Drives the 10% in-house cap report (F17).
  is_in_house       boolean NOT NULL DEFAULT false,

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX submissions_stage_idx   ON submissions(stage);
CREATE INDEX submissions_section_idx ON submissions(section_id);

-- Authors. Separate from users: a co-author need not have an account.
-- NEVER serialised into any payload sent to a reviewer.
CREATE TABLE contributors (
  id            bigserial PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES users(id),     -- null for non-account co-authors
  given_name    text NOT NULL,
  family_name   text NOT NULL,
  email         citext NOT NULL,
  affiliation   text NOT NULL,
  country       char(2),
  orcid         text NOT NULL,                 -- mandatory for every author
  is_corresponding boolean NOT NULL DEFAULT false,
  sort_order    int NOT NULL DEFAULT 0,

  CONSTRAINT orcid_format CHECK (
    orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$'
  )
);

CREATE INDEX contributors_submission_idx ON contributors(submission_id);

CREATE TABLE submission_rounds (
  id            bigserial PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  round_number  int NOT NULL,
  opened_at     timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz,

  UNIQUE (submission_id, round_number)
);

-- Files are immutable. A revision creates a new row, never an update.
CREATE TABLE submission_files (
  id              bigserial PRIMARY KEY,
  submission_id   uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  round_id        bigint REFERENCES submission_rounds(id),
  kind            file_kind NOT NULL,
  original_name   text NOT NULL,
  storage_key     text NOT NULL,               -- S3 key, private bucket
  mime_type       text NOT NULL,
  size_bytes      bigint NOT NULL,
  sha256          text NOT NULL,

  -- Document properties are stripped server-side on ingest. A .docx carries
  -- the author's name in its metadata and would otherwise reach the reviewer
  -- inside the file. Null = not yet processed; the file must not be released
  -- to a reviewer until this is set.
  metadata_scrubbed_at timestamptz,
  scrub_report    jsonb,

  uploaded_by     uuid NOT NULL REFERENCES users(id),
  uploaded_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX submission_files_submission_idx ON submission_files(submission_id);

-- ---------------------------------------------------------------- review

CREATE TABLE review_assignments (
  id              bigserial PRIMARY KEY,
  submission_id   uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  round_id        bigint NOT NULL REFERENCES submission_rounds(id),
  reviewer_id     uuid NOT NULL REFERENCES users(id),
  assigned_by     uuid NOT NULL REFERENCES users(id),

  status          review_status NOT NULL DEFAULT 'invited',
  invited_at      timestamptz NOT NULL DEFAULT now(),
  responded_at    timestamptz,
  response_due    timestamptz NOT NULL,         -- invited + 7 days
  review_due      timestamptz NOT NULL,         -- accepted + 21 days
  completed_at    timestamptz,
  decline_reason  text,

  reminders_sent  int NOT NULL DEFAULT 0,
  last_reminder_at timestamptz,

  -- A reviewer is invited once per round. Replacement creates a new row
  -- with the previous one marked cancelled/unresponsive — the history of
  -- who was asked is part of the audit record.
  UNIQUE (round_id, reviewer_id)
);

CREATE INDEX review_assignments_reviewer_idx ON review_assignments(reviewer_id, status);
CREATE INDEX review_assignments_due_idx      ON review_assignments(review_due)
  WHERE status IN ('accepted', 'in_progress');

CREATE TABLE review_reports (
  id                bigserial PRIMARY KEY,
  assignment_id     bigint NOT NULL UNIQUE REFERENCES review_assignments(id) ON DELETE CASCADE,

  -- Returned to the author with the reviewer's identity removed.
  author_comments   text NOT NULL,
  -- NEVER serialised into any author-facing payload.
  editor_comments   text,

  originality       smallint,   -- structured form fields (F7)
  design_soundness  smallint,
  statistics        smallint,
  conclusions       smallint,
  clarity           smallint,

  recommendation    recommendation NOT NULL,
  conflict_declared boolean NOT NULL DEFAULT false,
  conflict_detail   text,

  submitted_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT scores_in_range CHECK (
    coalesce(originality,1)      BETWEEN 1 AND 5 AND
    coalesce(design_soundness,1) BETWEEN 1 AND 5 AND
    coalesce(statistics,1)       BETWEEN 1 AND 5 AND
    coalesce(conclusions,1)      BETWEEN 1 AND 5 AND
    coalesce(clarity,1)          BETWEEN 1 AND 5
  )
);

CREATE TABLE editorial_decisions (
  id            bigserial PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  round_id      bigint NOT NULL REFERENCES submission_rounds(id),
  decided_by    uuid NOT NULL REFERENCES users(id),
  decision      decision_kind NOT NULL,
  letter_to_author text NOT NULL,
  internal_note text,
  decided_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX editorial_decisions_submission_idx ON editorial_decisions(submission_id);

-- -------------------------------------------------------------- published

CREATE TABLE articles (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id   uuid NOT NULL UNIQUE REFERENCES submissions(id),
  issue_id        int REFERENCES issues(id),
  slug            text NOT NULL UNIQUE,

  doi             text NOT NULL UNIQUE,
  first_page      int,
  last_page       int,
  published_at    timestamptz,                 -- online-first date
  galley_key      text,                        -- S3 key, PUBLIC bucket
  licence         text NOT NULL DEFAULT 'CC BY 4.0',

  -- Deposit tracking. Null = not yet deposited; failures are retried
  -- by the job queue and surfaced in the admin dashboard.
  crossref_deposited_at timestamptz,
  crossref_batch_id     text,
  crossref_status       text,
  doaj_deposited_at     timestamptz,

  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX articles_issue_idx ON articles(issue_id);

-- ------------------------------------------------------------- audit log

-- Append-only. HEC may request the reports and decisions from a specific
-- round five years later. No UPDATE, no DELETE — enforced by trigger below.
CREATE TABLE audit_events (
  id            bigserial PRIMARY KEY,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  actor_id      uuid REFERENCES users(id),
  actor_role    role_name,
  action        text NOT NULL,                 -- 'review.submitted', etc.
  subject_type  text NOT NULL,                 -- 'submission', 'user', ...
  subject_id    text NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}',
  ip_address    inet,
  user_agent    text
);

CREATE INDEX audit_events_subject_idx  ON audit_events(subject_type, subject_id);
CREATE INDEX audit_events_occurred_idx ON audit_events(occurred_at);

CREATE OR REPLACE FUNCTION audit_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_events_no_update
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_immutable();

-- ------------------------------------------------------------- email log

CREATE TABLE email_log (
  id            bigserial PRIMARY KEY,
  template      text NOT NULL,
  to_email      citext NOT NULL,
  subject       text NOT NULL,
  submission_id uuid REFERENCES submissions(id),
  assignment_id bigint REFERENCES review_assignments(id),
  provider_id   text,                          -- SES/Postmark message id
  status        text NOT NULL DEFAULT 'queued',
  error         text,
  sent_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_log_submission_idx ON email_log(submission_id);

-- ------------------------------------------------------------- utilities

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_touch       BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER submissions_touch BEFORE UPDATE ON submissions
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
