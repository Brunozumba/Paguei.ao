-- ============================================================================
-- PAGUEI! — Migration 0001: Core Relational Multitenant Schema (Neon PostgreSQL)
-- 38 tables with PKs, FKs, unique constraints, indexes, and timestamps.
-- Run via controlled process: `npm run db:migrate` (never inside HTTP requests).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "users" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "password_hash" text NOT NULL,
  "role" text DEFAULT 'merchant' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "email_verified_at" timestamptz,
  "last_login_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_unique_idx" ON "users" ("email");

CREATE TABLE IF NOT EXISTS "user_profiles" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "full_name" text NOT NULL,
  "phone" text,
  "avatar_url" text,
  "bi_number" text,
  "province" text DEFAULT 'Luanda' NOT NULL,
  "locale" text DEFAULT 'pt-AO' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_profiles_user_id_unique_idx" ON "user_profiles" ("user_id");

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "active_merchant_id" text,
  "token_hash" text NOT NULL,
  "refresh_token_hash" text NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "sessions_token_hash_unique_idx" ON "sessions" ("token_hash");
CREATE INDEX IF NOT EXISTS "sessions_user_id_idx" ON "sessions" ("user_id");

CREATE TABLE IF NOT EXISTS "email_verifications" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "verified_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "email_verifications_token_hash_idx" ON "email_verifications" ("token_hash");
CREATE INDEX IF NOT EXISTS "email_verifications_user_id_idx" ON "email_verifications" ("user_id");

CREATE TABLE IF NOT EXISTS "password_resets" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "password_resets_token_hash_idx" ON "password_resets" ("token_hash");
CREATE INDEX IF NOT EXISTS "password_resets_user_id_idx" ON "password_resets" ("user_id");

CREATE TABLE IF NOT EXISTS "merchants" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_user_id" text NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "slug" text NOT NULL,
  "business_name" text NOT NULL,
  "contact_email" text NOT NULL,
  "account_mode" text DEFAULT 'Particular (BI)' NOT NULL,
  "bi_number" text DEFAULT '',
  "bank_name" text DEFAULT 'BAI - Banco Angolano de Investimentos',
  "account_holder" text DEFAULT '',
  "iban" text DEFAULT '',
  "express_phone" text DEFAULT '',
  "province" text DEFAULT 'Luanda' NOT NULL,
  "approval_status" text DEFAULT 'pending_review' NOT NULL,
  "live_payments_enabled" boolean DEFAULT false NOT NULL,
  "sandbox_enabled" boolean DEFAULT true NOT NULL,
  "suspension_reason" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "merchants_slug_unique_idx" ON "merchants" ("slug");
CREATE INDEX IF NOT EXISTS "merchants_owner_user_id_idx" ON "merchants" ("owner_user_id");

CREATE TABLE IF NOT EXISTS "merchant_members" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" text DEFAULT 'merchant' NOT NULL,
  "permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "merchant_members_unique_idx" ON "merchant_members" ("merchant_id", "user_id");
CREATE INDEX IF NOT EXISTS "merchant_members_user_idx" ON "merchant_members" ("user_id");

CREATE TABLE IF NOT EXISTS "merchant_settings" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "fee_percent" numeric(5,2) DEFAULT 4.00 NOT NULL,
  "custom_fee_percent" numeric(5,2) DEFAULT 0.00 NOT NULL,
  "fee_payer" text DEFAULT 'customer' NOT NULL,
  "authorized_domains" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "settlement_mode" text DEFAULT 'controlled_payout' NOT NULL,
  "default_currency" text DEFAULT 'AOA' NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "merchant_settings_merchant_unique_idx" ON "merchant_settings" ("merchant_id");

CREATE TABLE IF NOT EXISTS "api_keys" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "application_id" text,
  "name" text NOT NULL,
  "environment" text DEFAULT 'test' NOT NULL,
  "key_type" text DEFAULT 'secret' NOT NULL,
  "public_key" text NOT NULL,
  "key_prefix" text NOT NULL,
  "secret_hash" text NOT NULL,
  "last_four" text NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "requests_count" bigint DEFAULT 0 NOT NULL,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "api_keys_secret_hash_unique_idx" ON "api_keys" ("secret_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "api_keys_public_key_unique_idx" ON "api_keys" ("public_key");
CREATE INDEX IF NOT EXISTS "api_keys_merchant_env_idx" ON "api_keys" ("merchant_id", "environment");

CREATE TABLE IF NOT EXISTS "api_key_permissions" (
  "id" text PRIMARY KEY NOT NULL,
  "api_key_id" text NOT NULL REFERENCES "api_keys"("id") ON DELETE CASCADE,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "permission" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "api_key_permissions_unique_idx" ON "api_key_permissions" ("api_key_id", "permission");
CREATE INDEX IF NOT EXISTS "api_key_permissions_merchant_idx" ON "api_key_permissions" ("merchant_id");

CREATE TABLE IF NOT EXISTS "applications" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "environment" text DEFAULT 'test' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "website_url" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "applications_merchant_idx" ON "applications" ("merchant_id");

CREATE TABLE IF NOT EXISTS "integrations" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "name" text NOT NULL,
  "environment" text DEFAULT 'test' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "integrations_merchant_idx" ON "integrations" ("merchant_id");

CREATE TABLE IF NOT EXISTS "oauth_clients" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "client_id" text NOT NULL,
  "client_secret_hash" text,
  "name" text NOT NULL,
  "is_public" boolean DEFAULT true NOT NULL,
  "allowed_scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_clients_client_id_unique_idx" ON "oauth_clients" ("client_id");
CREATE INDEX IF NOT EXISTS "oauth_clients_merchant_idx" ON "oauth_clients" ("merchant_id");

CREATE TABLE IF NOT EXISTS "oauth_redirect_uris" (
  "id" text PRIMARY KEY NOT NULL,
  "oauth_client_id" text NOT NULL REFERENCES "oauth_clients"("id") ON DELETE CASCADE,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "uri" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_redirect_uris_unique_idx" ON "oauth_redirect_uris" ("oauth_client_id", "uri");
CREATE INDEX IF NOT EXISTS "oauth_redirect_uris_merchant_idx" ON "oauth_redirect_uris" ("merchant_id");

CREATE TABLE IF NOT EXISTS "oauth_authorization_codes" (
  "id" text PRIMARY KEY NOT NULL,
  "code_hash" text NOT NULL,
  "oauth_client_id" text NOT NULL REFERENCES "oauth_clients"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "redirect_uri" text NOT NULL,
  "scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "code_challenge" text NOT NULL,
  "code_challenge_method" text DEFAULT 'S256' NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_auth_codes_hash_unique_idx" ON "oauth_authorization_codes" ("code_hash");
CREATE INDEX IF NOT EXISTS "oauth_auth_codes_merchant_idx" ON "oauth_authorization_codes" ("merchant_id");

CREATE TABLE IF NOT EXISTS "oauth_consents" (
  "id" text PRIMARY KEY NOT NULL,
  "oauth_client_id" text NOT NULL REFERENCES "oauth_clients"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_consents_unique_idx" ON "oauth_consents" ("oauth_client_id", "user_id", "merchant_id");
CREATE INDEX IF NOT EXISTS "oauth_consents_merchant_idx" ON "oauth_consents" ("merchant_id");

CREATE TABLE IF NOT EXISTS "oauth_access_tokens" (
  "id" text PRIMARY KEY NOT NULL,
  "token_hash" text NOT NULL,
  "family_id" text NOT NULL,
  "oauth_client_id" text NOT NULL REFERENCES "oauth_clients"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_access_tokens_hash_idx" ON "oauth_access_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "oauth_access_tokens_family_idx" ON "oauth_access_tokens" ("family_id");
CREATE INDEX IF NOT EXISTS "oauth_access_tokens_merchant_idx" ON "oauth_access_tokens" ("merchant_id");

CREATE TABLE IF NOT EXISTS "oauth_refresh_tokens" (
  "id" text PRIMARY KEY NOT NULL,
  "token_hash" text NOT NULL,
  "family_id" text NOT NULL,
  "oauth_client_id" text NOT NULL REFERENCES "oauth_clients"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "rotated_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_refresh_tokens_hash_idx" ON "oauth_refresh_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "oauth_refresh_tokens_family_idx" ON "oauth_refresh_tokens" ("family_id");
CREATE INDEX IF NOT EXISTS "oauth_refresh_tokens_merchant_idx" ON "oauth_refresh_tokens" ("merchant_id");

CREATE TABLE IF NOT EXISTS "payment_methods" (
  "id" text PRIMARY KEY NOT NULL,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "country" text DEFAULT 'AO' NOT NULL,
  "currency" text DEFAULT 'AOA' NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_methods_code_unique_idx" ON "payment_methods" ("code");

CREATE TABLE IF NOT EXISTS "payment_providers" (
  "id" text PRIMARY KEY NOT NULL,
  "code" text NOT NULL,
  "display_name" text NOT NULL,
  "supports_split" boolean DEFAULT false NOT NULL,
  "supports_refunds" boolean DEFAULT false NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_providers_code_unique_idx" ON "payment_providers" ("code");

CREATE TABLE IF NOT EXISTS "provider_accounts" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "provider_id" text NOT NULL REFERENCES "payment_providers"("id") ON DELETE RESTRICT,
  "external_account_id" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "capabilities" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "provider_accounts_merchant_idx" ON "provider_accounts" ("merchant_id");

CREATE TABLE IF NOT EXISTS "payment_intents" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "environment" text DEFAULT 'test' NOT NULL,
  "reference" text NOT NULL,
  "amount_aoa" bigint NOT NULL,
  "currency" text DEFAULT 'AOA' NOT NULL,
  "method_code" text DEFAULT 'mcx_express' NOT NULL,
  "status" text DEFAULT 'created' NOT NULL,
  "customer_name" text,
  "customer_phone" text,
  "description" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_intents_merchant_ref_idx" ON "payment_intents" ("merchant_id", "reference");
CREATE INDEX IF NOT EXISTS "payment_intents_merchant_status_idx" ON "payment_intents" ("merchant_id", "status");

CREATE TABLE IF NOT EXISTS "payments" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "payment_intent_id" text REFERENCES "payment_intents"("id") ON DELETE SET NULL,
  "environment" text DEFAULT 'test' NOT NULL,
  "provider_code" text DEFAULT 'sandbox_internal' NOT NULL,
  "provider_transaction_id" text,
  "reference" text NOT NULL,
  "method_code" text NOT NULL,
  "amount_aoa" bigint NOT NULL,
  "fee_aoa" bigint DEFAULT 0 NOT NULL,
  "net_aoa" bigint NOT NULL,
  "currency" text DEFAULT 'AOA' NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "failure_reason" text,
  "customer_name" text,
  "customer_phone" text,
  "product_name" text NOT NULL,
  "entity_code" text,
  "atm_reference_number" text,
  "invoice_url" text,
  "confirmed_source" text DEFAULT 'pending' NOT NULL,
  "confirmed_at" timestamptz,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "payments_merchant_ref_unique_idx" ON "payments" ("merchant_id", "reference");
CREATE INDEX IF NOT EXISTS "payments_provider_tx_idx" ON "payments" ("provider_transaction_id");
CREATE INDEX IF NOT EXISTS "payments_merchant_env_created_idx" ON "payments" ("merchant_id", "environment", "created_at");

CREATE TABLE IF NOT EXISTS "transactions" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "payment_id" text REFERENCES "payments"("id") ON DELETE SET NULL,
  "environment" text DEFAULT 'test' NOT NULL,
  "type" text DEFAULT 'charge' NOT NULL,
  "reference" text NOT NULL,
  "gross_amount_aoa" bigint NOT NULL,
  "fee_amount_aoa" bigint DEFAULT 0 NOT NULL,
  "net_amount_aoa" bigint NOT NULL,
  "currency" text DEFAULT 'AOA' NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "event_datetime_label" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "transactions_merchant_created_idx" ON "transactions" ("merchant_id", "created_at");
CREATE INDEX IF NOT EXISTS "transactions_payment_idx" ON "transactions" ("payment_id");

CREATE TABLE IF NOT EXISTS "refunds" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "payment_id" text NOT NULL REFERENCES "payments"("id") ON DELETE RESTRICT,
  "environment" text DEFAULT 'test' NOT NULL,
  "amount_aoa" bigint NOT NULL,
  "reason" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "provider_refund_id" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "refunds_merchant_idx" ON "refunds" ("merchant_id");
CREATE INDEX IF NOT EXISTS "refunds_payment_idx" ON "refunds" ("payment_id");

CREATE TABLE IF NOT EXISTS "payment_links" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "environment" text DEFAULT 'test' NOT NULL,
  "slug" text NOT NULL,
  "url" text NOT NULL,
  "product_name" text NOT NULL,
  "description" text,
  "amount_aoa" bigint NOT NULL,
  "allow_custom_amount" boolean DEFAULT false NOT NULL,
  "theme" text DEFAULT 'black' NOT NULL,
  "accent_color" text DEFAULT 'orange' NOT NULL,
  "banner_url" text,
  "redirect_url" text,
  "active" boolean DEFAULT true NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "paid_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_links_slug_unique_idx" ON "payment_links" ("slug");
CREATE INDEX IF NOT EXISTS "payment_links_merchant_idx" ON "payment_links" ("merchant_id");

CREATE TABLE IF NOT EXISTS "checkouts" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "environment" text DEFAULT 'test' NOT NULL,
  "payment_id" text REFERENCES "payments"("id") ON DELETE SET NULL,
  "product_name" text NOT NULL,
  "description" text,
  "amount_aoa" bigint NOT NULL,
  "currency" text DEFAULT 'AOA' NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "checkout_url" text NOT NULL,
  "success_url" text,
  "cancel_url" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "checkouts_merchant_idx" ON "checkouts" ("merchant_id");

CREATE TABLE IF NOT EXISTS "webhook_endpoints" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "environment" text DEFAULT 'test' NOT NULL,
  "label" text NOT NULL,
  "url" text NOT NULL,
  "signing_secret_encrypted" text NOT NULL,
  "secret_preview" text NOT NULL,
  "events" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "last_delivered_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "webhook_endpoints_merchant_idx" ON "webhook_endpoints" ("merchant_id");

CREATE TABLE IF NOT EXISTS "webhook_events" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "environment" text DEFAULT 'test' NOT NULL,
  "event_type" text NOT NULL,
  "resource_id" text NOT NULL,
  "payload" jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "webhook_events_merchant_created_idx" ON "webhook_events" ("merchant_id", "created_at");

CREATE TABLE IF NOT EXISTS "webhook_deliveries" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "webhook_endpoint_id" text NOT NULL REFERENCES "webhook_endpoints"("id") ON DELETE CASCADE,
  "webhook_event_id" text NOT NULL REFERENCES "webhook_events"("id") ON DELETE CASCADE,
  "attempt_number" integer DEFAULT 1 NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "http_status" integer,
  "response_snippet" text,
  "next_retry_at" timestamptz,
  "delivered_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "webhook_deliveries_merchant_idx" ON "webhook_deliveries" ("merchant_id");
CREATE INDEX IF NOT EXISTS "webhook_deliveries_endpoint_idx" ON "webhook_deliveries" ("webhook_endpoint_id");

CREATE TABLE IF NOT EXISTS "commissions" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "payment_id" text NOT NULL REFERENCES "payments"("id") ON DELETE CASCADE,
  "provider_fee_aoa" bigint DEFAULT 0 NOT NULL,
  "platform_fee_aoa" bigint DEFAULT 0 NOT NULL,
  "total_fee_aoa" bigint DEFAULT 0 NOT NULL,
  "fee_percent" numeric(5,2) DEFAULT 4.00 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "commissions_payment_unique_idx" ON "commissions" ("payment_id");
CREATE INDEX IF NOT EXISTS "commissions_merchant_idx" ON "commissions" ("merchant_id");

CREATE TABLE IF NOT EXISTS "transfers" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "payment_id" text REFERENCES "payments"("id") ON DELETE SET NULL,
  "environment" text DEFAULT 'test' NOT NULL,
  "amount_aoa" bigint NOT NULL,
  "destination_iban_masked" text,
  "provider_transfer_id" text,
  "mode" text DEFAULT 'controlled_settlement' NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "transfers_merchant_idx" ON "transfers" ("merchant_id");

CREATE TABLE IF NOT EXISTS "settlements" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "environment" text DEFAULT 'test' NOT NULL,
  "total_amount_aoa" bigint NOT NULL,
  "currency" text DEFAULT 'AOA' NOT NULL,
  "status" text DEFAULT 'scheduled' NOT NULL,
  "settled_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "settlements_merchant_idx" ON "settlements" ("merchant_id");

CREATE TABLE IF NOT EXISTS "idempotency_keys" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE,
  "key" text NOT NULL,
  "method" text NOT NULL,
  "path" text NOT NULL,
  "request_hash" text NOT NULL,
  "response_status" integer NOT NULL,
  "response_body" jsonb NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "idempotency_keys_merchant_key_unique_idx" ON "idempotency_keys" ("merchant_id", "key");

CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "merchant_id" text,
  "actor_user_id" text,
  "actor_role" text DEFAULT 'system' NOT NULL,
  "action" text NOT NULL,
  "resource_type" text NOT NULL,
  "resource_id" text,
  "level" text DEFAULT 'info' NOT NULL,
  "ip_address" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "audit_logs_merchant_created_idx" ON "audit_logs" ("merchant_id", "created_at");
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs" ("action");

CREATE TABLE IF NOT EXISTS "rate_limit_records" (
  "id" text PRIMARY KEY NOT NULL,
  "scope_key" text NOT NULL,
  "window_start" timestamptz NOT NULL,
  "request_count" integer DEFAULT 1 NOT NULL,
  "blocked_until" timestamptz,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "rate_limit_scope_window_unique_idx" ON "rate_limit_records" ("scope_key", "window_start");

CREATE TABLE IF NOT EXISTS "system_settings" (
  "id" text PRIMARY KEY DEFAULT 'global' NOT NULL,
  "fee_percent" numeric(5,2) DEFAULT 4.00 NOT NULL,
  "min_payout_aoa" integer DEFAULT 5000 NOT NULL,
  "auto_approve_merchants" boolean DEFAULT false NOT NULL,
  "maintenance_mode" boolean DEFAULT false NOT NULL,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "merchant_id" text,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "category" text DEFAULT 'system' NOT NULL,
  "read_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "notifications_user_created_idx" ON "notifications" ("user_id", "created_at");

-- Base reference rows (safe, non-financial catalog defaults)
INSERT INTO "system_settings" ("id", "fee_percent", "min_payout_aoa", "auto_approve_merchants", "maintenance_mode")
VALUES ('global', 4.00, 5000, false, false)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "payment_methods" ("id", "code", "name", "country", "currency", "active")
VALUES
  ('pm_mcx', 'mcx_express', 'Multicaixa Express', 'AO', 'AOA', true),
  ('pm_ref', 'bank_reference', 'Referência Bancária ATM', 'AO', 'AOA', true),
  ('pm_lnk', 'payment_link', 'Link de Pagamento', 'AO', 'AOA', true)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "payment_providers" ("id", "code", "display_name", "supports_split", "supports_refunds", "active")
VALUES
  ('prov_momenu', 'momenu', 'Fornecedor Principal AO', true, false, true),
  ('prov_sandbox', 'sandbox_internal', 'PAGUEI! Sandbox', true, true, true)
ON CONFLICT ("code") DO NOTHING;
