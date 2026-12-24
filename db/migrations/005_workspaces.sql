-- VidBuilder Slice 6: team workspaces.
-- A workspace is a shared scope for cloud projects, media and scheduled
-- posts with owner/editor/viewer membership. workspace_id is NULLABLE on
-- the existing resource tables: NULL = the owner's personal scope, which
-- is exactly the pre-workspace behaviour, so existing rows are untouched
-- and need no backfill. A non-null workspace_id means the row belongs to
-- that workspace (owner_id records who created it); access is then
-- governed by workspace_members, not by owner_id.
-- Apply BEFORE deploying code that reads/writes these tables/columns
-- (npm run db:migrate).

CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Team workspace',
  -- Brand kit. The logo is a media_assets row scoped to this workspace
  -- (so every member can download it); the FK is added below, after
  -- media_assets gains workspace_id. Colours are #rrggbb hex.
  brand_logo_asset_id UUID,
  brand_primary_color TEXT
    CHECK (brand_primary_color IS NULL OR brand_primary_color ~ '^#[0-9a-fA-F]{6}$'),
  brand_accent_color TEXT
    CHECK (brand_accent_color IS NULL OR brand_accent_color ~ '^#[0-9a-fA-F]{6}$'),
  default_caption_style TEXT
    CHECK (default_caption_style IS NULL OR default_caption_style IN
      ('classic', 'bold-pop', 'karaoke', 'highlight-box', 'minimal')),
  default_template TEXT
    CHECK (default_template IS NULL OR default_template IN
      ('faceless-story', 'facts-quotes', 'product-promo', 'news-flash',
       'quote-card', 'listicle', 'tutorial')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspaces_owner_idx ON workspaces (owner_id);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user_idx
  ON workspace_members (user_id);
-- Exactly one owner per workspace, enforced by the database as well as
-- the service layer (owner transfer swaps roles in one transaction).
CREATE UNIQUE INDEX IF NOT EXISTS workspace_members_one_owner_idx
  ON workspace_members (workspace_id) WHERE role = 'owner';

-- Invites: only the sha256 of the token is stored (same pattern as
-- sessions/OTP codes). Single-use (consumed_at), revocable
-- (revoked_at), expiring (expires_at), bound to one email address.
-- Owners are never invited — ownership moves by transfer to a member.
CREATE TABLE IF NOT EXISTS workspace_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  consumed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_invites_workspace_idx
  ON workspace_invites (workspace_id, created_at DESC);

-- Workspace scoping for shared resources. NULL = personal (unchanged).
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS workspace_id UUID
    REFERENCES workspaces(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS projects_workspace_idx
  ON projects (workspace_id, updated_at DESC);

ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS workspace_id UUID
    REFERENCES workspaces(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS media_assets_workspace_idx
  ON media_assets (workspace_id, created_at DESC);

ALTER TABLE scheduled_posts
  ADD COLUMN IF NOT EXISTS workspace_id UUID
    REFERENCES workspaces(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS scheduled_posts_workspace_idx
  ON scheduled_posts (workspace_id, scheduled_at);

-- Brand logo points at a workspace media asset; deleting the asset
-- clears the logo instead of breaking the workspace.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_brand_logo_fk'
  ) THEN
    ALTER TABLE workspaces
      ADD CONSTRAINT workspaces_brand_logo_fk
      FOREIGN KEY (brand_logo_asset_id)
      REFERENCES media_assets(id) ON DELETE SET NULL;
  END IF;
END $$;
