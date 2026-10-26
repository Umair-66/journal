-- Phase 2b — admin portal.

-- ------------------------------------------------------------- users

ALTER TABLE users ADD COLUMN suspended_at timestamptz;
ALTER TABLE users ADD COLUMN suspended_reason text;
-- A duplicate account merged into another keeps its row (audit_events still
-- reference it and are append-only) but is deactivated and points here.
ALTER TABLE users ADD COLUMN merged_into_id uuid REFERENCES users(id);

-- ------------------------------------------------------- submissions

ALTER TABLE submissions ADD COLUMN frozen_at timestamptz;          -- admin suspension: nothing moves
ALTER TABLE submissions ADD COLUMN frozen_reason text;
ALTER TABLE submissions ADD COLUMN handling_editor_id uuid REFERENCES users(id);
ALTER TABLE submissions ADD COLUMN publication_blocked_at timestamptz;  -- publish gate refuses
ALTER TABLE submissions ADD COLUMN publication_block_reason text;
ALTER TABLE submissions ADD COLUMN misconduct_flagged_at timestamptz;
ALTER TABLE submissions ADD COLUMN misconduct_note text;

-- ------------------------------------------------------ configuration

-- Workflow thresholds, editable by a Journal Manager with a justification.
-- The values are the approved ones (REQUIREMENTS.md §2.2, §5.3, §5.7).
INSERT INTO journal_settings (key, value) VALUES
  ('similarity_total_max',        '19'),
  ('similarity_source_max',       '5'),
  ('required_reports',            '2'),
  ('invitation_response_days',    '7'),
  ('review_period_days',          '21'),
  ('in_house_cap_percent',        '10'),
  ('issue_min_research_articles', '5');

-- The review form's fields are fixed by the review_reports columns; what an
-- admin may change is how each is labelled and explained to reviewers.
CREATE TABLE review_form_settings (
  field       text PRIMARY KEY CHECK (field IN (
                'originality', 'design_soundness', 'statistics', 'conclusions', 'clarity',
                'recommendation', 'author_comments', 'editor_comments', 'conflict')),
  label       text NOT NULL,
  help_text   text NOT NULL DEFAULT '',
  sort_order  int NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users(id)
);

INSERT INTO review_form_settings (field, label, help_text, sort_order) VALUES
  ('originality',      'Originality',                       'Is the question new, and the contribution beyond what is already published?', 1),
  ('design_soundness', 'Soundness of design',               'Are the experimental design, replication and controls adequate for the question?', 2),
  ('statistics',       'Statistics',                        'Are the analyses appropriate and correctly reported?', 3),
  ('conclusions',      'Conclusions supported by the data', 'Do the data support the conclusions drawn?', 4),
  ('clarity',          'Clarity of presentation',           'Is the manuscript clearly written and organised?', 5),
  ('recommendation',   'Recommendation',                    '', 6),
  ('author_comments',  'Comments for the author',           'Sent to the author without your name.', 7),
  ('editor_comments',  'Confidential comments for the editor', 'Never shown to the author.', 8),
  ('conflict',         'Conflict of interest',              'Declare any relationship with the authors or the work.', 9);

-- Email and letter wording. A row overrides the built-in default for its key;
-- deleting the row restores the default.
CREATE TABLE email_templates (
  key         text PRIMARY KEY,
  subject     text NOT NULL,
  body        text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users(id)
);

-- ------------------------------------------------------------ audit

CREATE INDEX audit_events_actor_idx  ON audit_events(actor_id, occurred_at);
CREATE INDEX audit_events_action_idx ON audit_events(action, occurred_at);
