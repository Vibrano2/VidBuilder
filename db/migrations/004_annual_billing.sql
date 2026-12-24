-- VidBuilder Slice 5: annual billing.
-- Adds the billing interval to subscriptions so monthly vs annual is a
-- first-class, queryable field (entitlement period, admin MRR estimate,
-- plan/interval changes) instead of living only in provider metadata.
-- Existing provider subscriptions are monthly (annual did not exist);
-- admin grants keep NULL (they have no billing period).
-- Apply BEFORE deploying code that reads/writes this column
-- (npm run db:migrate) — the app always sets it on upsert.
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS billing_interval TEXT
    CHECK (billing_interval IN ('monthly', 'annual'));

UPDATE subscriptions
SET billing_interval = 'monthly'
WHERE billing_interval IS NULL AND provider <> 'admin';
