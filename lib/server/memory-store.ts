import { randomUUID } from "node:crypto";
import type { AdminActionRow, AdminSubscriptionRow, AdminUserRow, BillingCustomerRow, CloudProject, ExportRecord, MediaAsset, OtpCode, PaymentEventRow, ScheduledPostRow, Session, Store, SubscriptionRow, User, YoutubeConnection } from "./store";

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

  async getUserByEmail(email: string) { return this.users.find((u) => u.email === email) ?? null; }
  async getUserById(id: string) { return this.users.find((u) => u.id === id) ?? null; }
  async createUser(email: string, role: "user" | "admin") {
    const u: User = { id: randomUUID(), email, role, suspended: false, suspendReason: null, createdAt: new Date(), lastLoginAt: null };
    this.users.push(u);
    return u;
  }
  async touchLogin(userId: string, now: Date) { const u = await this.getUserById(userId); if (u) u.lastLoginAt = now; }
  async setSuspended(userId: string, suspended: boolean, reason: string | null) {
    const u = await this.getUserById(userId);
    if (u) { u.suspended = suspended; u.suspendReason = suspended ? reason : null; }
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
    return this.projects.filter((p) => p.ownerId === ownerId).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }
  async getProject(ownerId: string, id: string) {
    return this.projects.find((p) => p.id === id && p.ownerId === ownerId) ?? null;
  }
  async countProjects(ownerId: string) { return this.projects.filter((p) => p.ownerId === ownerId).length; }
  async createProject(ownerId: string, title: string, template: string, data: unknown, now: Date) {
    const p: CloudProject = { id: randomUUID(), ownerId, title, template, data, createdAt: now, updatedAt: now };
    this.projects.push(p);
    return p;
  }
  async updateProject(ownerId: string, id: string, title: string, template: string, data: unknown, now: Date) {
    const p = await this.getProject(ownerId, id);
    if (!p) return null;
    p.title = title; p.template = template; p.data = data; p.updatedAt = now;
    return p;
  }
  async deleteProject(ownerId: string, id: string) {
    const before = this.projects.length;
    this.projects = this.projects.filter((p) => !(p.id === id && p.ownerId === ownerId));
    return this.projects.length < before;
  }
  async createMediaAsset(a: Omit<MediaAsset, "id" | "createdAt">, now: Date) {
    const m: MediaAsset = { ...a, id: randomUUID(), createdAt: now };
    this.media.push(m);
    return m;
  }
  async getMediaAsset(ownerId: string, id: string) {
    return this.media.find((m) => m.id === id && m.ownerId === ownerId) ?? null;
  }
  async storageUsedBytes(ownerId: string) {
    return this.media.filter((m) => m.ownerId === ownerId).reduce((s, m) => s + m.sizeBytes, 0);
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
    return this.scheduledPosts.filter((p) => p.ownerId === ownerId)
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }
  async getScheduledPost(ownerId: string, id: string) {
    return this.scheduledPosts.find((p) => p.id === id && p.ownerId === ownerId) ?? null;
  }
  async createScheduledPost(ownerId: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date) {
    const post: ScheduledPostRow = { ...input, id: randomUUID(), ownerId, createdAt: now, updatedAt: now };
    this.scheduledPosts.push(post);
    return post;
  }
  async updateScheduledPost(ownerId: string, id: string, input: Omit<ScheduledPostRow, "id" | "ownerId" | "createdAt" | "updatedAt">, now: Date) {
    const post = await this.getScheduledPost(ownerId, id);
    if (!post) return null;
    Object.assign(post, input, { updatedAt: now });
    return post;
  }
  async deleteScheduledPost(ownerId: string, id: string) {
    const before = this.scheduledPosts.length;
    this.scheduledPosts = this.scheduledPosts.filter((p) => !(p.id === id && p.ownerId === ownerId));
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
      (p) => p.ownerId === ownerId && ["draft", "scheduled", "ready"].includes(p.status)).length;
  }
}
