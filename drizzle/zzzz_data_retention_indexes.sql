-- PAGUEI! — Retention-supporting indexes.
-- Financial records and audit_logs are intentionally not included in cleanup.
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS email_verifications_expiry_idx ON email_verifications (expires_at, verified_at);
CREATE INDEX IF NOT EXISTS password_resets_expiry_idx ON password_resets (expires_at, used_at);
CREATE INDEX IF NOT EXISTS oauth_authorization_codes_expiry_idx ON oauth_authorization_codes (expires_at, consumed_at);
CREATE INDEX IF NOT EXISTS oauth_access_tokens_expiry_idx ON oauth_access_tokens (expires_at, revoked_at);
CREATE INDEX IF NOT EXISTS oauth_refresh_tokens_expiry_idx ON oauth_refresh_tokens (expires_at, revoked_at);
CREATE INDEX IF NOT EXISTS idempotency_keys_expiry_idx ON idempotency_keys (expires_at);
CREATE INDEX IF NOT EXISTS rate_limit_records_updated_at_idx ON rate_limit_records (updated_at);
CREATE INDEX IF NOT EXISTS webhook_events_created_at_idx ON webhook_events (created_at);
CREATE INDEX IF NOT EXISTS webhook_deliveries_status_retry_idx ON webhook_deliveries (status, next_retry_at);
CREATE INDEX IF NOT EXISTS notifications_read_created_idx ON notifications (read_at, created_at);
CREATE INDEX IF NOT EXISTS provider_webhook_receipts_retention_idx ON provider_webhook_receipts (status, received_at);
