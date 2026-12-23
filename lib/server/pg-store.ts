import pg from "pg";
import type { AdminActionRow, AdminSubscriptionRow, AdminUserRow, BillingCustomerRow, CloudProject, ExportRecord, MediaAsset, OtpCode, PaymentEventRow, ScheduledPostRow, Session, Store, SubscriptionRow, User, YoutubeConnection } from "./store";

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
    createdAt: d(r.created_at), lastLoginAt: dn(r.last_login_at),
  };
}
function toProject(r: Row): CloudProject {
  return {
    id: r.id as string, ownerId: r.owner_id as string, title: r.title as string,
    template: r.template as string, data: r.data,
    createdAt: d(r.created_at), updatedAt: d(r.updated_at),
  };
}
function toMedia(r: Row): MediaAsset {
  return {
    id: r.id as string, ownerId: r.owner_id as string,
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
    return this.many("SELECT * FROM projects WHERE owner_id=$1 ORDER BY updated_at DESC", [ownerId], toProject);
  }
  getProject(ownerId: string, id: string) {
    return this.one("SELECT * FROM projects WHERE id=$1 AND owner_id=$2", [id, ownerId], toProject);
  }
  async countProjects(ownerId: string) {
    const { rows } = await this.db.query("SELECT count(*) AS c FROM projects WHERE owner_id=$1", [ownerId]);
    return Number((rows[0] as Row).c);
  }
  async createProject(ownerId: string, title: string, template: string, data: unknown, now: Date) {
    const p = await this.one(
      "INSERT INTO projects (owner_id, title, template, data, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$5) RETURNING *",
      [ownerId, title, template, JSON.stringify(data), now], toProject);
    return p!;
  }
  updateProject(ownerId: string, id: string, title: string, template: string, data: unknown, now: Date) {
    return this.one(
      "UPDATE projects SET title=$3, template=$4, data=$5, updated_at=$6 WHERE id=$1 AND owner_id=$2 RETURNING *",
      [id, ownerId, title, template, JSON.stringify(data), now], toProject);
  }
  async deleteProject(ownerId: string, id: string) {
    const res = await this.db.query("DELETE FROM projects WHERE id=$1 AND owner_id=$2", [id, ownerId]);
    return (res.rowCount ?? 0) > 0;
  }
  async createMediaAsset(a: Omit<MediaAsset, "id" | "createdAt">, now: Date) {
    const m = await this.one(
      `INSERT INTO media_assets (owner_id, project_id, kind, source, storage_key, external_url, mime, size_bytes, licence, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [a.ownerId, a.projectId, a.kind, a.source, a.storageKey, a.externalUrl, a.mime, a.sizeBytes, JSON.stringify(a.licence), now],
      toMedia);
    return m!;
  }
  getMediaAsset(ownerId: string, id: string) {
    return this.one("SELECT * FROM media_assets WHERE id=$1 AND owner_id=$2", [id, ownerId], toMedia);
  }
  async storageUsedBytes(ownerId: string) {
    const { rows } = await this.db.query(
      "SELECT COALESCE(sum(size_bytes),0) AS s FROM media_assets WHERE owner_id=$1", [ownerId]);
    return Number((rows[0] as Row).s);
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
    return this.many("SELECT * FROM scheduled_posts WHERE owner_id=$1 ORDER BY scheduled_at ASC", [ownerId], toScheduledPost);
  }
  getScheduledPost(ownerId: string, id: string) {
    return this.one("SELECT * FROM scheduled_posts WHERE id=$1 AND owner_id=$2", [id, ownerId], toScheduledPost);
  }
  async createScheduledPost(ownerId: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date) {
    const post = await this.one(
      `INSERT INTO scheduled_posts (owner_id, project_id, local_project_id, project_title, platform,
         scheduled_at, timezone, status, title, caption, hashtags, notes, posted_url, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) RETURNING *`,
      [ownerId, input.projectId, input.localProjectId, input.projectTitle, input.platform,
       input.scheduledAt, input.timezone, input.status, input.title, input.caption,
       input.hashtags, input.notes, input.postedUrl, now], toScheduledPost);
    return post!;
  }
  updateScheduledPost(ownerId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date) {
    return this.one(
      `UPDATE scheduled_posts SET project_id=$3, local_project_id=$4, project_title=$5, platform=$6,
         scheduled_at=$7, timezone=$8, status=$9, title=$10, caption=$11, hashtags=$12,
         notes=$13, posted_url=$14, updated_at=$15
       WHERE id=$1 AND owner_id=$2 RETURNING *`,
      [id, ownerId, input.projectId, input.localProjectId, input.projectTitle, input.platform,
       input.scheduledAt, input.timezone, input.status, input.title, input.caption,
       input.hashtags, input.notes, input.postedUrl, now], toScheduledPost);
  }
  async deleteScheduledPost(ownerId: string, id: string) {
    const res = await this.db.query("DELETE FROM scheduled_posts WHERE id=$1 AND owner_id=$2", [id, ownerId]);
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
         provider_subscription_id, plan, status, current_period_end,
         cancel_at_period_end, metadata, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
       ON CONFLICT (provider, provider_subscription_id) DO UPDATE SET
         user_id=EXCLUDED.user_id,
         provider_customer_id=EXCLUDED.provider_customer_id,
         plan=EXCLUDED.plan, status=EXCLUDED.status,
         current_period_end=EXCLUDED.current_period_end,
         cancel_at_period_end=EXCLUDED.cancel_at_period_end,
         metadata=EXCLUDED.metadata, updated_at=EXCLUDED.updated_at
       RETURNING *`,
      [input.userId, input.provider, input.providerCustomerId,
       input.providerSubscriptionId, input.plan, input.status,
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
       WHERE owner_id=$1 AND status IN ('draft','scheduled','ready')`, [ownerId]);
    return Number((rows[0] as Row).c);
  }
}
