-- Durable, provider-scoped webhook idempotency for serverless deployments.
CREATE TABLE IF NOT EXISTS provider_webhook_receipts (
  id text PRIMARY KEY,
  provider text NOT NULL,
  webhook_id text NOT NULL,
  event_type text NOT NULL,
  payload_hash text NOT NULL,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'processed', 'failed')),
  attempts integer NOT NULL DEFAULT 1,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  last_error text,
  CONSTRAINT provider_webhook_receipts_provider_event_unique
    UNIQUE (provider, webhook_id)
);
CREATE INDEX IF NOT EXISTS provider_webhook_receipts_status_updated_idx
  ON provider_webhook_receipts (status, updated_at);
