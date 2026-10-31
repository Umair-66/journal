-- Phase 1R.1 — the journal is the Journal of Bioscience Integration (R1).
--
-- Submission references are JBI-YYYY-NNNN from now on. References already
-- issued as AGR-YYYY-NNNN stay as they were: they have been quoted in emails
-- and recorded in the append-only audit trail, so they are never rewritten.
-- The yearly counter is shared, so a JBI number never repeats an AGR one.
ALTER TABLE submissions DROP CONSTRAINT reference_format;
ALTER TABLE submissions ADD CONSTRAINT reference_format
  CHECK (reference IS NULL OR reference ~ '^(JBI|AGR)-[0-9]{4}-[0-9]{4,}$');
