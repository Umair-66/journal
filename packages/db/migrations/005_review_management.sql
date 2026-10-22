-- Phase 1c — screening and reviewer management.

-- Assignments appear in reviewer and editor URLs: address them by UUID.
ALTER TABLE review_assignments
  ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX review_assignments_public_id_idx ON review_assignments(public_id);

-- Set when the editors were told a reviewer has gone quiet (no response to the
-- invitation, or the report is long overdue). Cleared when the reviewer
-- accepts, so the review phase can escalate in its own right.
ALTER TABLE review_assignments ADD COLUMN escalated_at timestamptz;

-- Why an editor withdrew an assignment or marked it unresponsive.
ALTER TABLE review_assignments ADD COLUMN closed_reason text;

CREATE INDEX review_assignments_open_idx ON review_assignments(status)
  WHERE status IN ('invited', 'accepted', 'in_progress', 'overdue');
