-- Phase 1b — submission.

-- The human reference (AGR-YYYY-NNNN) is assigned when the author completes
-- the wizard, not when the draft is created, so abandoned drafts do not
-- consume numbers. Drafts therefore have no reference yet.
ALTER TABLE submissions ALTER COLUMN reference DROP NOT NULL;
ALTER TABLE submissions ADD CONSTRAINT reference_format
  CHECK (reference IS NULL OR reference ~ '^AGR-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE submissions ADD CONSTRAINT submitted_has_reference
  CHECK (stage = 'incomplete' OR reference IS NOT NULL);

-- The confirmed checklist, as the author ticked it, kept with the record.
ALTER TABLE submissions ADD COLUMN checklist jsonb;

-- One counter row per calendar year; incremented under a row lock so two
-- concurrent submissions never receive the same number.
CREATE TABLE reference_counters (
  year        int PRIMARY KEY,
  last_value  int NOT NULL
);

-- Files are addressed in URLs by UUID, never by the bigserial id.
ALTER TABLE submission_files
  ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX submission_files_public_id_idx ON submission_files(public_id);

CREATE INDEX submissions_submitter_idx ON submissions(submitter_id);
CREATE INDEX contributors_orcid_idx ON contributors(orcid);
CREATE INDEX contributors_user_idx ON contributors(user_id);
