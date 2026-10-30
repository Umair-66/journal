-- Phase 1R.2 — data model additions from Dr Chachar's prototype
-- (DELIVERY_PLAN 1R.2, AUDIT_JBI_PROTOTYPE.md).
--
-- Not in this migration, by instruction, because they wait on answers:
--   * replacing the seven sections with the nine subject areas (R2) — the
--     sub-topic column is added empty; the areas and their lists come later;
--   * extending article_type to the prototype's ten types (R7).
--
-- New enum values are added here but not used in this migration: Postgres
-- refuses a value added in the same transaction.

-- ------------------------------------------------------------- users

ALTER TABLE users ADD COLUMN title text;                                -- Dr, Prof, …
ALTER TABLE users ADD COLUMN expertise text;                            -- free text; reviewer search reads it
ALTER TABLE users ADD COLUMN wants_review boolean NOT NULL DEFAULT false;  -- "I am willing to review"
ALTER TABLE users ADD COLUMN wants_alerts boolean NOT NULL DEFAULT false;  -- new-issue alerts

-- ---------------------------------------------------------- sections

-- Each section (subject area) carries its sub-topics. Empty until R2.
ALTER TABLE sections ADD COLUMN subtopics jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(subtopics) = 'array');

-- ------------------------------------------------------- submissions

-- An editor has taken the manuscript as handling editor; it sits between
-- submission and review.
ALTER TYPE submission_stage ADD VALUE 'with_editor' AFTER 'submitted';

-- handling_editor_id (007), cover_letter (001) and checklist (004) exist.
ALTER TABLE submissions ADD COLUMN subtopic text;
ALTER TABLE submissions ADD COLUMN withdrawn_at timestamptz;
ALTER TABLE submissions ADD COLUMN withdrawal_reason text;

ALTER TYPE file_kind ADD VALUE 'cover_letter';
ALTER TYPE file_kind ADD VALUE 'revised_tracked';
ALTER TYPE file_kind ADD VALUE 'revised_clean';
ALTER TYPE file_kind ADD VALUE 'review_attachment';
ALTER TYPE file_kind ADD VALUE 'article_pdf';

-- ------------------------------------------------------------ review

-- One file a reviewer uploads with the report (an annotated manuscript).
-- Never shown to the author unless an editor forwards it.
ALTER TABLE review_assignments ADD COLUMN attachment_file_id bigint REFERENCES submission_files(id);
-- Set when an editor forwards the attachment to the author.
ALTER TABLE review_assignments ADD COLUMN attachment_forwarded_at timestamptz;

-- Notes editors keep on a submission. Shown in the editors' timeline; never
-- in an author or reviewer payload. Kept apart from audit_events so no
-- serializer that reads the audit trail can pick one up by accident.
CREATE TABLE submission_notes (
  id            bigserial PRIMARY KEY,
  public_id     uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  author_id     uuid NOT NULL REFERENCES users(id),
  body          text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX submission_notes_submission_idx ON submission_notes(submission_id, created_at);

-- ---------------------------------------------------- editorial board

-- The public board, managed by the admins and not tied to user accounts.
-- degrees and orcid are not in the prototype; DOAJ and HEC check both.
-- Hidden by default: nobody is listed without written consent
-- (REQUIREMENTS.md §11).
CREATE TABLE board_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_group  text NOT NULL,
  name        text NOT NULL,
  degrees     text,
  affiliation text NOT NULL DEFAULT '',
  country     text NOT NULL DEFAULT '',
  orcid       text,
  expertise   text NOT NULL DEFAULT '',
  bio         text NOT NULL DEFAULT '',
  profile_url text NOT NULL DEFAULT '',
  photo_key   text,                                  -- public bucket
  ord         int NOT NULL DEFAULT 0,
  visible     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT board_orcid_format CHECK (
    orcid IS NULL OR orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$'
  )
);

CREATE INDEX board_members_order_idx ON board_members(ord, name);
CREATE TRIGGER board_members_touch BEFORE UPDATE ON board_members
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ------------------------------------------------------ announcements

CREATE TABLE announcements (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  body_markdown text NOT NULL,
  published_on  date NOT NULL DEFAULT current_date,
  visible       boolean NOT NULL DEFAULT true,
  created_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX announcements_published_idx ON announcements(published_on DESC) WHERE visible;
CREATE TRIGGER announcements_touch BEFORE UPDATE ON announcements
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- --------------------------------------------------- contact messages

CREATE TABLE contact_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  email       citext NOT NULL,
  topic       text NOT NULL,
  message     text NOT NULL,
  handled     boolean NOT NULL DEFAULT false,
  handled_at  timestamptz,
  handled_by  uuid REFERENCES users(id),
  ip_address  inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX contact_messages_open_idx ON contact_messages(created_at DESC) WHERE NOT handled;

-- ---------------------------------------------------- site settings

-- The prototype's site_settings live in journal_settings (006), which
-- already holds the ISSNs, publisher, address and contact email: one table,
-- one source of truth. Values not yet decided stay placeholders (CLAUDE.md).
INSERT INTO journal_settings (key, value) VALUES
  ('submissions_open',      'true'),
  ('show_fees_page',        'true'),
  ('site_notice',           '""'),
  ('publication_frequency', '"[Publication frequency — to be confirmed]"'),
  ('publishing_model',      '"[Publishing model — to be confirmed (R4)]"'),
  -- double_blind | single_anonymised. Double-blind until R3 is answered.
  ('review_model',          '"double_blind"');

-- ---------------------------------------------------------- articles

-- Suspended: withdrawn from public view without deletion. Also refused by
-- the publish gate, as an admin publication block is.
ALTER TABLE articles ADD COLUMN suspended_at timestamptz;
ALTER TABLE articles ADD COLUMN suspended_reason text;
-- Back-content and editorials added by an admin rather than through the
-- workflow. Their peer review (if any) happened outside this system, which
-- the note records; the publish gate requires it in place of the reports.
ALTER TABLE articles ADD COLUMN entered_manually boolean NOT NULL DEFAULT false;
ALTER TABLE articles ADD COLUMN peer_review_note text;
ALTER TABLE articles ADD CONSTRAINT manual_entry_has_note
  CHECK (NOT entered_manually OR length(coalesce(peer_review_note, '')) > 0);
