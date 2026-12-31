-- ============================================================================
-- PAGUEI! Connect — ApiGrade Native Integration Tables (Idempotent Migration)
-- Preserves all existing tables and data. Zero plaintext secrets stored.
-- ============================================================================

CREATE TABLE IF NOT EXISTS apigrade_connections (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  organization_id TEXT NOT NULL DEFAULT 'default',
  environment TEXT NOT NULL DEFAULT 'production',
  base_url TEXT,
  protocol_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'unconfigured',
  credential_preview TEXT,
  credential_version INTEGER NOT NULL DEFAULT 1,
  credential_expires_at TIMESTAMPTZ,
  credential_revoked_at TIMESTAMPTZ,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  published_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_sync_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  last_latency_ms INTEGER,
  last_error_code TEXT,
  last_error_message TEXT,
  remote_connection_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS apigrade_connections_app_env_unique_idx
  ON apigrade_connections (application_id, environment);

CREATE TABLE IF NOT EXISTS app_integrations (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  application_id TEXT NOT NULL,
  connection_id TEXT REFERENCES apigrade_connections(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  provider_slug TEXT NOT NULL DEFAULT 'custom',
  environment TEXT NOT NULL DEFAULT 'live',
  endpoint_url TEXT NOT NULL,
  external_credential_encrypted TEXT,
  external_credential_preview TEXT,
  remote_integration_id TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_connection',
  last_tested_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  last_test_latency_ms INTEGER,
  last_error_message TEXT,
  deleted_at TIMESTAMPTZ,
  retention_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS app_integrations_merchant_idx
  ON app_integrations (merchant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS app_integrations_status_idx
  ON app_integrations (status);

CREATE TABLE IF NOT EXISTS integration_settings (
  id TEXT PRIMARY KEY,
  merchant_id TEXT REFERENCES merchants(id) ON DELETE CASCADE,
  scope TEXT NOT NULL DEFAULT 'merchant',
  auto_retry_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  max_retries INTEGER NOT NULL DEFAULT 5,
  backoff_base_seconds INTEGER NOT NULL DEFAULT 30,
  retention_days INTEGER NOT NULL DEFAULT 90,
  authorized_endpoints JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS integration_settings_scope_merchant_unique_idx
  ON integration_settings (scope, COALESCE(merchant_id, 'global'));

CREATE TABLE IF NOT EXISTS integration_event_subscriptions (
  id TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL REFERENCES app_integrations(id) ON DELETE CASCADE,
  merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS integration_event_subs_unique_idx
  ON integration_event_subscriptions (integration_id, event_type);
CREATE INDEX IF NOT EXISTS integration_event_subs_merchant_idx
  ON integration_event_subscriptions (merchant_id, event_type);

CREATE TABLE IF NOT EXISTS integration_delivery_status (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'outbound',
  merchant_id TEXT REFERENCES merchants(id) ON DELETE CASCADE,
  integration_id TEXT REFERENCES app_integrations(id) ON DELETE SET NULL,
  application_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_version TEXT NOT NULL DEFAULT '1.0',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_retry_at TIMESTAMPTZ,
  last_http_status INTEGER,
  last_latency_ms INTEGER,
  last_error_code TEXT,
  last_error_message TEXT,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS integration_delivery_event_direction_unique_idx
  ON integration_delivery_status (event_id, direction, COALESCE(integration_id, 'platform'));
CREATE INDEX IF NOT EXISTS integration_delivery_merchant_idx
  ON integration_delivery_status (merchant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS integration_delivery_queue_idx
  ON integration_delivery_status (status, next_retry_at);

CREATE TABLE IF NOT EXISTS integration_audit_logs (
  id TEXT PRIMARY KEY,
  merchant_id TEXT REFERENCES merchants(id) ON DELETE SET NULL,
  integration_id TEXT REFERENCES app_integrations(id) ON DELETE SET NULL,
  connection_id TEXT REFERENCES apigrade_connections(id) ON DELETE SET NULL,
  actor_user_id TEXT,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS integration_audit_logs_created_idx
  ON integration_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS integration_audit_logs_merchant_idx
  ON integration_audit_logs (merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS integration_sync_jobs (
  id TEXT PRIMARY KEY,
  connection_id TEXT REFERENCES apigrade_connections(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  triggered_by_user_id TEXT,
  summary TEXT,
  error_message TEXT,
  latency_ms INTEGER,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS integration_sync_jobs_started_idx
  ON integration_sync_jobs (started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS integration_sync_jobs_idem_unique_idx
  ON integration_sync_jobs (idempotency_key);
