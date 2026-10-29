-- Phase 6 beta: test data made by scripts/seed-beta.ts is marked, so
-- scripts/wipe-beta.ts removes exactly that and nothing else.

ALTER TABLE users       ADD COLUMN is_test boolean NOT NULL DEFAULT false;
ALTER TABLE submissions ADD COLUMN is_test boolean NOT NULL DEFAULT false;
