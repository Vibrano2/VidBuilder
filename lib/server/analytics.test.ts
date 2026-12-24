import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getConfig } from "./config";
import { MemoryStore } from "./memory-store";
import {
  adminAnalytics, analyticsCsv, analyticsWindow, parseAnalyticsPeriod,
  shapeAnalytics, type AdminAnalytics,
} from "./analytics";
import { isError } from "./services";
import type { AnalyticsSnapshot, User } from "./store";
import { GET } from "@/app/api/admin/analytics/route";

const NOW = new Date("2026-12-24T12:00:00Z");
const at = (iso: string) => new Date(iso);
const config = getConfig({ DATABASE_URL: "postgres://example/db" });

async function seedUser(
  store: MemoryStore, email: string, role: "user" | "admin", createdAt: string,
): Promise<User> {
  const user = await store.createUser(email, role);
  user.createdAt = at(createdAt); // MemoryStore stamps real now; backdate
  return user;
}

async function post(
  store: MemoryStore, ownerId: string, platform: "tiktok" | "youtube" | "instagram",
  status: "draft" | "scheduled" | "posted" | "cancelled", createdAt: string,
) {
  return store.createScheduledPost(ownerId, {
    workspaceId: null, projectId: null, localProjectId: null,
    projectTitle: "Short", platform, scheduledAt: at("2027-01-01T18:00:00Z"),
    timezone: "UTC", status, title: "", caption: "", hashtags: "",
    notes: "", postedUrl: null,
  }, at(createdAt));
}

/**
 * Seeded at NOW = 2026-12-24T12:00Z, so 7d = [Dec 18, Dec 25) UTC and
 * the previous period is [Dec 11, Dec 18).
 */
async function seeded() {
  const store = new MemoryStore();
  const admin = await seedUser(store, "admin@example.com", "admin", "2026-12-01T09:00:00Z");
  const a = await seedUser(store, "a@example.com", "user", "2026-12-20T09:00:00Z");
  const b = await seedUser(store, "b@example.com", "user", "2026-12-24T01:00:00Z");
  const c = await seedUser(store, "c@example.com", "user", "2026-12-15T09:00:00Z");
  const d = await seedUser(store, "d@example.com", "user", "2026-12-17T23:59:00Z");
  const e = await seedUser(store, "e@example.com", "user", "2026-12-18T00:00:00Z");
  await seedUser(store, "future@example.com", "user", "2026-12-26T09:00:00Z");

  const ws = await store.createWorkspace(a.id, "Team", at("2026-12-19T09:00:00Z"));
  await store.addMember(ws.id, b.id, "editor", at("2026-12-19T10:00:00Z"));
  await store.addMember(ws.id, c.id, "viewer", at("2026-12-19T11:00:00Z"));
  await store.createWorkspace(c.id, "Old team", at("2026-12-05T09:00:00Z"));

  await store.createProject(a.id, "P1", "faceless-story", {}, at("2026-12-20T10:00:00Z"));
  await store.createProject(b.id, "P2", "tutorial", {}, at("2026-12-21T10:00:00Z"), ws.id);
  await store.createProject(c.id, "P3", "faceless-story", {}, at("2026-12-12T10:00:00Z"));
  await store.createProject(admin.id, "P4", "faceless-story", {}, at("2026-12-01T10:00:00Z"));

  await store.recordExport(a.id, null, "mp4", "720x1280", at("2026-12-22T10:00:00Z"));
  await store.recordExport(a.id, null, "mp4", "1080x1920", at("2026-12-22T11:00:00Z"));
  await store.recordExport(b.id, null, "mp4", "720x1280", at("2026-12-13T10:00:00Z"));

  await post(store, a.id, "tiktok", "posted", "2026-12-20T12:00:00Z");
  await post(store, b.id, "youtube", "scheduled", "2026-12-23T12:00:00Z");
  await post(store, c.id, "instagram", "draft", "2026-12-14T12:00:00Z");
  await post(store, a.id, "tiktok", "cancelled", "2026-12-02T12:00:00Z");

  const sub = (
    userId: string, provider: "paystack" | "stripe" | "admin",
    plan: "creator" | "pro", status: "active" | "cancelled" | "past_due",
    interval: "monthly" | "annual" | null, periodEnd: string | null,
    createdAt: string, id: string,
  ) => store.upsertSubscription({
    userId, provider, providerCustomerId: null, providerSubscriptionId: id,
    plan, status, interval,
    currentPeriodEnd: periodEnd ? at(periodEnd) : null,
    cancelAtPeriodEnd: false, metadata: {},
  }, at(createdAt));
  await sub(a.id, "paystack", "creator", "active", "monthly", "2027-01-20T00:00:00Z", "2026-12-20T13:00:00Z", "sub-a");
  await sub(b.id, "stripe", "pro", "active", "annual", "2027-12-12T00:00:00Z", "2026-12-12T13:00:00Z", "sub-b");
  await sub(c.id, "admin", "pro", "active", null, null, "2026-12-21T13:00:00Z", "grant-c");
  await sub(d.id, "paystack", "creator", "cancelled", "monthly", "2026-12-01T00:00:00Z", "2026-11-20T13:00:00Z", "sub-d");
  await sub(e.id, "stripe", "creator", "past_due", "monthly", "2026-12-22T00:00:00Z", "2026-12-16T13:00:00Z", "sub-e");
  return { store, admin, a };
}

async function report(
  store: MemoryStore, admin: User, period: "7d" | "30d" | "90d" | "all",
): Promise<AdminAnalytics> {
  const r = await adminAnalytics(store, config, admin, period, NOW);
  if (isError(r)) throw new Error(`unexpected error ${r.status}: ${r.error}`);
  return r;
}

describe("analytics period parsing and windows", () => {
  it("defaults to 30d, accepts known periods, rejects unknown", () => {
    expect(parseAnalyticsPeriod(undefined)).toBe("30d");
    expect(parseAnalyticsPeriod("")).toBe("30d");
    expect(parseAnalyticsPeriod("7d")).toBe("7d");
    expect(parseAnalyticsPeriod("all")).toBe("all");
    expect(parseAnalyticsPeriod("14d")).toBeNull();
    expect(parseAnalyticsPeriod("weekly")).toBeNull();
  });

  it("windows are whole UTC days including today, previous period before", () => {
    const w = analyticsWindow("7d", NOW);
    expect(w.start?.toISOString()).toBe("2026-12-18T00:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-25T00:00:00.000Z");
    expect(w.previousStart?.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(w.previousEnd?.toISOString()).toBe("2026-12-18T00:00:00.000Z");
    const all = analyticsWindow("all", NOW);
    expect(all.start).toBeNull();
    expect(all.previousStart).toBeNull();
    expect(analyticsWindow("90d", NOW).start?.toISOString())
      .toBe("2026-09-26T00:00:00.000Z");
  });
});

describe("admin analytics over seeded data (7d)", () => {
  it("counts period, previous period, totals and deltas from real rows", async () => {
    const { store, admin } = await seeded();
    const r = await report(store, admin, "7d");
    // Boundary: Dec 18 00:00 signup counts as current; Dec 26 (after
    // the window) counts only in all-time totals.
    expect(r.current).toEqual({
      signups: 3, projects: 2, exports: 2,
      scheduledPosts: 2, subscriptions: 2, workspaces: 1,
    });
    expect(r.previous).toEqual({
      signups: 2, projects: 1, exports: 1,
      scheduledPosts: 1, subscriptions: 2, workspaces: 0,
    });
    expect(r.deltas?.signups).toEqual(
      { current: 3, previous: 2, change: 1, pctChange: 50 });
    expect(r.deltas?.subscriptions.change).toBe(0);
    // Previous 0 => pctChange null, never a fake percentage.
    expect(r.deltas?.workspaces).toEqual(
      { current: 1, previous: 0, change: 1, pctChange: null });
    expect(r.totals).toEqual({
      users: 7, suspendedUsers: 0, projects: 4, personalProjects: 3,
      workspaceProjects: 1, exports: 3, scheduledPosts: 4,
      subscriptions: 5, workspaces: 2, workspaceSeats: 4,
      distinctWorkspaceMembers: 3,
    });
  });

  it("zero-fills the daily series and it sums to the period counts", async () => {
    const { store, admin } = await seeded();
    const r = await report(store, admin, "7d");
    expect(r.series.map((s) => s.date)).toEqual([
      "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21",
      "2026-12-22", "2026-12-23", "2026-12-24",
    ]);
    expect(r.series[0]).toEqual(
      { date: "2026-12-18", signups: 1, projects: 0, exports: 0, scheduledPosts: 0 });
    expect(r.series[1]).toEqual(
      { date: "2026-12-19", signups: 0, projects: 0, exports: 0, scheduledPosts: 0 });
    const sum = (k: "signups" | "projects" | "exports" | "scheduledPosts") =>
      r.series.reduce((s, row) => s + row[k], 0);
    expect(sum("signups")).toBe(r.current.signups);
    expect(sum("projects")).toBe(r.current.projects);
    expect(sum("exports")).toBe(r.current.exports);
    expect(sum("scheduledPosts")).toBe(r.current.scheduledPosts);
  });

  it("breakdowns are current-state all-time counts with zero-filled keys", async () => {
    const { store, admin } = await seeded();
    const r = await report(store, admin, "7d");
    expect(r.scheduledPosts.byStatus).toEqual({
      draft: 1, scheduled: 1, ready: 0, posted: 1, failed: 0, cancelled: 1,
    });
    expect(r.scheduledPosts.byPlatform).toEqual(
      { tiktok: 2, youtube: 1, instagram: 1 });
    expect(r.subscriptions.byPlan).toEqual({ free: 0, creator: 3, pro: 2 });
    expect(r.subscriptions.byInterval).toEqual(
      { monthly: 3, annual: 1, none: 1 });
    expect(r.subscriptions.byStatus).toMatchObject(
      { active: 3, past_due: 1, cancelled: 1, trialing: 0 });
    expect(r.subscriptions.byProvider).toEqual(
      { paystack: 2, stripe: 2, admin: 1 });
    expect(r.workspaces).toEqual({
      total: 2, seats: 4, distinctMembers: 3, avgSeatsPerWorkspace: 2,
      membersByRole: { owner: 2, editor: 1, viewer: 1 },
    });
  });

  it("MRR (annual ÷ 12) and conversion count live provider-paid only", async () => {
    const { store, admin } = await seeded();
    const r = await report(store, admin, "7d");
    // Paying: A (Paystack Creator monthly), B (Stripe Pro annual),
    // E (Stripe Creator past_due, inside grace). C is an admin grant,
    // D cancelled with no paid time left — neither counts.
    expect(r.paidUsers).toBe(3);
    expect(r.adminGrantUsers).toBe(1);
    expect(r.conversion).toEqual({ paidUsers: 3, totalUsers: 7, rate: 0.4286 });
    expect(r.mrrEstimate.ngnKobo).toBe(4900 * 100);
    // $7 monthly + $150 annual ÷ 12 = 700 + 1250 cents.
    expect(r.mrrEstimate.usdCents).toBe(1950);
    expect(r.mrrEstimate.note).toContain("annual ÷ 12");
  });
});

describe("admin analytics ranges", () => {
  it("all-time has no previous period or deltas; series starts at earliest activity", async () => {
    const { store, admin } = await seeded();
    const r = await report(store, admin, "all");
    expect(r.previous).toBeNull();
    expect(r.deltas).toBeNull();
    expect(r.period.start).toBeNull();
    // Everything before Dec 25 00:00 UTC (the Dec 26 user is excluded).
    expect(r.current.signups).toBe(6);
    expect(r.current.projects).toBe(4);
    expect(r.series[0].date).toBe("2026-11-20"); // earliest row (sub-d)
    expect(r.series[r.series.length - 1].date).toBe("2026-12-24");
  });

  it("30d and 90d series have one row per UTC day", async () => {
    const { store, admin } = await seeded();
    expect((await report(store, admin, "30d")).series).toHaveLength(30);
    const r90 = await report(store, admin, "90d");
    expect(r90.series).toHaveLength(90);
    expect(r90.current.signups).toBe(6); // all but the future-dated user
  });
});

describe("admin analytics empty database", () => {
  it("reports honest zeros and null rates, never sample data", async () => {
    const store = new MemoryStore();
    const admin = await seedUser(store, "admin@example.com", "admin", "2026-12-24T08:00:00Z");
    // Remove the admin again for a truly empty DB, keeping the object
    // as the caller identity.
    store.users = [];
    const r = await report(store, admin, "30d");
    expect(r.totals.users).toBe(0);
    expect(r.current).toEqual({
      signups: 0, projects: 0, exports: 0,
      scheduledPosts: 0, subscriptions: 0, workspaces: 0,
    });
    expect(r.series).toHaveLength(30);
    expect(r.series.every((s) => s.signups + s.projects + s.exports + s.scheduledPosts === 0))
      .toBe(true);
    expect(r.conversion.rate).toBeNull();
    expect(r.workspaces.avgSeatsPerWorkspace).toBeNull();
    expect(r.mrrEstimate).toMatchObject({ ngnKobo: 0, usdCents: 0, payingUsers: 0 });
    expect(r.scheduledPosts.byStatus.posted).toBe(0);
    const all = await report(store, admin, "all");
    expect(all.series).toEqual([
      { date: "2026-12-24", signups: 0, projects: 0, exports: 0, scheduledPosts: 0 },
    ]);
  });
});

describe("admin analytics access control", () => {
  it("rejects a non-admin before querying", async () => {
    const { store, a } = await seeded();
    const r = await adminAnalytics(store, config, a, "7d", NOW);
    expect(isError(r) && r.status).toBe(403);
  });

  it("route fails closed 503 when the database is unconfigured", async () => {
    vi.stubEnv("DATABASE_URL", "");
    try {
      const res = await GET(new NextRequest(
        "http://localhost/api/admin/analytics?period=7d"));
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.error).toContain("not configured");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("analytics CSV export", () => {
  it("has the aggregate sections plus a daily table matching the JSON", async () => {
    const { store, admin } = await seeded();
    const r = await report(store, admin, "7d");
    const csv = analyticsCsv(r);
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe("section,metric,value");
    expect(lines).toContain("meta,period,7d");
    expect(lines).toContain("totals_all_time,users,7");
    expect(lines).toContain("created_in_period,signups,3");
    expect(lines).toContain("created_in_previous_period,signups,2");
    expect(lines).toContain("period_change_pct,signups,50");
    // Null pct (previous 0) exports as an empty value, not 0 or Infinity.
    expect(lines).toContain("period_change_pct,workspaces,");
    expect(lines).toContain("scheduled_posts_by_status_all_time,posted,1");
    expect(lines).toContain("subscriptions_by_interval_all_time,annual,1");
    expect(lines).toContain("revenue,conversion_paid_div_total_users,0.4286");
    expect(lines).toContain("revenue,mrr_estimate_ngn_kobo,490000");
    expect(lines).toContain("revenue,mrr_estimate_usd_cents,1950");
    const headerIdx = lines.indexOf("date_utc,signups,projects,exports,scheduled_posts");
    expect(headerIdx).toBeGreaterThan(0);
    const daily = lines.slice(headerIdx + 1);
    expect(daily).toHaveLength(7);
    expect(daily[0]).toBe("2026-12-18,1,0,0,0");
    expect(daily[6]).toBe("2026-12-24,1,0,0,0");
    expect(csv.endsWith("\n")).toBe(true);
  });

  it("all-time CSV leaves previous-period values empty", async () => {
    const { store, admin } = await seeded();
    const csv = analyticsCsv(await report(store, admin, "all"));
    expect(csv).toContain("meta,period_start_utc,all_time");
    expect(csv).toContain("created_in_previous_period,signups,\n");
    expect(csv).toContain("period_change,signups,\n");
  });
});

describe("shapeAnalytics edge cases", () => {
  it("rounds annual MRR to minor units and keeps unknown breakdown keys", () => {
    const snapshot: AnalyticsSnapshot = {
      totals: {
        users: 1, suspendedUsers: 0, projects: 0, personalProjects: 0,
        workspaceProjects: 0, exports: 0, scheduledPosts: 0,
        subscriptions: 1, workspaces: 0, workspaceSeats: 0,
        distinctWorkspaceMembers: 0,
      },
      current: {
        signups: 0, projects: 0, exports: 0,
        scheduledPosts: 0, subscriptions: 0, workspaces: 0,
      },
      previous: null, daily: [], earliestActivityAt: null,
      scheduledByStatus: { some_future_status: 2 }, scheduledByPlatform: {},
      subscriptionsByPlan: {}, subscriptionsByInterval: {},
      subscriptionsByStatus: {}, subscriptionsByProvider: {},
      workspaceMembersByRole: {},
      subscriptions: [{
        userId: "u1", provider: "stripe", plan: "pro", status: "active",
        interval: "annual", currentPeriodEnd: at("2027-12-24T00:00:00Z"),
        cancelAtPeriodEnd: false,
      }],
    };
    // Annual Pro overridden to $100/yr => 10000/12 = 833.33 => 833 cents.
    const cfg = getConfig({
      DATABASE_URL: "postgres://example/db",
      BILLING_PRICE_PRO_USD_ANNUAL: "100",
    });
    const r = shapeAnalytics(snapshot, cfg, analyticsWindow("all", NOW), NOW);
    expect(r.mrrEstimate.usdCents).toBe(833);
    expect(r.scheduledPosts.byStatus.some_future_status).toBe(2);
    expect(r.conversion.rate).toBe(1);
  });
});
