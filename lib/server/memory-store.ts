import { randomUUID } from "node:crypto";
import type { AdminActionRow, AdminSubscriptionRow, AdminUserRow, AnalyticsDailyRow, AnalyticsRange, AnalyticsSnapshot, AnalyticsWindowCounts, BillingCustomerRow, CloudProject, ExportRecord, MediaAsset, OtpCode, PaymentEventRow, ScheduledPostRow, Session, Store, SubscriptionRow, User, Workspace, WorkspaceInvite, WorkspaceMember, WorkspaceRole, YoutubeConnection } from "./store";

/** In-memory Store for tests. Mirrors PgStore semantics incl. owner-scoping. */
export class MemoryStore implements Store {
  users: User[] = [];
  otps: OtpCode[] = [];
  otpRequests: { email: string; ip: string; createdAt: Date }[] = [];
  sessions: Session[] = [];
  projects: CloudProject[] = [];
  media: MediaAsset[] = [];
  exports: ExportRecord[] = [];
  scheduledPosts: ScheduledPostRow[] = [];
  youtubeConnections: YoutubeConnection[] = [];
  subscriptions: SubscriptionRow[] = [];
  paymentEvents: PaymentEventRow[] = [];
  billingCustomers: BillingCustomerRow[] = [];
  adminActions: AdminActionRow[] = [];
  workspaces: Workspace[] = [];
  workspaceMembers: WorkspaceMember[] = [];
  workspaceInvites: WorkspaceInvite[] = [];

  async getUserByEmail(email: string) { return this.users.find((u) => u.email === email) ?? null; }
  async getUserById(id: string) { return this.users.find((u) => u.id === id) ?? null; }
  async createUser(email: string, role: "user" | "admin") {
    const u: User = { id: randomUUID(), email, role, suspended: false, suspendReason: null, onboardingState: null, createdAt: new Date(), lastLoginAt: null };
    this.users.push(u);
    return u;
  }
  async touchLogin(userId: string, now: Date) { const u = await this.getUserById(userId); if (u) u.lastLoginAt = now; }
  async setSuspended(userId: string, suspended: boolean, reason: string | null) {
    const u = await this.getUserById(userId);
    if (u) { u.suspended = suspended; u.suspendReason = suspended ? reason : null; }
  }
  async setOnboardingState(userId: string, state: unknown) {
    const u = await this.getUserById(userId);
    if (u) u.onboardingState = state;
  }
  async listUsersWithCounts(): Promise<AdminUserRow[]> {
    return this.users.map((u) => ({
      ...u,
      projectCount: this.projects.filter((p) => p.ownerId === u.id).length,
      exportCount: this.exports.filter((e) => e.ownerId === u.id).length,
      storageBytes: this.media.filter((m) => m.ownerId === u.id).reduce((s, m) => s + m.sizeBytes, 0),
    }));
  }
  async createOtp(email: string, codeHash: string, purpose: string, expiresAt: Date, now: Date) {
    const o: OtpCode = { id: randomUUID(), email, codeHash, purpose, attempts: 0, expiresAt, consumedAt: null, createdAt: now };
    this.otps.push(o);
    return o;
  }
  async latestOtp(email: string, purpose: string) {
    const list = this.otps.filter((o) => o.email === email && o.purpose === purpose)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return list[0] ?? null;
  }
  async incrementOtpAttempts(id: string) {
    const o = this.otps.find((x) => x.id === id);
    if (o) o.attempts += 1;
    return o?.attempts ?? 0;
  }
  async consumeOtp(id: string, now: Date) { const o = this.otps.find((x) => x.id === id); if (o) o.consumedAt = now; }
  async recordOtpRequest(email: string, ip: string, now: Date) { this.otpRequests.push({ email, ip, createdAt: now }); }
  async countOtpRequests(email: string, ip: string, since: Date) {
    const byEmailList = this.otpRequests.filter((r) => r.email === email && r.createdAt >= since);
    return {
      byEmail: byEmailList.length,
      byIp: ip ? this.otpRequests.filter((r) => r.ip === ip && r.createdAt >= since).length : 0,
      lastAt: byEmailList.length ? new Date(Math.max(...byEmailList.map((r) => r.createdAt.getTime()))) : null,
    };
  }
  async createSession(userId: string, tokenHash: string, expiresAt: Date, now: Date) {
    const s: Session = { id: randomUUID(), userId, tokenHash, expiresAt, createdAt: now };
    this.sessions.push(s);
    return s;
  }
  async getSessionByTokenHash(tokenHash: string) { return this.sessions.find((s) => s.tokenHash === tokenHash) ?? null; }
  async deleteSessionByTokenHash(tokenHash: string) { this.sessions = this.sessions.filter((s) => s.tokenHash !== tokenHash); }
  async deleteUserSessions(userId: string) { this.sessions = this.sessions.filter((s) => s.userId !== userId); }
  async listProjects(ownerId: string) {
    return this.projects.filter((p) => p.ownerId === ownerId && !p.workspaceId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }
  async getProject(ownerId: string, id: string) {
    return this.projects.find((p) => p.id === id && p.ownerId === ownerId && !p.workspaceId) ?? null;
  }
  async countProjects(ownerId: string) {
    return this.projects.filter((p) => p.ownerId === ownerId && !p.workspaceId).length;
  }
  async createProject(ownerId: string, title: string, template: string, data: unknown, now: Date, workspaceId: string | null = null) {
    const p: CloudProject = { id: randomUUID(), ownerId, workspaceId, title, template, data, createdAt: now, updatedAt: now };
    this.projects.push(p);
    return p;
  }
  async listWorkspaceProjects(workspaceId: string) {
    return this.projects.filter((p) => p.workspaceId === workspaceId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }
  async getWorkspaceProject(workspaceId: string, id: string) {
    return this.projects.find((p) => p.id === id && p.workspaceId === workspaceId) ?? null;
  }
  async countWorkspaceProjects(workspaceId: string) {
    return this.projects.filter((p) => p.workspaceId === workspaceId).length;
  }
  async updateWorkspaceProject(workspaceId: string, id: string, title: string, template: string, data: unknown, now: Date) {
    const p = await this.getWorkspaceProject(workspaceId, id);
    if (!p) return null;
    p.title = title; p.template = template; p.data = data; p.updatedAt = now;
    return p;
  }
  async deleteWorkspaceProject(workspaceId: string, id: string) {
    const before = this.projects.length;
    this.projects = this.projects.filter((p) => !(p.id === id && p.workspaceId === workspaceId));
    return this.projects.length < before;
  }
  async getProjectById(id: string) {
    return this.projects.find((p) => p.id === id) ?? null;
  }
  async updateProject(ownerId: string, id: string, title: string, template: string, data: unknown, now: Date) {
    const p = await this.getProject(ownerId, id);
    if (!p) return null;
    p.title = title; p.template = template; p.data = data; p.updatedAt = now;
    return p;
  }
  async deleteProject(ownerId: string, id: string) {
    const before = this.projects.length;
    this.projects = this.projects.filter((p) => !(p.id === id && p.ownerId === ownerId && !p.workspaceId));
    return this.projects.length < before;
  }
  async createMediaAsset(a: Omit<MediaAsset, "id" | "createdAt">, now: Date) {
    const m: MediaAsset = { ...a, id: randomUUID(), createdAt: now };
    this.media.push(m);
    return m;
  }
  async getMediaAsset(ownerId: string, id: string) {
    return this.media.find((m) => m.id === id && m.ownerId === ownerId && !m.workspaceId) ?? null;
  }
  async storageUsedBytes(ownerId: string) {
    return this.media.filter((m) => m.ownerId === ownerId && !m.workspaceId)
      .reduce((s, m) => s + m.sizeBytes, 0);
  }
  async getWorkspaceMediaAsset(workspaceId: string, id: string) {
    return this.media.find((m) => m.id === id && m.workspaceId === workspaceId) ?? null;
  }
  async workspaceStorageUsedBytes(workspaceId: string) {
    return this.media.filter((m) => m.workspaceId === workspaceId)
      .reduce((s, m) => s + m.sizeBytes, 0);
  }
  async getMediaAssetById(id: string) {
    return this.media.find((m) => m.id === id) ?? null;
  }
  async recordExport(ownerId: string, projectId: string | null, format: string, resolution: string, now: Date) {
    const e: ExportRecord = { id: randomUUID(), ownerId, projectId, format, resolution, createdAt: now };
    this.exports.push(e);
    return e;
  }
  async countExportsSince(ownerId: string, since: Date) {
    return this.exports.filter((e) => e.ownerId === ownerId && e.createdAt >= since).length;
  }
  async listScheduledPosts(ownerId: string) {
    return this.scheduledPosts.filter((p) => p.ownerId === ownerId && !p.workspaceId)
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }
  async getScheduledPost(ownerId: string, id: string) {
    return this.scheduledPosts.find((p) => p.id === id && p.ownerId === ownerId && !p.workspaceId) ?? null;
  }
  async listWorkspaceScheduledPosts(workspaceId: string) {
    return this.scheduledPosts.filter((p) => p.workspaceId === workspaceId)
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }
  async getWorkspaceScheduledPost(workspaceId: string, id: string) {
    return this.scheduledPosts.find((p) => p.id === id && p.workspaceId === workspaceId) ?? null;
  }
  async updateWorkspaceScheduledPost(workspaceId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt">, now: Date) {
    const post = await this.getWorkspaceScheduledPost(workspaceId, id);
    if (!post) return null;
    Object.assign(post, input, { updatedAt: now });
    return post;
  }
  async deleteWorkspaceScheduledPost(workspaceId: string, id: string) {
    const before = this.scheduledPosts.length;
    this.scheduledPosts = this.scheduledPosts.filter((p) => !(p.id === id && p.workspaceId === workspaceId));
    return this.scheduledPosts.length < before;
  }
  async getScheduledPostById(id: string) {
    return this.scheduledPosts.find((p) => p.id === id) ?? null;
  }
  async createScheduledPost(ownerId: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date) {
    const post: ScheduledPostRow = { ...input, id: randomUUID(), ownerId, createdAt: now, updatedAt: now };
    this.scheduledPosts.push(post);
    return post;
  }
  async updateScheduledPost(ownerId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt">, now: Date) {
    const post = await this.getScheduledPost(ownerId, id);
    if (!post) return null;
    Object.assign(post, input, { updatedAt: now });
    return post;
  }
  async deleteScheduledPost(ownerId: string, id: string) {
    const before = this.scheduledPosts.length;
    this.scheduledPosts = this.scheduledPosts.filter((p) => !(p.id === id && p.ownerId === ownerId && !p.workspaceId));
    return this.scheduledPosts.length < before;
  }
  async getYoutubeConnection(userId: string) {
    return this.youtubeConnections.find((c) => c.userId === userId) ?? null;
  }
  async upsertYoutubeConnection(conn: Omit<YoutubeConnection, "createdAt" | "updatedAt">, now: Date) {
    const existing = await this.getYoutubeConnection(conn.userId);
    if (existing) { Object.assign(existing, conn, { updatedAt: now }); return existing; }
    const created: YoutubeConnection = { ...conn, createdAt: now, updatedAt: now };
    this.youtubeConnections.push(created);
    return created;
  }
  async deleteYoutubeConnection(userId: string) {
    const before = this.youtubeConnections.length;
    this.youtubeConnections = this.youtubeConnections.filter((c) => c.userId !== userId);
    return this.youtubeConnections.length < before;
  }
  // ---- billing ----
  async listSubscriptions(userId: string) {
    return this.subscriptions.filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }
  async getSubscriptionByProviderId(provider: string, providerSubscriptionId: string) {
    return this.subscriptions.find(
      (s) => s.provider === provider && s.providerSubscriptionId === providerSubscriptionId) ?? null;
  }
  async upsertSubscription(input: Omit<SubscriptionRow, "id" | "createdAt" | "updatedAt">, now: Date) {
    const existing = await this.getSubscriptionByProviderId(input.provider, input.providerSubscriptionId);
    if (existing) {
      Object.assign(existing, input, { updatedAt: now });
      return existing;
    }
    const created: SubscriptionRow = { ...input, id: randomUUID(), createdAt: now, updatedAt: now };
    this.subscriptions.push(created);
    return created;
  }
  async listAllSubscriptions(): Promise<AdminSubscriptionRow[]> {
    return this.subscriptions
      .map((s) => ({ ...s, userEmail: this.users.find((u) => u.id === s.userId)?.email ?? "" }))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }
  async recordPaymentEvent(input: Omit<PaymentEventRow, "id" | "createdAt">, now: Date) {
    const existing = this.paymentEvents.find(
      (e) => e.provider === input.provider && e.eventId === input.eventId);
    if (existing) return { inserted: false, event: existing };
    const event: PaymentEventRow = { ...input, id: randomUUID(), createdAt: now };
    this.paymentEvents.push(event);
    return { inserted: true, event };
  }
  async findPaymentEvent(provider: string, eventId: string) {
    return this.paymentEvents.find((e) => e.provider === provider && e.eventId === eventId) ?? null;
  }
  async listPaymentEvents(userId: string, limit: number) {
    return this.paymentEvents.filter((e) => e.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
  }
  async listRecentPaymentEvents(limit: number) {
    return [...this.paymentEvents]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
  }
  async getBillingCustomer(userId: string, provider: string) {
    return this.billingCustomers.find((c) => c.userId === userId && c.provider === provider) ?? null;
  }
  async upsertBillingCustomer(input: Omit<BillingCustomerRow, "createdAt" | "updatedAt">, now: Date) {
    const existing = await this.getBillingCustomer(input.userId, input.provider);
    if (existing) { Object.assign(existing, input, { updatedAt: now }); return existing; }
    const created: BillingCustomerRow = { ...input, createdAt: now, updatedAt: now };
    this.billingCustomers.push(created);
    return created;
  }
  async recordAdminAction(input: Omit<AdminActionRow, "id" | "createdAt">, now: Date) {
    const action: AdminActionRow = { ...input, id: randomUUID(), createdAt: now };
    this.adminActions.push(action);
    return action;
  }
  async listAdminActions(limit: number) {
    return [...this.adminActions]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
  }
  async countActiveScheduledPosts(ownerId: string) {
    return this.scheduledPosts.filter(
      (p) => p.ownerId === ownerId && !p.workspaceId
        && ["draft", "scheduled", "ready"].includes(p.status)).length;
  }
  async countActiveWorkspaceScheduledPosts(workspaceId: string) {
    return this.scheduledPosts.filter(
      (p) => p.workspaceId === workspaceId
        && ["draft", "scheduled", "ready"].includes(p.status)).length;
  }
  // ---- workspaces ----
  async createWorkspace(ownerId: string, name: string, now: Date) {
    const ws: Workspace = {
      id: randomUUID(), ownerId, name, brandLogoAssetId: null,
      brandPrimaryColor: null, brandAccentColor: null,
      defaultCaptionStyle: null, defaultTemplate: null,
      createdAt: now, updatedAt: now,
    };
    this.workspaces.push(ws);
    this.workspaceMembers.push({ workspaceId: ws.id, userId: ownerId, role: "owner", createdAt: now });
    return ws;
  }
  async getWorkspace(id: string) {
    return this.workspaces.find((w) => w.id === id) ?? null;
  }
  async listWorkspacesForUser(userId: string) {
    return this.workspaceMembers.filter((m) => m.userId === userId)
      .flatMap((m) => {
        const workspace = this.workspaces.find((w) => w.id === m.workspaceId);
        return workspace ? [{
          workspace, role: m.role,
          memberCount: this.workspaceMembers.filter((x) => x.workspaceId === m.workspaceId).length,
        }] : [];
      })
      .sort((a, b) => a.workspace.createdAt.getTime() - b.workspace.createdAt.getTime());
  }
  async countOwnedWorkspaces(ownerId: string) {
    return this.workspaces.filter((w) => w.ownerId === ownerId).length;
  }
  async updateWorkspace(id: string, patch: Partial<Pick<Workspace, "name" | "brandLogoAssetId" | "brandPrimaryColor" | "brandAccentColor" | "defaultCaptionStyle" | "defaultTemplate">>, now: Date) {
    const ws = await this.getWorkspace(id);
    if (!ws) return null;
    Object.assign(ws, patch, { updatedAt: now });
    return ws;
  }
  async getMembership(workspaceId: string, userId: string) {
    return this.workspaceMembers.find((m) => m.workspaceId === workspaceId && m.userId === userId) ?? null;
  }
  async listMembers(workspaceId: string) {
    return this.workspaceMembers.filter((m) => m.workspaceId === workspaceId)
      .map((m) => ({ ...m, email: this.users.find((u) => u.id === m.userId)?.email ?? "" }))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  async addMember(workspaceId: string, userId: string, role: WorkspaceRole, now: Date) {
    const member: WorkspaceMember = { workspaceId, userId, role, createdAt: now };
    this.workspaceMembers.push(member);
    return member;
  }
  async setMemberRole(workspaceId: string, userId: string, role: WorkspaceRole) {
    const m = await this.getMembership(workspaceId, userId);
    if (!m) return false;
    m.role = role;
    return true;
  }
  async removeMember(workspaceId: string, userId: string) {
    const before = this.workspaceMembers.length;
    this.workspaceMembers = this.workspaceMembers.filter(
      (m) => !(m.workspaceId === workspaceId && m.userId === userId));
    return this.workspaceMembers.length < before;
  }
  async transferWorkspaceOwnership(workspaceId: string, fromUserId: string, toUserId: string, now: Date) {
    const ws = await this.getWorkspace(workspaceId);
    const from = await this.getMembership(workspaceId, fromUserId);
    const to = await this.getMembership(workspaceId, toUserId);
    if (!ws || !from || !to || from.role !== "owner") return false;
    from.role = "editor";
    to.role = "owner";
    ws.ownerId = toUserId;
    ws.updatedAt = now;
    return true;
  }
  async createWorkspaceInvite(input: Omit<WorkspaceInvite, "id" | "consumedAt" | "consumedBy" | "revokedAt" | "createdAt">, now: Date) {
    const invite: WorkspaceInvite = {
      ...input, id: randomUUID(), consumedAt: null, consumedBy: null,
      revokedAt: null, createdAt: now,
    };
    this.workspaceInvites.push(invite);
    return invite;
  }
  async getWorkspaceInviteByTokenHash(tokenHash: string) {
    return this.workspaceInvites.find((i) => i.tokenHash === tokenHash) ?? null;
  }
  async listPendingWorkspaceInvites(workspaceId: string, now: Date) {
    return this.workspaceInvites.filter((i) => i.workspaceId === workspaceId
      && !i.consumedAt && !i.revokedAt && i.expiresAt > now)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  async revokeWorkspaceInvite(workspaceId: string, inviteId: string, now: Date) {
    const invite = this.workspaceInvites.find(
      (i) => i.id === inviteId && i.workspaceId === workspaceId && !i.consumedAt && !i.revokedAt);
    if (!invite) return false;
    invite.revokedAt = now;
    return true;
  }
  async consumeWorkspaceInvite(inviteId: string, userId: string, now: Date) {
    const invite = this.workspaceInvites.find((i) => i.id === inviteId);
    if (!invite || invite.consumedAt || invite.revokedAt || invite.expiresAt <= now) return false;
    invite.consumedAt = now;
    invite.consumedBy = userId;
    return true;
  }
  // ---- admin analytics (mirrors PgStore.analyticsSnapshot) ----
  async analyticsSnapshot(range: AnalyticsRange): Promise<AnalyticsSnapshot> {
    const inWindow = (at: Date, start: Date | null, end: Date) =>
      (start === null || at >= start) && at < end;
    const counts = (start: Date | null, end: Date): AnalyticsWindowCounts => ({
      signups: this.users.filter((u) => inWindow(u.createdAt, start, end)).length,
      projects: this.projects.filter((p) => inWindow(p.createdAt, start, end)).length,
      exports: this.exports.filter((e) => inWindow(e.createdAt, start, end)).length,
      scheduledPosts: this.scheduledPosts.filter((p) => inWindow(p.createdAt, start, end)).length,
      subscriptions: this.subscriptions.filter((s) => inWindow(s.createdAt, start, end)).length,
      workspaces: this.workspaces.filter((w) => inWindow(w.createdAt, start, end)).length,
    });
    const group = <T,>(rows: T[], key: (r: T) => string): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const r of rows) out[key(r)] = (out[key(r)] ?? 0) + 1;
      return out;
    };
    const dailyMap = new Map<string, AnalyticsDailyRow>();
    const addDaily = (
      rows: { createdAt: Date }[], field: "signups" | "projects" | "exports" | "scheduledPosts",
    ) => {
      for (const r of rows) {
        if (!inWindow(r.createdAt, range.start, range.end)) continue;
        const date = r.createdAt.toISOString().slice(0, 10); // UTC day
        const row = dailyMap.get(date)
          ?? { date, signups: 0, projects: 0, exports: 0, scheduledPosts: 0 };
        row[field] += 1;
        dailyMap.set(date, row);
      }
    };
    addDaily(this.users, "signups");
    addDaily(this.projects, "projects");
    addDaily(this.exports, "exports");
    addDaily(this.scheduledPosts, "scheduledPosts");
    const created = [
      ...this.users, ...this.projects, ...this.exports,
      ...this.scheduledPosts, ...this.subscriptions, ...this.workspaces,
    ].map((r) => r.createdAt.getTime());
    return {
      totals: {
        users: this.users.length,
        suspendedUsers: this.users.filter((u) => u.suspended).length,
        projects: this.projects.length,
        personalProjects: this.projects.filter((p) => !p.workspaceId).length,
        workspaceProjects: this.projects.filter((p) => p.workspaceId).length,
        exports: this.exports.length,
        scheduledPosts: this.scheduledPosts.length,
        subscriptions: this.subscriptions.length,
        workspaces: this.workspaces.length,
        workspaceSeats: this.workspaceMembers.length,
        distinctWorkspaceMembers: new Set(this.workspaceMembers.map((m) => m.userId)).size,
      },
      current: counts(range.start, range.end),
      previous: range.previousStart && range.previousEnd
        ? counts(range.previousStart, range.previousEnd) : null,
      daily: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      earliestActivityAt: created.length ? new Date(Math.min(...created)) : null,
      scheduledByStatus: group(this.scheduledPosts, (p) => p.status),
      scheduledByPlatform: group(this.scheduledPosts, (p) => p.platform),
      subscriptionsByPlan: group(this.subscriptions, (s) => s.plan),
      subscriptionsByInterval: group(this.subscriptions, (s) => s.interval ?? "none"),
      subscriptionsByStatus: group(this.subscriptions, (s) => s.status),
      subscriptionsByProvider: group(this.subscriptions, (s) => s.provider),
      workspaceMembersByRole: group(this.workspaceMembers, (m) => m.role),
      subscriptions: this.subscriptions.map((s) => ({
        userId: s.userId, provider: s.provider, plan: s.plan, status: s.status,
        interval: s.interval, currentPeriodEnd: s.currentPeriodEnd,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      })),
    };
  }
}
