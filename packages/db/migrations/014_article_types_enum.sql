-- Phase 1R.2 — the prototype's ten article types (R7).
--
-- The five existing values stay, with the prototype's labels (migration 015):
--   research_article    Original Research Article
--   review              Review Article
--   short_communication Short Communication
--   methods_paper       Methods and Technical Report
--   data_note           Data and Protocol Article
-- Five are new. They are added here and used in 015: Postgres refuses a new
-- enum value in the transaction that added it.
ALTER TYPE article_type ADD VALUE 'systematic_review';
ALTER TYPE article_type ADD VALUE 'brief_report';
ALTER TYPE article_type ADD VALUE 'perspective';
ALTER TYPE article_type ADD VALUE 'case_report';
ALTER TYPE article_type ADD VALUE 'editorial';
