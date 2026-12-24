-- VidBuilder Slice 9: per-account onboarding (first-run guide) state.
-- One nullable JSONB column on the existing user row: NULL = the account
-- has never synced guide state (signed-out progress lives in the
-- browser's localStorage and merges in on sign-in). The shape is the
-- versioned OnboardingState in lib/onboarding/logic.ts; the service
-- layer validates and merges it, so no per-field columns are needed and
-- existing rows are untouched. Apply BEFORE deploying code that writes
-- it (npm run db:migrate); reads tolerate the column being absent
-- (SELECT * simply yields no value), writes fail until it exists.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS onboarding_state JSONB
  CHECK (onboarding_state IS NULL OR jsonb_typeof(onboarding_state) = 'object');
