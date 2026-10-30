-- JBI platform schema v1
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  title text,
  first_name text NOT NULL,
  last_name text NOT NULL,
  affiliation text,
  country text,
  orcid text,
  expertise text,
  roles text[] NOT NULL DEFAULT ARRAY['author'],
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  email_verified boolean NOT NULL DEFAULT false,
  wants_review boolean NOT NULL DEFAULT false,
  wants_alerts boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('verify','reset')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE SEQUENCE submission_seq START 1;

CREATE TABLE submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE,
  submitter_id uuid NOT NULL REFERENCES users(id),
  handling_editor_id uuid REFERENCES users(id),
  article_type text NOT NULL,
  subject_area text NOT NULL,
  title text NOT NULL DEFAULT '',
  abstract text NOT NULL DEFAULT '',
  keywords text NOT NULL DEFAULT '',
  cover_letter text NOT NULL DEFAULT '',
  declarations jsonb NOT NULL DEFAULT '{}'::jsonb,
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN
    ('draft','submitted','with_editor','under_review','revision_requested','revised','accepted','rejected','withdrawn','published')),
  round int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON submissions(submitter_id);
CREATE INDEX ON submissions(status);

CREATE TABLE submission_authors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  ord int NOT NULL,
  name text NOT NULL,
  email text,
  affiliation text,
  orcid text,
  is_corresponding boolean NOT NULL DEFAULT false
);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid REFERENCES submissions(id) ON DELETE CASCADE,
  review_id uuid,
  uploader_id uuid REFERENCES users(id),
  kind text NOT NULL,
  original_name text NOT NULL,
  stored_name text NOT NULL,
  mime text NOT NULL,
  size bigint NOT NULL,
  round int NOT NULL DEFAULT 1,
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON files(submission_id);

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES users(id),
  invited_by uuid REFERENCES users(id),
  round int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','accepted','declined','completed','cancelled')),
  due_date date,
  recommendation text,
  comments_author text,
  comments_editor text,
  invited_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  completed_at timestamptz
);
CREATE INDEX ON reviews(reviewer_id);

CREATE TABLE decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  editor_id uuid NOT NULL REFERENCES users(id),
  round int NOT NULL,
  decision text NOT NULL,
  letter text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE events (
  id bigserial PRIMARY KEY,
  submission_id uuid REFERENCES submissions(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id),
  kind text NOT NULL,
  note text,
  internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON events(submission_id);

CREATE TABLE articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid REFERENCES submissions(id),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  abstract text NOT NULL,
  keywords text NOT NULL DEFAULT '',
  article_type text NOT NULL,
  subject_area text NOT NULL,
  authors jsonb NOT NULL DEFAULT '[]'::jsonb,
  volume int,
  issue int,
  pages text,
  doi text,
  license text,
  access_status text,
  received_at date,
  accepted_at date,
  published_at date NOT NULL DEFAULT current_date,
  body text NOT NULL DEFAULT '',
  references_text text NOT NULL DEFAULT '',
  declarations text NOT NULL DEFAULT '',
  pdf_file_id uuid REFERENCES files(id),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','suspended')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE board_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_group text NOT NULL,
  name text NOT NULL,
  affiliation text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  expertise text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  profile_url text NOT NULL DEFAULT '',
  photo_file_id uuid REFERENCES files(id),
  ord int NOT NULL DEFAULT 0,
  visible boolean NOT NULL DEFAULT true
);

CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  published_at date NOT NULL DEFAULT current_date,
  visible boolean NOT NULL DEFAULT true
);

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  topic text NOT NULL,
  message text NOT NULL,
  handled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  target text,
  created_at timestamptz NOT NULL DEFAULT now()
);
