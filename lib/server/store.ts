import type { BillingInterval, PlanId, SubscriptionStatus } from "@/lib/billing/plans";
import type { WorkspaceRole } from "@/lib/workspaces/brand";

export type { WorkspaceRole };

/** Repository abstraction. Production: PgStore (raw SQL via pg).
 * Tests: MemoryStore with identical semantics.
 *
 * Scoping (Slice 6): every cloud project/media/scheduled post has a
 * nullable workspaceId. NULL = personal scope — the pre-workspace
 * owner-scoped behaviour, unchanged. Non-null = shared workspace scope,
 * where access is governed by workspace membership/role (enforced in
 * the service layer, which is the only caller of the *ById lookups:
 * they exist so a service can resolve a row's scope and then authorize
 * — routes never call them directly). Personal list/count queries
 * exclude workspace rows and vice versa. */

export interface User {
  id: string;
  email: string;
  role: "user" | "admin";
  suspended: boolean;
  suspendReason: string | null;
  /** Slice 9 onboarding state (lib/onboarding/logic.ts shape), stored as
   * JSONB on the user row (migration 006). Null = never synced; the
   * service layer validates/merges, the store keeps it opaque. */
  onboardingState: unknown | null;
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
  /** Creator. For workspace rows this is who created it, not who may
   * access it — membership/role governs that. */
  ownerId: string;
  workspaceId: string | null;
  title: string;
  template: string;
  data: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface MediaAsset {
  id: string;
  ownerId: string;
  workspaceId: string | null;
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
  workspaceId: string | null;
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
  /** Billing interval; null for admin grants (no billing period). */
  interval: BillingInterval | null;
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

export interface Workspace {
  id: string;
  ownerId: string;
  name: string;
  brandLogoAssetId: string | null;
  brandPrimaryColor: string | null;
  brandAccentColor: string | null;
  defaultCaptionStyle: string | null;
  defaultTemplate: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkspaceMember {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  createdAt: Date;
}

export interface WorkspaceMemberWithEmail extends WorkspaceMember {
  email: string;
}

export interface WorkspaceInvite {
  id: string;
  workspaceId: string;
  email: string;
  role: "editor" | "viewer";
  /** sha256 of the invite token — the token itself is never stored. */
  tokenHash: string;
  invitedBy: string | null;
  expiresAt: Date;
  consumedAt: Date | null;
  consumedBy: string | null;
  revokedAt: Date | null;
  createdAt: Date;
}

/** A workspace as seen by one member (their role + seat usage). */
export interface WorkspaceSummary {
  workspace: Workspace;
  role: WorkspaceRole;
  memberCount: number;
}

// ---- admin analytics (Slice 7) ----
// First-party aggregate counts over the real tables only — no tracking
// events are recorded for analytics, and no per-user rows (emails,
// titles, captions) leave the store: the only row-level data is the
// minimal subscription fields needed to resolve live entitlements for
// the MRR estimate / paid conversion (same rules as billing).

export type AnalyticsPeriodKey = "7d" | "30d" | "90d" | "all";

/** Half-open UTC window [start, end). start null = all time (up to end).
 * previous* is the equal-length window immediately before start, or
 * null for all-time (no meaningful previous period). */
export interface AnalyticsRange {
  start: Date | null;
  end: Date;
  previousStart: Date | null;
  previousEnd: Date | null;
}

/** Rows created inside one window, per table. */
export interface AnalyticsWindowCounts {
  signups: number;
  projects: number;
  exports: number;
  scheduledPosts: number;
  subscriptions: number;
  workspaces: number;
}

/** One UTC day of activity (sparse: only days with activity are
 * returned; the service zero-fills the full series). */
export interface AnalyticsDailyRow {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string;
  signups: number;
  projects: number;
  exports: number;
  scheduledPosts: number;
}

/** Minimal subscription fields for entitlement resolution. No email,
 * no provider ids, no metadata. */
export interface AnalyticsSubscriptionRow {
  userId: string;
  provider: BillingProvider;
  plan: PlanId;
  status: SubscriptionStatus;
  interval: BillingInterval | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface AnalyticsSnapshot {
  /** All-time totals (current rows, regardless of the selected period). */
  totals: {
    users: number;
    suspendedUsers: number;
    projects: number;
    personalProjects: number;
    workspaceProjects: number;
    exports: number;
    scheduledPosts: number;
    subscriptions: number;
    workspaces: number;
    /** Total membership rows across all workspaces (owner included). */
    workspaceSeats: number;
    /** Distinct users holding at least one workspace seat. */
    distinctWorkspaceMembers: number;
  };
  current: AnalyticsWindowCounts;
  previous: AnalyticsWindowCounts | null;
  daily: AnalyticsDailyRow[];
  /** Earliest created_at across the counted tables (null when empty);
   * anchors the all-time daily series. */
  earliestActivityAt: Date | null;
  /** Current-state breakdowns over all rows (status is a current
   * property, so these are not period-filtered). Keys are the raw
   * column values; interval uses "none" for admin grants (NULL). */
  scheduledByStatus: Record<string, number>;
  scheduledByPlatform: Record<string, number>;
  subscriptionsByPlan: Record<string, number>;
  subscriptionsByInterval: Record<string, number>;
  subscriptionsByStatus: Record<string, number>;
  subscriptionsByProvider: Record<string, number>;
  workspaceMembersByRole: Record<string, number>;
  subscriptions: AnalyticsSubscriptionRow[];
}

export interface Store {
  // users
  getUserByEmail(email: string): Promise<User | null>;
  getUserById(id: string): Promise<User | null>;
  createUser(email: string, role: "user" | "admin"): Promise<User>;
  touchLogin(userId: string, now: Date): Promise<void>;
  setSuspended(userId: string, suspended: boolean, reason: string | null): Promise<void>;
  setOnboardingState(userId: string, state: unknown): Promise<void>;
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
  // projects (personal scope: owner-scoped, workspaceId NULL only)
  listProjects(ownerId: string): Promise<CloudProject[]>;
  getProject(ownerId: string, id: string): Promise<CloudProject | null>;
  countProjects(ownerId: string): Promise<number>;
  createProject(ownerId: string, title: string, template: string, data: unknown, now: Date, workspaceId?: string | null): Promise<CloudProject>;
  updateProject(ownerId: string, id: string, title: string, template: string, data: unknown, now: Date): Promise<CloudProject | null>;
  deleteProject(ownerId: string, id: string): Promise<boolean>;
  // projects (workspace scope; service layer checks membership/role first)
  listWorkspaceProjects(workspaceId: string): Promise<CloudProject[]>;
  getWorkspaceProject(workspaceId: string, id: string): Promise<CloudProject | null>;
  countWorkspaceProjects(workspaceId: string): Promise<number>;
  updateWorkspaceProject(workspaceId: string, id: string, title: string, template: string, data: unknown, now: Date): Promise<CloudProject | null>;
  deleteWorkspaceProject(workspaceId: string, id: string): Promise<boolean>;
  /** Resolve a project's scope for authorization. Service-layer only. */
  getProjectById(id: string): Promise<CloudProject | null>;
  // media (personal scope, then workspace scope)
  createMediaAsset(a: Omit<MediaAsset, "id" | "createdAt">, now: Date): Promise<MediaAsset>;
  getMediaAsset(ownerId: string, id: string): Promise<MediaAsset | null>;
  storageUsedBytes(ownerId: string): Promise<number>;
  getWorkspaceMediaAsset(workspaceId: string, id: string): Promise<MediaAsset | null>;
  workspaceStorageUsedBytes(workspaceId: string): Promise<number>;
  /** Resolve a media asset's scope for authorization. Service-layer only. */
  getMediaAssetById(id: string): Promise<MediaAsset | null>;
  // exports / usage
  recordExport(ownerId: string, projectId: string | null, format: string, resolution: string, now: Date): Promise<ExportRecord>;
  countExportsSince(ownerId: string, since: Date): Promise<number>;
  // scheduled posts (personal scope; input.workspaceId sets the scope)
  listScheduledPosts(ownerId: string): Promise<ScheduledPostRow[]>;
  getScheduledPost(ownerId: string, id: string): Promise<ScheduledPostRow | null>;
  createScheduledPost(ownerId: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date): Promise<ScheduledPostRow>;
  updateScheduledPost(ownerId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt">, now: Date): Promise<ScheduledPostRow | null>;
  deleteScheduledPost(ownerId: string, id: string): Promise<boolean>;
  // scheduled posts (workspace scope; membership/role checked by caller)
  listWorkspaceScheduledPosts(workspaceId: string): Promise<ScheduledPostRow[]>;
  getWorkspaceScheduledPost(workspaceId: string, id: string): Promise<ScheduledPostRow | null>;
  updateWorkspaceScheduledPost(workspaceId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt">, now: Date): Promise<ScheduledPostRow | null>;
  deleteWorkspaceScheduledPost(workspaceId: string, id: string): Promise<boolean>;
  /** Resolve a scheduled post's scope for authorization. Service-layer only. */
  getScheduledPostById(id: string): Promise<ScheduledPostRow | null>;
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
  countActiveWorkspaceScheduledPosts(workspaceId: string): Promise<number>;
  // workspaces (Slice 6; role checks live in the service layer)
  /** Creates the workspace and its owner membership together. */
  createWorkspace(ownerId: string, name: string, now: Date): Promise<Workspace>;
  getWorkspace(id: string): Promise<Workspace | null>;
  listWorkspacesForUser(userId: string): Promise<WorkspaceSummary[]>;
  countOwnedWorkspaces(ownerId: string): Promise<number>;
  updateWorkspace(
    id: string,
    patch: Partial<Pick<Workspace, "name" | "brandLogoAssetId" | "brandPrimaryColor"
      | "brandAccentColor" | "defaultCaptionStyle" | "defaultTemplate">>,
    now: Date,
  ): Promise<Workspace | null>;
  getMembership(workspaceId: string, userId: string): Promise<WorkspaceMember | null>;
  listMembers(workspaceId: string): Promise<WorkspaceMemberWithEmail[]>;
  addMember(workspaceId: string, userId: string, role: WorkspaceRole, now: Date): Promise<WorkspaceMember>;
  setMemberRole(workspaceId: string, userId: string, role: WorkspaceRole): Promise<boolean>;
  removeMember(workspaceId: string, userId: string): Promise<boolean>;
  /** Swap ownership: target becomes owner, previous owner becomes editor,
   * workspaces.owner_id follows. One transaction in PgStore. */
  transferWorkspaceOwnership(workspaceId: string, fromUserId: string, toUserId: string, now: Date): Promise<boolean>;
  createWorkspaceInvite(
    input: Omit<WorkspaceInvite, "id" | "consumedAt" | "consumedBy" | "revokedAt" | "createdAt">,
    now: Date,
  ): Promise<WorkspaceInvite>;
  getWorkspaceInviteByTokenHash(tokenHash: string): Promise<WorkspaceInvite | null>;
  /** Pending (unconsumed, unrevoked, unexpired) invites for a workspace. */
  listPendingWorkspaceInvites(workspaceId: string, now: Date): Promise<WorkspaceInvite[]>;
  revokeWorkspaceInvite(workspaceId: string, inviteId: string, now: Date): Promise<boolean>;
  /** Atomically consume an invite if still pending/unexpired. Returns
   * false when it was already consumed/revoked/expired (single-use). */
  consumeWorkspaceInvite(inviteId: string, userId: string, now: Date): Promise<boolean>;
  // admin analytics (Slice 7; aggregate counts only, see types above)
  analyticsSnapshot(range: AnalyticsRange): Promise<AnalyticsSnapshot>;
}
