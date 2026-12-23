-- VidBuilder Phase 5: monetization (plans, subscriptions, payment events).
-- Hosted checkout only (Paystack / Stripe): no card data ever reaches this
-- database. Prices/plan codes live in env config, not here. An admin plan
-- grant is a subscriptions row with provider='admin'.
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('paystack', 'stripe', 'admin')),
  provider_customer_id TEXT,
  provider_subscription_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('free', 'creator', 'pro')),
  status TEXT NOT NULL DEFAULT 'incomplete'
    CHECK (status IN ('active', 'trialing', 'past_due', 'cancelled',
                      'expired', 'unpaid', 'incomplete')),
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);
CREATE INDEX IF NOT EXISTS subscriptions_user_idx
  ON subscriptions (user_id, updated_at DESC);

-- Webhook idempotency + payment history. event_id is the provider's event
-- id (Stripe) or a deterministic key (Paystack). Only a payload hash and
-- small metadata are stored — never full payloads, never card data.
CREATE TABLE IF NOT EXISTS payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload_hash TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, event_id)
);
CREATE INDEX IF NOT EXISTS payment_events_user_idx
  ON payment_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_events_recent_idx
  ON payment_events (created_at DESC);

CREATE TABLE IF NOT EXISTS billing_customers (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_customer_id TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider)
);

-- Audit trail for admin billing actions (grant/revoke plan, with reason).
CREATE TABLE IF NOT EXISTS admin_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_actions_recent_idx
  ON admin_actions (created_at DESC);
