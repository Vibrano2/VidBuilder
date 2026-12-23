-- VidBuilder Phase 4: scheduling planner + optional YouTube connection.
-- scheduled_posts is a planner queue: nothing posts automatically except a
-- YouTube upload the user starts (publishAt). No TikTok/Instagram posting.
CREATE TABLE IF NOT EXISTS scheduled_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  local_project_id TEXT,
  project_title TEXT NOT NULL DEFAULT 'Untitled short',
  platform TEXT NOT NULL CHECK (platform IN ('tiktok', 'youtube', 'instagram')),
  scheduled_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'ready', 'posted', 'failed', 'cancelled')),
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  posted_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scheduled_posts_owner_idx
  ON scheduled_posts (owner_id, scheduled_at);

-- YouTube OAuth connection (one per user). Tokens are AES-256-GCM encrypted
-- with TOKEN_ENCRYPTION_KEY before storage — never plaintext.
CREATE TABLE IF NOT EXISTS youtube_connections (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT,
  channel_title TEXT,
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT,
  token_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
