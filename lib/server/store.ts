import type { PlanId, SubscriptionStatus } from "@/lib/billing/plans";

/** Repository abstraction. Production: PgStore (raw SQL via pg).
 * Tests: MemoryStore with identical semantics. All project/media/export
 * queries are owner-scoped — there is no unscoped fetch-by-id path. */

export interface User {
  id: string;
  email: string;
  role: "user" | "admin";
  suspended: boolean;
  suspendReason: string | null;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export interface OtpCode {
  id: string;
  email: string;
  codeHash: string;
  purpose: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface Session {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface CloudProject {
  id: string;
  ownerId: string;
  title: string;
  template: string;
  data: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface MediaAsset {
  id: string;
  ownerId: string;
  projectId: string | null;
  kind: "image" | "video" | "audio";
  source: "upload" | "pexels";
  storageKey: string | null;
  externalUrl: string | null;
  mime: string;
  sizeBytes: number;
  licence: Record<string, unknown>;
  createdAt: Date;
}

export interface ExportRecord {
  id: string;
  ownerId: string;
  projectId: string | null;
  format: string;
  resolution: string;
  createdAt: Date;
}

export interface ScheduledPostRow {
  id: string;
  ownerId: string;
  projectId: string | null;
  localProjectId: string | null;
  projectTitle: string;
  platform: "tiktok" | "youtube" | "instagram";
  scheduledAt: Date;
  timezone: string;
  status: "draft" | "scheduled" | "ready" | "posted" | "failed" | "cancelled";
  title: string;
  caption: string;
  hashtags: string;
  notes: string;
  postedUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface YoutubeConnection {
  userId: string;
  channelId: string | null;
  channelTitle: string | null;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  tokenExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type BillingProvider = "paystack" | "stripe" | "admin";

export interface SubscriptionRow {
  id: string;
  userId: string;
  provider: BillingProvider;
  providerCustomerId: string | null;
  providerSubscriptionId: string;
  plan: PlanId;
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** Provider extras (e.g. Paystack email_token, Stripe item id). No secrets
   * beyond provider-issued management tokens; never card data. */
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentEventRow {
  id: string;
  userId: string | null;
  provider: string;
  eventId: string;
  type: string;
  /** sha256 of the raw webhook body (audit without storing full payloads). */
  payloadHash: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  processedAt: Date | null;
}

export interface BillingCustomerRow {
  userId: string;
  provider: string;
  providerCustomerId: string;
  email: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminActionRow {
  id: string;
  adminId: string;
  action: string;
  targetUserId: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface AdminSubscriptionRow extends SubscriptionRow {
  userEmail: string;
}

export interface AdminUserRow extends User {
  projectCount: number;
  exportCount: number;
  storageBytes: number;
}

export interface Store {
  // users
  getUserByEmail(email: string): Promise<User | null>;
  getUserById(id: string): Promise<User | null>;
  createUser(email: string, role: "user" | "admin"): Promise<User>;
  touchLogin(userId: string, now: Date): Promise<void>;
  setSuspended(userId: string, suspended: boolean, reason: string | null): Promise<void>;
  listUsersWithCounts(): Promise<AdminUserRow[]>;
  // otp
  createOtp(email: string, codeHash: string, purpose: string, expiresAt: Date, now: Date): Promise<OtpCode>;
  latestOtp(email: string, purpose: string): Promise<OtpCode | null>;
  incrementOtpAttempts(id: string): Promise<number>;
  consumeOtp(id: string, now: Date): Promise<void>;
  recordOtpRequest(email: string, ip: string, now: Date): Promise<void>;
  countOtpRequests(email: string, ip: string, since: Date): Promise<{ byEmail: number; byIp: number; lastAt: Date | null }>;
  // sessions
  createSession(userId: string, tokenHash: string, expiresAt: Date, now: Date): Promise<Session>;
  getSessionByTokenHash(tokenHash: string): Promise<Session | null>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;
  // projects (owner-scoped)
  listProjects(ownerId: string): Promise<CloudProject[]>;
  getProject(ownerId: string, id: string): Promise<CloudProject | null>;
  countProjects(ownerId: string): Promise<number>;
  createProject(ownerId: string, title: string, template: string, data: unknown, now: Date): Promise<CloudProject>;
  updateProject(ownerId: string, id: string, title: string, template: string, data: unknown, now: Date): Promise<CloudProject | null>;
  deleteProject(ownerId: string, id: string): Promise<boolean>;
  // media (owner-scoped)
  createMediaAsset(a: Omit<MediaAsset, "id" | "createdAt">, now: Date): Promise<MediaAsset>;
  getMediaAsset(ownerId: string, id: string): Promise<MediaAsset | null>;
  storageUsedBytes(ownerId: string): Promise<number>;
  // exports / usage
  recordExport(ownerId: string, projectId: string | null, format: string, resolution: string, now: Date): Promise<ExportRecord>;
  countExportsSince(ownerId: string, since: Date): Promise<number>;
  // scheduled posts (owner-scoped)
  listScheduledPosts(ownerId: string): Promise<ScheduledPostRow[]>;
  getScheduledPost(ownerId: string, id: string): Promise<ScheduledPostRow | null>;
  createScheduledPost(ownerId: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date): Promise<ScheduledPostRow>;
  updateScheduledPost(ownerId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date): Promise<ScheduledPostRow | null>;
  deleteScheduledPost(ownerId: string, id: string): Promise<boolean>;
  // youtube connection (tokens already encrypted by caller)
  getYoutubeConnection(userId: string): Promise<YoutubeConnection | null>;
  upsertYoutubeConnection(conn: Omit<YoutubeConnection, "createdAt" | "updatedAt">, now: Date): Promise<YoutubeConnection>;
  deleteYoutubeConnection(userId: string): Promise<boolean>;
  // billing (Phase 5; subscriptions owner-scoped, events deduped)
  listSubscriptions(userId: string): Promise<SubscriptionRow[]>;
  getSubscriptionByProviderId(provider: string, providerSubscriptionId: string): Promise<SubscriptionRow | null>;
  upsertSubscription(
    input: Omit<SubscriptionRow, "id" | "createdAt" | "updatedAt">, now: Date,
  ): Promise<SubscriptionRow>;
  listAllSubscriptions(): Promise<AdminSubscriptionRow[]>;
  /** Insert a webhook event; returns false when (provider,event_id) was
   * already recorded (replay — caller must not reprocess). */
  recordPaymentEvent(
    input: Omit<PaymentEventRow, "id" | "createdAt">, now: Date,
  ): Promise<{ inserted: boolean; event: PaymentEventRow }>;
  findPaymentEvent(provider: string, eventId: string): Promise<PaymentEventRow | null>;
  listPaymentEvents(userId: string, limit: number): Promise<PaymentEventRow[]>;
  listRecentPaymentEvents(limit: number): Promise<PaymentEventRow[]>;
  getBillingCustomer(userId: string, provider: string): Promise<BillingCustomerRow | null>;
  upsertBillingCustomer(
    input: Omit<BillingCustomerRow, "createdAt" | "updatedAt">, now: Date,
  ): Promise<BillingCustomerRow>;
  recordAdminAction(
    input: Omit<AdminActionRow, "id" | "createdAt">, now: Date,
  ): Promise<AdminActionRow>;
  listAdminActions(limit: number): Promise<AdminActionRow[]>;
  countActiveScheduledPosts(ownerId: string): Promise<number>;
}
