-- Phase 1a — identity and access.
-- Sessions, single-use tokens (email verification, password reset), MFA state.

-- Set when the user has confirmed a TOTP code against users.mfa_secret.
-- users.mfa_secret alone means enrolment was started, not finished.
ALTER TABLE users ADD COLUMN mfa_enabled_at timestamptz;

-- Server-side sessions. The cookie carries a random token; only its SHA-256
-- is stored, so a database leak does not yield usable sessions.
CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      text NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  -- Sliding: pushed forward on use, 30 days from last_seen_at.
  expires_at      timestamptz NOT NULL,
  -- Null until a TOTP code is verified in this session.
  mfa_verified_at timestamptz,
  revoked_at      timestamptz,
  ip_address      inet,
  user_agent      text
);

CREATE INDEX sessions_user_idx ON sessions(user_id) WHERE revoked_at IS NULL;

CREATE TYPE user_token_kind AS ENUM ('email_verification', 'password_reset');

CREATE TABLE user_tokens (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        user_token_kind NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE INDEX user_tokens_user_idx ON user_tokens(user_id, kind);

-- One journal-wide grant per role. The UNIQUE in 001 treats NULL section_ids
-- as distinct, so it does not stop duplicate journal-wide rows on its own.
CREATE UNIQUE INDEX user_roles_journal_wide_unique
  ON user_roles(user_id, role) WHERE section_id IS NULL;
