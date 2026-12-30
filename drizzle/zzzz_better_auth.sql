-- PAGUEI! — Better Auth tables on Neon PostgreSQL (namespaced with ba_ prefix).
-- Idempotent migration safe for concurrent Vercel serverless cold starts.

CREATE TABLE IF NOT EXISTS ba_user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  image TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ba_user_email_unique_idx ON ba_user (email);

CREATE TABLE IF NOT EXISTS ba_session (
  id TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  token TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL REFERENCES ba_user(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS ba_session_token_unique_idx ON ba_session (token);
CREATE INDEX IF NOT EXISTS ba_session_user_id_idx ON ba_session (user_id);
CREATE INDEX IF NOT EXISTS ba_session_expires_at_idx ON ba_session (expires_at);

CREATE TABLE IF NOT EXISTS ba_account (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES ba_user(id) ON DELETE CASCADE,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at TIMESTAMPTZ,
  refresh_token_expires_at TIMESTAMPTZ,
  scope TEXT,
  password TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ba_account_user_id_idx ON ba_account (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS ba_account_provider_account_unique_idx
  ON ba_account (provider_id, account_id);

CREATE TABLE IF NOT EXISTS ba_verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ba_verification_identifier_idx ON ba_verification (identifier);
CREATE INDEX IF NOT EXISTS ba_verification_expires_at_idx ON ba_verification (expires_at);
