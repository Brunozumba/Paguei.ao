-- PAGUEI! — Migration 0002: Platform Panels, CMS, Announcements, Staff, Support Tickets, Analytics & System Logs
-- Neon PostgreSQL (idempotent DDL)

ALTER TABLE IF EXISTS payment_links
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE IF EXISTS merchants
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS site_content (
  id TEXT PRIMARY KEY DEFAULT 'main',
  content JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'banner',
  target TEXT NOT NULL DEFAULT 'all',
  variant TEXT NOT NULL DEFAULT 'orange',
  cta_label TEXT,
  cta_url TEXT,
  media_url TEXT,
  media_type TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  dismissible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at_label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS platform_announcements_active_idx
  ON platform_announcements (active, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Operações',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_active TEXT NOT NULL DEFAULT '',
  created_at_label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_staff_email_unique_idx
  ON admin_staff (email);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  merchant_id TEXT,
  merchant_name TEXT,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Em análise',
  created_at_label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS support_tickets_merchant_idx
  ON support_tickets (merchant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_user_idx
  ON support_tickets (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS page_views (
  id TEXT PRIMARY KEY DEFAULT 'global',
  landing INTEGER NOT NULL DEFAULT 0,
  merchant_panel INTEGER NOT NULL DEFAULT 0,
  admin_panel INTEGER NOT NULL DEFAULT 0,
  embed_checkout INTEGER NOT NULL DEFAULT 0,
  daily_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_logs (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL DEFAULT 'info',
  source TEXT NOT NULL DEFAULT 'system',
  message TEXT NOT NULL,
  detail TEXT,
  resolved BOOLEAN NOT NULL DEFAULT TRUE,
  timestamp_label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS system_logs_created_idx
  ON system_logs (created_at DESC);
