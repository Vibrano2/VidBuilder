import pg from "pg";
import type { AdminActionRow, AdminSubscriptionRow, AdminUserRow, AnalyticsDailyRow, AnalyticsRange, AnalyticsSnapshot, AnalyticsWindowCounts, BillingCustomerRow, CloudProject, ExportRecord, MediaAsset, OtpCode, PaymentEventRow, ScheduledPostRow, Session, Store, SubscriptionRow, User, Workspace, WorkspaceInvite, WorkspaceMember, WorkspaceMemberWithEmail, WorkspaceRole, YoutubeConnection } from "./store";

/** Postgres store (Neon-compatible) with raw SQL. One pooled client per process. */
let pool: pg.Pool | null = null;
export function getPool(databaseUrl: string): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: /sslmode=require|neon\.tech/.test(databaseUrl) ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
  }
  return pool;
}

type Row = Record<string, unknown>;
const d = (v: unknown): Date => (v instanceof Date ? v : new Date(v as string));
const dn = (v: unknown): Date | null => (v ? d(v) : null);

function toUser(r: Row): User {
  return {
    id: r.id as string, email: r.email as string,
    role: r.role === "admin" ? "admin" : "user",
    suspended: Boolean(r.suspended), suspendReason: (r.suspend_reason as string) ?? null,
    onboardingState: r.onboarding_state ?? null,
    createdAt: d(r.created_at), lastLoginAt: dn(r.last_login_at),
  };
}
function toProject(r: Row): CloudProject {
  return {
    id: r.id as string, ownerId: r.owner_id as string,
    workspaceId: (r.workspace_id as string) ?? null, title: r.title as string,
    template: r.template as string, data: r.data,
    createdAt: d(r.created_at), updatedAt: d(r.updated_at),
  };
}
function toMedia(r: Row): MediaAsset {
  return {
    id: r.id as string, ownerId: r.owner_id as string,
    workspaceId: (r.workspace_id as string) ?? null,
    projectId: (r.project_id as string) ?? null,
    kind: r.kind as MediaAsset["kind"], source: r.source as MediaAsset["source"],
    storageKey: (r.storage_key as string) ?? null,
    externalUrl: (r.external_url as string) ?? null,
    mime: (r.mime as string) ?? "", sizeBytes: Number(r.size_bytes ?? 0),
    licence: (r.licence as Record<string, unknown>) ?? {},
    createdAt: d(r.created_at),
  };
}

function toScheduledPost(r: Row): ScheduledPostRow {
  return {
    id: r.id as string, ownerId: r.owner_id as string,
    workspaceId: (r.workspace_id as string) ?? null,
    projectId: (r.project_id as string) ?? null,
    localProjectId: (r.local_project_id as string) ?? null,
    projectTitle: r.project_title as string,
    platform: r.platform as ScheduledPostRow["platform"],
    scheduledAt: d(r.scheduled_at), timezone: r.timezone as string,
    status: r.status as ScheduledPostRow["status"],
    title: r.title as string, caption: r.caption as string,
    hashtags: r.hashtags as string, notes: r.notes as string,
    postedUrl: (r.posted_url as string) ?? null,
    createdAt: d(r.created_at), updatedAt: d(r.updated_at),
  };
}
function toYoutubeConnection(r: Row): YoutubeConnection {
  return {
    userId: r.user_id as string,
    channelId: (r.channel_id as string) ?? null,
    channelTitle: (r.channel_title as string) ?? null,
    accessTokenEnc: r.access_token_enc as string,
    refreshTokenEnc: (r.refresh_token_enc as string) ?? null,
    tokenExpiresAt: dn(r.token_expires_at),
    createdAt: d(r.created_at), updatedAt: d(r.updated_at),
  };
}

function toSubscription(r: Row): SubscriptionRow {
  return {
    id: r.id as string, userId: r.user_id as string,
    provider: r.provider as SubscriptionRow["provider"],
    providerCustomerId: (r.provider_customer_id as string) ?? null,
    providerSubscriptionId: r.provider_subscription_id as string,
    plan: r.plan as SubscriptionRow["plan"],
    status: r.status as SubscriptionRow["status"],
    interval: (r.billing_interval as SubscriptionRow["interval"]) ?? null,
    currentPeriodEnd: dn(r.current_period_end),
    cancelAtPeriodEnd: Boolean(r.cancel_at_period_end),
    metadata: (r.metadata as Record<string, unknown>) ?? {},
    createdAt: d(r.created_at), updatedAt: d(r.updated_at),
  };
}
function toPaymentEvent(r: Row): PaymentEventRow {
  return {
    id: r.id as string, userId: (r.user_id as string) ?? null,
    provider: r.provider as string, eventId: r.event_id as string,
    type: r.type as string, payloadHash: (r.payload_hash as string) ?? "",
    metadata: (r.metadata as Record<string, unknown>) ?? {},
    createdAt: d(r.created_at), processedAt: dn(r.processed_at),
  };
}

function toWorkspace(r: Row): Workspace {
  return {
    id: r.id as string, ownerId: r.owner_id as string, name: r.name as string,
    brandLogoAssetId: (r.brand_logo_asset_id as string) ?? null,
    brandPrimaryColor: (r.brand_primary_color as string) ?? null,
    brandAccentColor: (r.brand_accent_color as string) ?? null,
    defaultCaptionStyle: (r.default_caption_style as string) ?? null,
    defaultTemplate: (r.default_template as string) ?? null,
    createdAt: d(r.created_at), updatedAt: d(r.updated_at),
  };
}
function toMember(r: Row): WorkspaceMember {
  return {
    workspaceId: r.workspace_id as string, userId: r.user_id as string,
    role: r.role as WorkspaceRole, createdAt: d(r.created_at),
  };
}
function toInvite(r: Row): WorkspaceInvite {
  return {
    id: r.id as string, workspaceId: r.workspace_id as string,
    email: r.email as string, role: r.role as WorkspaceInvite["role"],
    tokenHash: r.token_hash as string,
    invitedBy: (r.invited_by as string) ?? null,
    expiresAt: d(r.expires_at), consumedAt: dn(r.consumed_at),
    consumedBy: (r.consumed_by as string) ?? null,
    revokedAt: dn(r.revoked_at), createdAt: d(r.created_at),
  };
}

export class PgStore implements Store {
  constructor(private db: pg.Pool) {}
  private async one<T>(sql: string, params: unknown[], map: (r: Row) => T): Promise<T | null> {
    const { rows } = await this.db.query(sql, params as never[]);
    return rows.length ? map(rows[0] as Row) : null;
  }
  private async many<T>(sql: string, params: unknown[], map: (r: Row) => T): Promise<T[]> {
    const { rows } = await this.db.query(sql, params as never[]);
    return rows.map((r) => map(r as Row));
  }

  getUserByEmail(email: string) { return this.one("SELECT * FROM users WHERE email=$1", [email], toUser); }
  getUserById(id: string) { return this.one("SELECT * FROM users WHERE id=$1", [id], toUser); }
  async createUser(email: string, role: "user" | "admin") {
    const u = await this.one(
      "INSERT INTO users (email, role) VALUES ($1,$2) ON CONFLICT (email) DO UPDATE SET email=EXCLUDED.email RETURNING *",
      [email, role], toUser);
    return u!;
  }
  async touchLogin(userId: string, now: Date) {
    await this.db.query("UPDATE users SET last_login_at=$2 WHERE id=$1", [userId, now]);
  }
  async setSuspended(userId: string, suspended: boolean, reason: string | null) {
    await this.db.query("UPDATE users SET suspended=$2, suspend_reason=$3 WHERE id=$1",
      [userId, suspended, suspended ? reason : null]);
  }
  async setOnboardingState(userId: string, state: unknown) {
    await this.db.query("UPDATE users SET onboarding_state=$2::jsonb WHERE id=$1",
      [userId, JSON.stringify(state)]);
  }
  listUsersWithCounts(): Promise<AdminUserRow[]> {
    return this.many(
      `SELECT u.*,
         (SELECT count(*) FROM projects p WHERE p.owner_id=u.id) AS project_count,
         (SELECT count(*) FROM exports e WHERE e.owner_id=u.id) AS export_count,
         (SELECT COALESCE(sum(size_bytes),0) FROM media_assets m WHERE m.owner_id=u.id) AS storage_bytes
       FROM users u ORDER BY u.created_at DESC LIMIT 500`, [],
      (r) => ({
        ...toUser(r),
        projectCount: Number(r.project_count), exportCount: Number(r.export_count),
        storageBytes: Number(r.storage_bytes),
      }));
  }
  async createOtp(email: string, codeHash: string, purpose: string, expiresAt: Date, now: Date): Promise<OtpCode> {
    const o = await this.one(
      "INSERT INTO otp_codes (email, code_hash, purpose, expires_at, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [email, codeHash, purpose, expiresAt, now],
      (r): OtpCode => ({
        id: r.id as string, email: r.email as string, codeHash: r.code_hash as string,
        purpose: r.purpose as string, attempts: Number(r.attempts),
        expiresAt: d(r.expires_at), consumedAt: dn(r.consumed_at), createdAt: d(r.created_at),
      }));
    return o!;
  }
  latestOtp(email: string, purpose: string) {
    return this.one(
      "SELECT * FROM otp_codes WHERE email=$1 AND purpose=$2 ORDER BY created_at DESC LIMIT 1",
      [email, purpose],
      (r): OtpCode => ({
        id: r.id as string, email: r.email as string, codeHash: r.code_hash as string,
        purpose: r.purpose as string, attempts: Number(r.attempts),
        expiresAt: d(r.expires_at), consumedAt: dn(r.consumed_at), createdAt: d(r.created_at),
      }));
  }
  async incrementOtpAttempts(id: string) {
    const { rows } = await this.db.query(
      "UPDATE otp_codes SET attempts=attempts+1 WHERE id=$1 RETURNING attempts", [id]);
    return Number(rows[0]?.attempts ?? 0);
  }
  async consumeOtp(id: string, now: Date) {
    await this.db.query("UPDATE otp_codes SET consumed_at=$2 WHERE id=$1", [id, now]);
  }
  async recordOtpRequest(email: string, ip: string, now: Date) {
    await this.db.query("INSERT INTO otp_requests (email, ip, created_at) VALUES ($1,$2,$3)", [email, ip, now]);
  }
  async countOtpRequests(email: string, ip: string, since: Date) {
    const { rows } = await this.db.query(
      `SELECT
         count(*) FILTER (WHERE email=$1) AS by_email,
         count(*) FILTER (WHERE ip=$2 AND $2 <> '') AS by_ip,
         max(created_at) FILTER (WHERE email=$1) AS last_at
       FROM otp_requests WHERE created_at >= $3 AND (email=$1 OR ip=$2)`,
      [email, ip, since]);
    const r = rows[0] as Row;
    return { byEmail: Number(r.by_email), byIp: Number(r.by_ip), lastAt: dn(r.last_at) };
  }
  async createSession(userId: string, tokenHash: string, expiresAt: Date, now: Date): Promise<Session> {
    const s = await this.one(
      "INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES ($1,$2,$3,$4) RETURNING *",
      [userId, tokenHash, expiresAt, now],
      (r): Session => ({
        id: r.id as string, userId: r.user_id as string, tokenHash: r.token_hash as string,
        expiresAt: d(r.expires_at), createdAt: d(r.created_at),
      }));
    return s!;
  }
  getSessionByTokenHash(tokenHash: string) {
    return this.one("SELECT * FROM sessions WHERE token_hash=$1", [tokenHash],
      (r): Session => ({
        id: r.id as string, userId: r.user_id as string, tokenHash: r.token_hash as string,
        expiresAt: d(r.expires_at), createdAt: d(r.created_at),
      }));
  }
  async deleteSessionByTokenHash(tokenHash: string) {
    await this.db.query("DELETE FROM sessions WHERE token_hash=$1", [tokenHash]);
  }
  async deleteUserSessions(userId: string) {
    await this.db.query("DELETE FROM sessions WHERE user_id=$1", [userId]);
  }
  listProjects(ownerId: string) {
    return this.many(
      "SELECT * FROM projects WHERE owner_id=$1 AND workspace_id IS NULL ORDER BY updated_at DESC",
      [ownerId], toProject);
  }
  getProject(ownerId: string, id: string) {
    return this.one(
      "SELECT * FROM projects WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL",
      [id, ownerId], toProject);
  }
  async countProjects(ownerId: string) {
    const { rows } = await this.db.query(
      "SELECT count(*) AS c FROM projects WHERE owner_id=$1 AND workspace_id IS NULL", [ownerId]);
    return Number((rows[0] as Row).c);
  }
  async createProject(ownerId: string, title: string, template: string, data: unknown, now: Date, workspaceId: string | null = null) {
    const p = await this.one(
      "INSERT INTO projects (owner_id, workspace_id, title, template, data, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING *",
      [ownerId, workspaceId, title, template, JSON.stringify(data), now], toProject);
    return p!;
  }
  updateProject(ownerId: string, id: string, title: string, template: string, data: unknown, now: Date) {
    return this.one(
      "UPDATE projects SET title=$3, template=$4, data=$5, updated_at=$6 WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL RETURNING *",
      [id, ownerId, title, template, JSON.stringify(data), now], toProject);
  }
  async deleteProject(ownerId: string, id: string) {
    const res = await this.db.query(
      "DELETE FROM projects WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL", [id, ownerId]);
    return (res.rowCount ?? 0) > 0;
  }
  listWorkspaceProjects(workspaceId: string) {
    return this.many(
      "SELECT * FROM projects WHERE workspace_id=$1 ORDER BY updated_at DESC",
      [workspaceId], toProject);
  }
  getWorkspaceProject(workspaceId: string, id: string) {
    return this.one(
      "SELECT * FROM projects WHERE id=$1 AND workspace_id=$2",
      [id, workspaceId], toProject);
  }
  async countWorkspaceProjects(workspaceId: string) {
    const { rows } = await this.db.query(
      "SELECT count(*) AS c FROM projects WHERE workspace_id=$1", [workspaceId]);
    return Number((rows[0] as Row).c);
  }
  updateWorkspaceProject(workspaceId: string, id: string, title: string, template: string, data: unknown, now: Date) {
    return this.one(
      "UPDATE projects SET title=$3, template=$4, data=$5, updated_at=$6 WHERE id=$1 AND workspace_id=$2 RETURNING *",
      [id, workspaceId, title, template, JSON.stringify(data), now], toProject);
  }
  async deleteWorkspaceProject(workspaceId: string, id: string) {
    const res = await this.db.query(
      "DELETE FROM projects WHERE id=$1 AND workspace_id=$2", [id, workspaceId]);
    return (res.rowCount ?? 0) > 0;
  }
  getProjectById(id: string) {
    return this.one("SELECT * FROM projects WHERE id=$1", [id], toProject);
  }
  async createMediaAsset(a: Omit<MediaAsset, "id" | "createdAt">, now: Date) {
    const m = await this.one(
      `INSERT INTO media_assets (owner_id, workspace_id, project_id, kind, source, storage_key, external_url, mime, size_bytes, licence, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [a.ownerId, a.workspaceId, a.projectId, a.kind, a.source, a.storageKey, a.externalUrl, a.mime, a.sizeBytes, JSON.stringify(a.licence), now],
      toMedia);
    return m!;
  }
  getMediaAsset(ownerId: string, id: string) {
    return this.one(
      "SELECT * FROM media_assets WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL",
      [id, ownerId], toMedia);
  }
  async storageUsedBytes(ownerId: string) {
    const { rows } = await this.db.query(
      "SELECT COALESCE(sum(size_bytes),0) AS s FROM media_assets WHERE owner_id=$1 AND workspace_id IS NULL",
      [ownerId]);
    return Number((rows[0] as Row).s);
  }
  getWorkspaceMediaAsset(workspaceId: string, id: string) {
    return this.one(
      "SELECT * FROM media_assets WHERE id=$1 AND workspace_id=$2",
      [id, workspaceId], toMedia);
  }
  async workspaceStorageUsedBytes(workspaceId: string) {
    const { rows } = await this.db.query(
      "SELECT COALESCE(sum(size_bytes),0) AS s FROM media_assets WHERE workspace_id=$1",
      [workspaceId]);
    return Number((rows[0] as Row).s);
  }
  getMediaAssetById(id: string) {
    return this.one("SELECT * FROM media_assets WHERE id=$1", [id], toMedia);
  }
  async recordExport(ownerId: string, projectId: string | null, format: string, resolution: string, now: Date): Promise<ExportRecord> {
    const e = await this.one(
      "INSERT INTO exports (owner_id, project_id, format, resolution, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [ownerId, projectId, format, resolution, now],
      (r): ExportRecord => ({
        id: r.id as string, ownerId: r.owner_id as string,
        projectId: (r.project_id as string) ?? null, format: r.format as string,
        resolution: r.resolution as string, createdAt: d(r.created_at),
      }));
    return e!;
  }
  async countExportsSince(ownerId: string, since: Date) {
    const { rows } = await this.db.query(
      "SELECT count(*) AS c FROM exports WHERE owner_id=$1 AND created_at >= $2", [ownerId, since]);
    return Number((rows[0] as Row).c);
  }
  listScheduledPosts(ownerId: string) {
    return this.many(
      "SELECT * FROM scheduled_posts WHERE owner_id=$1 AND workspace_id IS NULL ORDER BY scheduled_at ASC",
      [ownerId], toScheduledPost);
  }
  getScheduledPost(ownerId: string, id: string) {
    return this.one(
      "SELECT * FROM scheduled_posts WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL",
      [id, ownerId], toScheduledPost);
  }
  listWorkspaceScheduledPosts(workspaceId: string) {
    return this.many(
      "SELECT * FROM scheduled_posts WHERE workspace_id=$1 ORDER BY scheduled_at ASC",
      [workspaceId], toScheduledPost);
  }
  getWorkspaceScheduledPost(workspaceId: string, id: string) {
    return this.one(
      "SELECT * FROM scheduled_posts WHERE id=$1 AND workspace_id=$2",
      [id, workspaceId], toScheduledPost);
  }
  updateWorkspaceScheduledPost(workspaceId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt">, now: Date) {
    return this.one(
      `UPDATE scheduled_posts SET project_id=$3, local_project_id=$4, project_title=$5, platform=$6,
         scheduled_at=$7, timezone=$8, status=$9, title=$10, caption=$11, hashtags=$12,
         notes=$13, posted_url=$14, updated_at=$15
       WHERE id=$1 AND workspace_id=$2 RETURNING *`,
      [id, workspaceId, input.projectId, input.localProjectId, input.projectTitle, input.platform,
       input.scheduledAt, input.timezone, input.status, input.title, input.caption,
       input.hashtags, input.notes, input.postedUrl, now], toScheduledPost);
  }
  async deleteWorkspaceScheduledPost(workspaceId: string, id: string) {
    const res = await this.db.query(
      "DELETE FROM scheduled_posts WHERE id=$1 AND workspace_id=$2", [id, workspaceId]);
    return (res.rowCount ?? 0) > 0;
  }
  getScheduledPostById(id: string) {
    return this.one("SELECT * FROM scheduled_posts WHERE id=$1", [id], toScheduledPost);
  }
  async createScheduledPost(ownerId: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date) {
    const post = await this.one(
      `INSERT INTO scheduled_posts (owner_id, workspace_id, project_id, local_project_id, project_title, platform,
         scheduled_at, timezone, status, title, caption, hashtags, notes, posted_url, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING *`,
      [ownerId, input.workspaceId, input.projectId, input.localProjectId, input.projectTitle, input.platform,
       input.scheduledAt, input.timezone, input.status, input.title, input.caption,
       input.hashtags, input.notes, input.postedUrl, now], toScheduledPost);
    return post!;
  }
  updateScheduledPost(ownerId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt">, now: Date) {
    return this.one(
      `UPDATE scheduled_posts SET project_id=$3, local_project_id=$4, project_title=$5, platform=$6,
         scheduled_at=$7, timezone=$8, status=$9, title=$10, caption=$11, hashtags=$12,
         notes=$13, posted_url=$14, updated_at=$15
       WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL RETURNING *`,
      [id, ownerId, input.projectId, input.localProjectId, input.projectTitle, input.platform,
       input.scheduledAt, input.timezone, input.status, input.title, input.caption,
       input.hashtags, input.notes, input.postedUrl, now], toScheduledPost);
  }
  async deleteScheduledPost(ownerId: string, id: string) {
    const res = await this.db.query(
      "DELETE FROM scheduled_posts WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL", [id, ownerId]);
    return (res.rowCount ?? 0) > 0;
  }
  getYoutubeConnection(userId: string) {
    return this.one("SELECT * FROM youtube_connections WHERE user_id=$1", [userId], toYoutubeConnection);
  }
  async upsertYoutubeConnection(conn: Omit<YoutubeConnection, "createdAt" | "updatedAt">, now: Date) {
    const saved = await this.one(
      `INSERT INTO youtube_connections (user_id, channel_id, channel_title, access_token_enc,
         refresh_token_enc, token_expires_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7)
       ON CONFLICT (user_id) DO UPDATE SET channel_id=EXCLUDED.channel_id,
         channel_title=EXCLUDED.channel_title, access_token_enc=EXCLUDED.access_token_enc,
         refresh_token_enc=EXCLUDED.refresh_token_enc,
         token_expires_at=EXCLUDED.token_expires_at, updated_at=EXCLUDED.updated_at
       RETURNING *`,
      [conn.userId, conn.channelId, conn.channelTitle, conn.accessTokenEnc,
       conn.refreshTokenEnc, conn.tokenExpiresAt, now], toYoutubeConnection);
    return saved!;
  }
  async deleteYoutubeConnection(userId: string) {
    const res = await this.db.query("DELETE FROM youtube_connections WHERE user_id=$1", [userId]);
    return (res.rowCount ?? 0) > 0;
  }
  // ---- billing ----
  listSubscriptions(userId: string) {
    return this.many(
      "SELECT * FROM subscriptions WHERE user_id=$1 ORDER BY updated_at DESC",
      [userId], toSubscription);
  }
  getSubscriptionByProviderId(provider: string, providerSubscriptionId: string) {
    return this.one(
      "SELECT * FROM subscriptions WHERE provider=$1 AND provider_subscription_id=$2",
      [provider, providerSubscriptionId], toSubscription);
  }
  async upsertSubscription(
    input: Omit<SubscriptionRow, "id" | "createdAt" | "updatedAt">, now: Date,
  ): Promise<SubscriptionRow> {
    const saved = await this.one(
      `INSERT INTO subscriptions (user_id, provider, provider_customer_id,
         provider_subscription_id, plan, status, billing_interval,
         current_period_end, cancel_at_period_end, metadata,
         created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
       ON CONFLICT (provider, provider_subscription_id) DO UPDATE SET
         user_id=EXCLUDED.user_id,
         provider_customer_id=EXCLUDED.provider_customer_id,
         plan=EXCLUDED.plan, status=EXCLUDED.status,
         billing_interval=EXCLUDED.billing_interval,
         current_period_end=EXCLUDED.current_period_end,
         cancel_at_period_end=EXCLUDED.cancel_at_period_end,
         metadata=EXCLUDED.metadata, updated_at=EXCLUDED.updated_at
       RETURNING *`,
      [input.userId, input.provider, input.providerCustomerId,
       input.providerSubscriptionId, input.plan, input.status, input.interval,
       input.currentPeriodEnd, input.cancelAtPeriodEnd,
       JSON.stringify(input.metadata), now], toSubscription);
    return saved!;
  }
  listAllSubscriptions(): Promise<AdminSubscriptionRow[]> {
    return this.many(
      `SELECT s.*, u.email AS user_email FROM subscriptions s
       JOIN users u ON u.id = s.user_id ORDER BY s.updated_at DESC LIMIT 500`,
      [], (r) => ({ ...toSubscription(r), userEmail: r.user_email as string }));
  }
  async recordPaymentEvent(input: Omit<PaymentEventRow, "id" | "createdAt">, now: Date) {
    const inserted = await this.one(
      `INSERT INTO payment_events (user_id, provider, event_id, type,
         payload_hash, metadata, created_at, processed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (provider, event_id) DO NOTHING RETURNING *`,
      [input.userId, input.provider, input.eventId, input.type,
       input.payloadHash, JSON.stringify(input.metadata), now, input.processedAt],
      toPaymentEvent);
    if (inserted) return { inserted: true, event: inserted };
    const existing = await this.one(
      "SELECT * FROM payment_events WHERE provider=$1 AND event_id=$2",
      [input.provider, input.eventId], toPaymentEvent);
    return { inserted: false, event: existing! };
  }
  findPaymentEvent(provider: string, eventId: string) {
    return this.one(
      "SELECT * FROM payment_events WHERE provider=$1 AND event_id=$2",
      [provider, eventId], toPaymentEvent);
  }
  listPaymentEvents(userId: string, limit: number) {
    return this.many(
      "SELECT * FROM payment_events WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2",
      [userId, limit], toPaymentEvent);
  }
  listRecentPaymentEvents(limit: number) {
    return this.many(
      "SELECT * FROM payment_events ORDER BY created_at DESC LIMIT $1",
      [limit], toPaymentEvent);
  }
  getBillingCustomer(userId: string, provider: string) {
    return this.one(
      "SELECT * FROM billing_customers WHERE user_id=$1 AND provider=$2",
      [userId, provider],
      (r): BillingCustomerRow => ({
        userId: r.user_id as string, provider: r.provider as string,
        providerCustomerId: r.provider_customer_id as string,
        email: (r.email as string) ?? "",
        createdAt: d(r.created_at), updatedAt: d(r.updated_at),
      }));
  }
  async upsertBillingCustomer(
    input: Omit<BillingCustomerRow, "createdAt" | "updatedAt">, now: Date,
  ): Promise<BillingCustomerRow> {
    const saved = await this.one(
      `INSERT INTO billing_customers (user_id, provider, provider_customer_id, email, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$5)
       ON CONFLICT (user_id, provider) DO UPDATE SET
         provider_customer_id=EXCLUDED.provider_customer_id,
         email=EXCLUDED.email, updated_at=EXCLUDED.updated_at
       RETURNING *`,
      [input.userId, input.provider, input.providerCustomerId, input.email, now],
      (r): BillingCustomerRow => ({
        userId: r.user_id as string, provider: r.provider as string,
        providerCustomerId: r.provider_customer_id as string,
        email: (r.email as string) ?? "",
        createdAt: d(r.created_at), updatedAt: d(r.updated_at),
      }));
    return saved!;
  }
  async recordAdminAction(input: Omit<AdminActionRow, "id" | "createdAt">, now: Date) {
    const saved = await this.one(
      `INSERT INTO admin_actions (admin_id, action, target_user_id, reason, metadata, created_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [input.adminId, input.action, input.targetUserId, input.reason,
       JSON.stringify(input.metadata), now],
      (r): AdminActionRow => ({
        id: r.id as string, adminId: r.admin_id as string,
        action: r.action as string,
        targetUserId: (r.target_user_id as string) ?? null,
        reason: (r.reason as string) ?? null,
        metadata: (r.metadata as Record<string, unknown>) ?? {},
        createdAt: d(r.created_at),
      }));
    return saved!;
  }
  listAdminActions(limit: number) {
    return this.many(
      "SELECT * FROM admin_actions ORDER BY created_at DESC LIMIT $1",
      [limit],
      (r): AdminActionRow => ({
        id: r.id as string, adminId: r.admin_id as string,
        action: r.action as string,
        targetUserId: (r.target_user_id as string) ?? null,
        reason: (r.reason as string) ?? null,
        metadata: (r.metadata as Record<string, unknown>) ?? {},
        createdAt: d(r.created_at),
      }));
  }
  async countActiveScheduledPosts(ownerId: string) {
    const { rows } = await this.db.query(
      `SELECT count(*) AS c FROM scheduled_posts
       WHERE owner_id=$1 AND workspace_id IS NULL
         AND status IN ('draft','scheduled','ready')`, [ownerId]);
    return Number((rows[0] as Row).c);
  }
  async countActiveWorkspaceScheduledPosts(workspaceId: string) {
    const { rows } = await this.db.query(
      `SELECT count(*) AS c FROM scheduled_posts
       WHERE workspace_id=$1 AND status IN ('draft','scheduled','ready')`,
      [workspaceId]);
    return Number((rows[0] as Row).c);
  }
  // ---- workspaces ----
  async createWorkspace(ownerId: string, name: string, now: Date): Promise<Workspace> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        "INSERT INTO workspaces (owner_id, name, created_at, updated_at) VALUES ($1,$2,$3,$3) RETURNING *",
        [ownerId, name, now]);
      const ws = toWorkspace(rows[0] as Row);
      await client.query(
        "INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES ($1,$2,'owner',$3)",
        [ws.id, ownerId, now]);
      await client.query("COMMIT");
      return ws;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  getWorkspace(id: string) {
    return this.one("SELECT * FROM workspaces WHERE id=$1", [id], toWorkspace);
  }
  listWorkspacesForUser(userId: string) {
    return this.many(
      `SELECT w.*, m.role AS member_role,
         (SELECT count(*) FROM workspace_members x WHERE x.workspace_id=w.id) AS member_count
       FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
       WHERE m.user_id=$1 ORDER BY w.created_at ASC`,
      [userId],
      (r) => ({
        workspace: toWorkspace(r),
        role: r.member_role as WorkspaceRole,
        memberCount: Number(r.member_count),
      }));
  }
  async countOwnedWorkspaces(ownerId: string) {
    const { rows } = await this.db.query(
      "SELECT count(*) AS c FROM workspaces WHERE owner_id=$1", [ownerId]);
    return Number((rows[0] as Row).c);
  }
  async updateWorkspace(
    id: string,
    patch: Partial<Pick<Workspace, "name" | "brandLogoAssetId" | "brandPrimaryColor"
      | "brandAccentColor" | "defaultCaptionStyle" | "defaultTemplate">>,
    now: Date,
  ): Promise<Workspace | null> {
    const cols: [keyof typeof patch, string][] = [
      ["name", "name"], ["brandLogoAssetId", "brand_logo_asset_id"],
      ["brandPrimaryColor", "brand_primary_color"],
      ["brandAccentColor", "brand_accent_color"],
      ["defaultCaptionStyle", "default_caption_style"],
      ["defaultTemplate", "default_template"],
    ];
    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const [key, col] of cols) {
      if (key in patch) { params.push(patch[key] ?? null); sets.push(`${col}=$${params.length}`); }
    }
    params.push(now);
    sets.push(`updated_at=$${params.length}`);
    return this.one(
      `UPDATE workspaces SET ${sets.join(", ")} WHERE id=$1 RETURNING *`,
      params, toWorkspace);
  }
  getMembership(workspaceId: string, userId: string) {
    return this.one(
      "SELECT * FROM workspace_members WHERE workspace_id=$1 AND user_id=$2",
      [workspaceId, userId], toMember);
  }
  listMembers(workspaceId: string): Promise<WorkspaceMemberWithEmail[]> {
    return this.many(
      `SELECT m.*, u.email AS email FROM workspace_members m
       JOIN users u ON u.id=m.user_id
       WHERE m.workspace_id=$1 ORDER BY m.created_at ASC`,
      [workspaceId],
      (r) => ({ ...toMember(r), email: r.email as string }));
  }
  async addMember(workspaceId: string, userId: string, role: WorkspaceRole, now: Date) {
    const m = await this.one(
      "INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES ($1,$2,$3,$4) RETURNING *",
      [workspaceId, userId, role, now], toMember);
    return m!;
  }
  async setMemberRole(workspaceId: string, userId: string, role: WorkspaceRole) {
    const res = await this.db.query(
      "UPDATE workspace_members SET role=$3 WHERE workspace_id=$1 AND user_id=$2",
      [workspaceId, userId, role]);
    return (res.rowCount ?? 0) > 0;
  }
  async removeMember(workspaceId: string, userId: string) {
    const res = await this.db.query(
      "DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2",
      [workspaceId, userId]);
    return (res.rowCount ?? 0) > 0;
  }
  async transferWorkspaceOwnership(
    workspaceId: string, fromUserId: string, toUserId: string, now: Date,
  ): Promise<boolean> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      // Demote first so the one-owner unique index never sees two owners.
      const demoted = await client.query(
        "UPDATE workspace_members SET role='editor' WHERE workspace_id=$1 AND user_id=$2 AND role='owner'",
        [workspaceId, fromUserId]);
      if ((demoted.rowCount ?? 0) === 0) {
        await client.query("ROLLBACK");
        return false;
      }
      const promoted = await client.query(
        "UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND user_id=$2",
        [workspaceId, toUserId]);
      if ((promoted.rowCount ?? 0) === 0) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        "UPDATE workspaces SET owner_id=$2, updated_at=$3 WHERE id=$1",
        [workspaceId, toUserId, now]);
      await client.query("COMMIT");
      return true;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  async createWorkspaceInvite(
    input: Omit<WorkspaceInvite, "id" | "consumedAt" | "consumedBy" | "revokedAt" | "createdAt">,
    now: Date,
  ): Promise<WorkspaceInvite> {
    const invite = await this.one(
      `INSERT INTO workspace_invites (workspace_id, email, role, token_hash, invited_by, expires_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [input.workspaceId, input.email, input.role, input.tokenHash,
       input.invitedBy, input.expiresAt, now], toInvite);
    return invite!;
  }
  getWorkspaceInviteByTokenHash(tokenHash: string) {
    return this.one(
      "SELECT * FROM workspace_invites WHERE token_hash=$1", [tokenHash], toInvite);
  }
  listPendingWorkspaceInvites(workspaceId: string, now: Date) {
    return this.many(
      `SELECT * FROM workspace_invites
       WHERE workspace_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL
         AND expires_at > $2
       ORDER BY created_at DESC`,
      [workspaceId, now], toInvite);
  }
  async revokeWorkspaceInvite(workspaceId: string, inviteId: string, now: Date) {
    const res = await this.db.query(
      `UPDATE workspace_invites SET revoked_at=$3
       WHERE id=$1 AND workspace_id=$2 AND consumed_at IS NULL AND revoked_at IS NULL`,
      [inviteId, workspaceId, now]);
    return (res.rowCount ?? 0) > 0;
  }
  async consumeWorkspaceInvite(inviteId: string, userId: string, now: Date) {
    const res = await this.db.query(
      `UPDATE workspace_invites SET consumed_at=$3, consumed_by=$2
       WHERE id=$1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > $3`,
      [inviteId, userId, now]);
    return (res.rowCount ?? 0) > 0;
  }
  // ---- admin analytics ----
  // Aggregate counts over the real tables only. Windows are half-open
  // [start, end) in UTC; a NULL start means all time up to end.
  async analyticsSnapshot(range: AnalyticsRange): Promise<AnalyticsSnapshot> {
    const windowCounts = async (
      start: Date | null, end: Date,
    ): Promise<AnalyticsWindowCounts> => {
      const { rows } = await this.db.query(
        `SELECT
           (SELECT count(*) FROM users
             WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2) AS signups,
           (SELECT count(*) FROM projects
             WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2) AS projects,
           (SELECT count(*) FROM exports
             WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2) AS exports,
           (SELECT count(*) FROM scheduled_posts
             WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2) AS scheduled_posts,
           (SELECT count(*) FROM subscriptions
             WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2) AS subscriptions,
           (SELECT count(*) FROM workspaces
             WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2) AS workspaces`,
        [start, end]);
      const r = rows[0] as Row;
      return {
        signups: Number(r.signups), projects: Number(r.projects),
        exports: Number(r.exports), scheduledPosts: Number(r.scheduled_posts),
        subscriptions: Number(r.subscriptions), workspaces: Number(r.workspaces),
      };
    };
    const groupCounts = async (sql: string): Promise<Record<string, number>> => {
      const { rows } = await this.db.query(sql);
      const out: Record<string, number> = {};
      for (const row of rows as Row[]) out[row.k as string] = Number(row.c);
      return out;
    };
    const dailyFor = async (table: string) => {
      // `table` is only ever one of the four literals below.
      const { rows } = await this.db.query(
        `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
                count(*) AS c
         FROM ${table}
         WHERE ($1::timestamptz IS NULL OR created_at >= $1) AND created_at < $2
         GROUP BY day ORDER BY day`,
        [range.start, range.end]);
      return rows as Row[];
    };
    const [
      totalsRes, current, previous,
      dailyUsers, dailyProjects, dailyExports, dailyScheduled,
      scheduledByStatus, scheduledByPlatform,
      subscriptionsByPlan, subscriptionsByInterval,
      subscriptionsByStatus, subscriptionsByProvider,
      workspaceMembersByRole, subsRes, earliestRes,
    ] = await Promise.all([
      this.db.query(
        `SELECT
           (SELECT count(*) FROM users) AS users,
           (SELECT count(*) FROM users WHERE suspended) AS suspended_users,
           (SELECT count(*) FROM projects) AS projects,
           (SELECT count(*) FROM projects WHERE workspace_id IS NULL) AS personal_projects,
           (SELECT count(*) FROM projects WHERE workspace_id IS NOT NULL) AS workspace_projects,
           (SELECT count(*) FROM exports) AS exports,
           (SELECT count(*) FROM scheduled_posts) AS scheduled_posts,
           (SELECT count(*) FROM subscriptions) AS subscriptions,
           (SELECT count(*) FROM workspaces) AS workspaces,
           (SELECT count(*) FROM workspace_members) AS workspace_seats,
           (SELECT count(DISTINCT user_id) FROM workspace_members) AS distinct_members`),
      windowCounts(range.start, range.end),
      range.previousStart && range.previousEnd
        ? windowCounts(range.previousStart, range.previousEnd)
        : Promise.resolve(null),
      dailyFor("users"), dailyFor("projects"),
      dailyFor("exports"), dailyFor("scheduled_posts"),
      groupCounts("SELECT status AS k, count(*) AS c FROM scheduled_posts GROUP BY status"),
      groupCounts("SELECT platform AS k, count(*) AS c FROM scheduled_posts GROUP BY platform"),
      groupCounts("SELECT plan AS k, count(*) AS c FROM subscriptions GROUP BY plan"),
      groupCounts(
        "SELECT COALESCE(billing_interval, 'none') AS k, count(*) AS c FROM subscriptions GROUP BY 1"),
      groupCounts("SELECT status AS k, count(*) AS c FROM subscriptions GROUP BY status"),
      groupCounts("SELECT provider AS k, count(*) AS c FROM subscriptions GROUP BY provider"),
      groupCounts("SELECT role AS k, count(*) AS c FROM workspace_members GROUP BY role"),
      this.db.query(
        `SELECT user_id, provider, plan, status, billing_interval,
                current_period_end, cancel_at_period_end
         FROM subscriptions`),
      this.db.query(
        `SELECT min(created_at) AS earliest FROM (
           SELECT min(created_at) AS created_at FROM users
           UNION ALL SELECT min(created_at) FROM projects
           UNION ALL SELECT min(created_at) FROM exports
           UNION ALL SELECT min(created_at) FROM scheduled_posts
           UNION ALL SELECT min(created_at) FROM subscriptions
           UNION ALL SELECT min(created_at) FROM workspaces
         ) mins`),
    ]);
    const t = totalsRes.rows[0] as Row;
    const dailyMap = new Map<string, AnalyticsDailyRow>();
    const mergeDaily = (
      rows: Row[], field: "signups" | "projects" | "exports" | "scheduledPosts",
    ) => {
      for (const r of rows) {
        const date = r.day as string;
        const row = dailyMap.get(date)
          ?? { date, signups: 0, projects: 0, exports: 0, scheduledPosts: 0 };
        row[field] = Number(r.c);
        dailyMap.set(date, row);
      }
    };
    mergeDaily(dailyUsers, "signups");
    mergeDaily(dailyProjects, "projects");
    mergeDaily(dailyExports, "exports");
    mergeDaily(dailyScheduled, "scheduledPosts");
    return {
      totals: {
        users: Number(t.users), suspendedUsers: Number(t.suspended_users),
        projects: Number(t.projects),
        personalProjects: Number(t.personal_projects),
        workspaceProjects: Number(t.workspace_projects),
        exports: Number(t.exports), scheduledPosts: Number(t.scheduled_posts),
        subscriptions: Number(t.subscriptions), workspaces: Number(t.workspaces),
        workspaceSeats: Number(t.workspace_seats),
        distinctWorkspaceMembers: Number(t.distinct_members),
      },
      current, previous,
      daily: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      earliestActivityAt: dn((earliestRes.rows[0] as Row).earliest),
      scheduledByStatus, scheduledByPlatform,
      subscriptionsByPlan, subscriptionsByInterval,
      subscriptionsByStatus, subscriptionsByProvider,
      workspaceMembersByRole,
      subscriptions: (subsRes.rows as Row[]).map((r) => ({
        userId: r.user_id as string,
        provider: r.provider as AnalyticsSnapshot["subscriptions"][number]["provider"],
        plan: r.plan as AnalyticsSnapshot["subscriptions"][number]["plan"],
        status: r.status as AnalyticsSnapshot["subscriptions"][number]["status"],
        interval: (r.billing_interval as AnalyticsSnapshot["subscriptions"][number]["interval"]) ?? null,
        currentPeriodEnd: dn(r.current_period_end),
        cancelAtPeriodEnd: Boolean(r.cancel_at_period_end),
      })),
    };
  }
}
