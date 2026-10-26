-- Phase 3 — production and publishing.

CREATE TYPE production_stage AS ENUM ('copyediting', 'proofreading');
CREATE TYPE production_response AS ENUM ('approved', 'changes_requested');

-- One row per version sent to the author, the same pattern as review rounds:
-- a copyedited manuscript, or a proof PDF. The author approves or asks for
-- changes (with comments); a proof also needs an editor's sign-off. A new
-- version is a new row — the history is kept.
CREATE TABLE production_rounds (
  id                   bigserial PRIMARY KEY,
  public_id            uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  submission_id        uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  stage                production_stage NOT NULL,
  version              int NOT NULL,
  file_id              bigint NOT NULL REFERENCES submission_files(id),
  uploaded_by          uuid NOT NULL REFERENCES users(id),
  uploaded_at          timestamptz NOT NULL DEFAULT now(),
  note                 text,                       -- from the copyeditor / layout editor
  author_response      production_response,
  author_comment       text,
  author_responded_at  timestamptz,
  editor_signed_off_at timestamptz,               -- proofs only
  editor_signed_off_by uuid REFERENCES users(id),

  UNIQUE (submission_id, stage, version)
);

CREATE INDEX production_rounds_submission_idx ON production_rounds(submission_id, stage, version);

-- Issue countdown (DELIVERY_PLAN 3): an alert per issue per threshold
-- (6, 4, 2 weeks before it is due) when it is short of research articles.
-- The unique key makes the job idempotent.
CREATE TABLE issue_alerts (
  id                 bigserial PRIMARY KEY,
  issue_id           int NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  weeks_out          int NOT NULL CHECK (weeks_out IN (6, 4, 2)),
  research_articles  int NOT NULL,
  minimum            int NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),

  UNIQUE (issue_id, weeks_out)
);

-- An article exists from the start of production; its public slug is the DOI
-- suffix once a DOI is minted, a placeholder before.
CREATE INDEX articles_submission_idx ON articles(submission_id);
