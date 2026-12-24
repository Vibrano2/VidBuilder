/**
 * Slice 7 admin analytics: first-party aggregate counts over the real
 * database tables (users / projects / exports / scheduled_posts /
 * subscriptions / workspaces). No tracking events are recorded for
 * this, no third-party analytics, no per-user rows in the report.
 *
 * Periods are whole UTC calendar days including today: "7d" is today
 * plus the 6 UTC days before it. The previous period is the equal
 * number of UTC days immediately before that, so deltas compare like
 * with like. "all" has no previous period (deltas are null, honestly).
 *
 * MRR / paid conversion resolve live entitlements with the exact same
 * rules as billing (resolveEntitlement): provider-paid only, annual
 * counts as annual ÷ 12, admin grants are reported separately and
 * never counted as revenue or paid conversion.
 */
import {
  isPaidPlanId, planPriceMinor, resolveEntitlement,
} from "@/lib/billing/plans";
import type { ServerConfig } from "./config";
import type {
  AnalyticsDailyRow, AnalyticsPeriodKey, AnalyticsRange,
  AnalyticsSnapshot, AnalyticsWindowCounts, Store, User,
} from "./store";
import type { ServiceError } from "./services";

export const ANALYTICS_PERIODS: { key: AnalyticsPeriodKey; label: string; days: number | null }[] = [
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "all", label: "All time", days: null },
];

/** Parse a ?period= value. Absent = 30d default; anything unknown is
 * null so the route can 400 instead of silently showing another range. */
export function parseAnalyticsPeriod(v: unknown): AnalyticsPeriodKey | null {
  if (v === undefined || v === null || v === "") return "30d";
  return ANALYTICS_PERIODS.some((p) => p.key === v)
    ? (v as AnalyticsPeriodKey) : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const startOfUtcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const utcDateKey = (d: Date) => d.toISOString().slice(0, 10);

export interface AnalyticsWindow extends AnalyticsRange {
  key: AnalyticsPeriodKey;
  days: number | null;
}

export function analyticsWindow(
  key: AnalyticsPeriodKey, now = new Date(),
): AnalyticsWindow {
  const end = new Date(startOfUtcDay(now).getTime() + DAY_MS); // tomorrow 00:00 UTC
  const days = ANALYTICS_PERIODS.find((p) => p.key === key)?.days ?? null;
  if (days === null) {
    return { key, days, start: null, end, previousStart: null, previousEnd: null };
  }
  const start = new Date(end.getTime() - days * DAY_MS);
  return {
    key, days, start, end,
    previousStart: new Date(start.getTime() - days * DAY_MS),
    previousEnd: start,
  };
}

export interface AnalyticsDelta {
  current: number;
  previous: number;
  change: number;
  /** Percent change vs previous; null when previous is 0 (undefined,
   * never shown as a fake 0% or ∞%). */
  pctChange: number | null;
}

const WINDOW_KEYS: (keyof AnalyticsWindowCounts)[] = [
  "signups", "projects", "exports", "scheduledPosts", "subscriptions", "workspaces",
];

/** Zero-fill a breakdown over its known keys, keeping any unexpected
 * key the database returned (counted, never dropped). */
function breakdown(
  raw: Record<string, number>, known: string[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of known) out[k] = raw[k] ?? 0;
  for (const [k, v] of Object.entries(raw)) if (!(k in out)) out[k] = v;
  return out;
}

/** Zero-filled daily series for the window. All-time starts at the
 * earliest recorded activity (today when the database is empty). */
function dailySeries(
  window: AnalyticsWindow, snapshot: AnalyticsSnapshot, now: Date,
): AnalyticsDailyRow[] {
  const byDate = new Map(snapshot.daily.map((r) => [r.date, r]));
  const firstDay = window.start
    ?? (snapshot.earliestActivityAt
      ? startOfUtcDay(snapshot.earliestActivityAt)
      : startOfUtcDay(now));
  const series: AnalyticsDailyRow[] = [];
  for (
    let t = firstDay.getTime(); t < window.end.getTime(); t += DAY_MS
  ) {
    const date = utcDateKey(new Date(t));
    series.push(byDate.get(date)
      ?? { date, signups: 0, projects: 0, exports: 0, scheduledPosts: 0 });
  }
  return series;
}

export interface AdminAnalytics {
  generatedAt: string;
  period: {
    key: AnalyticsPeriodKey;
    days: number | null;
    /** ISO start (inclusive); null for all time. */
    start: string | null;
    /** ISO end (exclusive): tomorrow 00:00 UTC. */
    end: string;
    previousStart: string | null;
    previousEnd: string | null;
  };
  totals: AnalyticsSnapshot["totals"];
  /** Rows created in the selected period. */
  current: AnalyticsWindowCounts;
  previous: AnalyticsWindowCounts | null;
  deltas: Record<keyof AnalyticsWindowCounts, AnalyticsDelta> | null;
  series: AnalyticsDailyRow[];
  scheduledPosts: {
    /** Current-state breakdowns over all rows (not period-filtered). */
    byStatus: Record<string, number>;
    byPlatform: Record<string, number>;
  };
  subscriptions: {
    byPlan: Record<string, number>;
    /** "none" = admin grants (no billing interval). */
    byInterval: Record<string, number>;
    byStatus: Record<string, number>;
    byProvider: Record<string, number>;
  };
  workspaces: {
    total: number;
    seats: number;
    distinctMembers: number;
    /** Null when there are no workspaces (no fake 0 average). */
    avgSeatsPerWorkspace: number | null;
    membersByRole: Record<string, number>;
  };
  /** Distinct users with a live provider-paid entitlement right now. */
  paidUsers: number;
  /** Distinct users on a live admin grant (not paying; excluded from
   * MRR and conversion). */
  adminGrantUsers: number;
  conversion: {
    paidUsers: number;
    totalUsers: number;
    /** paidUsers ÷ totalUsers; null when there are no users yet. */
    rate: number | null;
  };
  mrrEstimate: {
    ngnKobo: number;
    usdCents: number;
    payingUsers: number;
    note: string;
  };
  notes: string[];
}

export function shapeAnalytics(
  snapshot: AnalyticsSnapshot,
  config: ServerConfig,
  window: AnalyticsWindow,
  now = new Date(),
): AdminAnalytics {
  // Live entitlements per user, same rules as adminBillingSummary:
  // provider-paid underneath any admin grant counts for MRR/conversion;
  // a grant on its own is reported separately, never as revenue.
  const byUser = new Map<string, AnalyticsSnapshot["subscriptions"]>();
  for (const s of snapshot.subscriptions) {
    const list = byUser.get(s.userId) ?? [];
    list.push(s);
    byUser.set(s.userId, list);
  }
  let paidUsers = 0;
  let adminGrantUsers = 0;
  let mrrNgnKobo = 0;
  let mrrUsdCents = 0;
  for (const list of byUser.values()) {
    const paidEnt = resolveEntitlement(
      config.plans, list.filter((s) => s.provider !== "admin"),
      now, config.billing.graceDays);
    if (isPaidPlanId(paidEnt.planId) && paidEnt.source === "subscription") {
      paidUsers += 1;
      const interval = paidEnt.interval ?? "monthly";
      const monthlyEquivalent = (minor: number) =>
        interval === "annual" ? Math.round(minor / 12) : minor;
      if (paidEnt.provider === "paystack") {
        mrrNgnKobo += monthlyEquivalent(
          planPriceMinor(config.plans[paidEnt.planId], interval, "NGN"));
      }
      if (paidEnt.provider === "stripe") {
        mrrUsdCents += monthlyEquivalent(
          planPriceMinor(config.plans[paidEnt.planId], interval, "USD"));
      }
    }
    const grantEnt = resolveEntitlement(
      config.plans, list.filter((s) => s.provider === "admin"),
      now, config.billing.graceDays);
    if (grantEnt.source === "admin") adminGrantUsers += 1;
  }

  const deltas = snapshot.previous
    ? Object.fromEntries(WINDOW_KEYS.map((k) => {
        const current = snapshot.current[k];
        const previous = snapshot.previous![k];
        const delta: AnalyticsDelta = {
          current, previous, change: current - previous,
          pctChange: previous === 0
            ? null
            : Math.round(((current - previous) / previous) * 1000) / 10,
        };
        return [k, delta];
      })) as Record<keyof AnalyticsWindowCounts, AnalyticsDelta>
    : null;

  const { totals } = snapshot;
  return {
    generatedAt: now.toISOString(),
    period: {
      key: window.key, days: window.days,
      start: window.start?.toISOString() ?? null,
      end: window.end.toISOString(),
      previousStart: window.previousStart?.toISOString() ?? null,
      previousEnd: window.previousEnd?.toISOString() ?? null,
    },
    totals,
    current: snapshot.current,
    previous: snapshot.previous,
    deltas,
    series: dailySeries(window, snapshot, now),
    scheduledPosts: {
      byStatus: breakdown(snapshot.scheduledByStatus,
        ["draft", "scheduled", "ready", "posted", "failed", "cancelled"]),
      byPlatform: breakdown(snapshot.scheduledByPlatform,
        ["tiktok", "youtube", "instagram"]),
    },
    subscriptions: {
      byPlan: breakdown(snapshot.subscriptionsByPlan, ["free", "creator", "pro"]),
      byInterval: breakdown(snapshot.subscriptionsByInterval,
        ["monthly", "annual", "none"]),
      byStatus: breakdown(snapshot.subscriptionsByStatus,
        ["active", "trialing", "past_due", "cancelled", "expired", "unpaid", "incomplete"]),
      byProvider: breakdown(snapshot.subscriptionsByProvider,
        ["paystack", "stripe", "admin"]),
    },
    workspaces: {
      total: totals.workspaces,
      seats: totals.workspaceSeats,
      distinctMembers: totals.distinctWorkspaceMembers,
      avgSeatsPerWorkspace: totals.workspaces === 0
        ? null
        : Math.round((totals.workspaceSeats / totals.workspaces) * 100) / 100,
      membersByRole: breakdown(snapshot.workspaceMembersByRole,
        ["owner", "editor", "viewer"]),
    },
    paidUsers,
    adminGrantUsers,
    conversion: {
      paidUsers,
      totalUsers: totals.users,
      rate: totals.users === 0
        ? null
        : Math.round((paidUsers / totals.users) * 10000) / 10000,
    },
    mrrEstimate: {
      ngnKobo: mrrNgnKobo, usdCents: mrrUsdCents, payingUsers: paidUsers,
      note: "Estimate from configured plan prices and live provider-paid subscriptions; annual subscriptions count as annual ÷ 12. Admin grants excluded.",
    },
    notes: [
      "First-party aggregate counts from the VidBuilder database only — no tracking pixels, cookies, or third-party analytics.",
      "Periods are whole UTC days including today; breakdowns by status/platform/plan/interval are current-state totals over all rows.",
      "Local-mode (signed-out) activity never reaches the server and is not counted.",
    ],
  };
}

/** Admin-only entry point. Role comes from ADMIN_EMAILS via auth
 * (role is promoted there); a non-admin gets 403 before any query. */
export async function adminAnalytics(
  store: Store, config: ServerConfig, user: User,
  periodKey: AnalyticsPeriodKey, now = new Date(),
): Promise<AdminAnalytics | ServiceError> {
  if (user.role !== "admin") return { status: 403, error: "Admin access only." };
  const window = analyticsWindow(periodKey, now);
  const snapshot = await store.analyticsSnapshot(window);
  return shapeAnalytics(snapshot, config, window, now);
}

// ---- CSV export of the aggregates (same numbers as the JSON) ----

const csvCell = (v: string | number | null): string => {
  if (v === null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvRow = (...cells: (string | number | null)[]) =>
  cells.map(csvCell).join(",");

export function analyticsCsv(report: AdminAnalytics): string {
  const lines: string[] = [
    csvRow("section", "metric", "value"),
    csvRow("meta", "generated_at", report.generatedAt),
    csvRow("meta", "period", report.period.key),
    csvRow("meta", "period_start_utc", report.period.start ?? "all_time"),
    csvRow("meta", "period_end_utc_exclusive", report.period.end),
    csvRow("meta", "previous_period_start_utc", report.period.previousStart),
    csvRow("meta", "previous_period_end_utc_exclusive", report.period.previousEnd),
  ];
  for (const [k, v] of Object.entries(report.totals)) {
    lines.push(csvRow("totals_all_time", k, v));
  }
  for (const k of WINDOW_KEYS) {
    lines.push(csvRow("created_in_period", k, report.current[k]));
    lines.push(csvRow("created_in_previous_period", k,
      report.previous ? report.previous[k] : null));
    const d = report.deltas?.[k];
    lines.push(csvRow("period_change", k, d ? d.change : null));
    lines.push(csvRow("period_change_pct", k, d ? d.pctChange : null));
  }
  const breakdownRows = (section: string, rec: Record<string, number>) => {
    for (const [k, v] of Object.entries(rec)) lines.push(csvRow(section, k, v));
  };
  breakdownRows("scheduled_posts_by_status_all_time", report.scheduledPosts.byStatus);
  breakdownRows("scheduled_posts_by_platform_all_time", report.scheduledPosts.byPlatform);
  breakdownRows("subscriptions_by_plan_all_time", report.subscriptions.byPlan);
  breakdownRows("subscriptions_by_interval_all_time", report.subscriptions.byInterval);
  breakdownRows("subscriptions_by_status_all_time", report.subscriptions.byStatus);
  breakdownRows("subscriptions_by_provider_all_time", report.subscriptions.byProvider);
  breakdownRows("workspace_members_by_role_all_time", report.workspaces.membersByRole);
  lines.push(
    csvRow("workspaces", "avg_seats_per_workspace", report.workspaces.avgSeatsPerWorkspace),
    csvRow("revenue", "paid_users_live", report.paidUsers),
    csvRow("revenue", "admin_grant_users_live", report.adminGrantUsers),
    csvRow("revenue", "conversion_paid_div_total_users", report.conversion.rate),
    csvRow("revenue", "mrr_estimate_ngn_kobo", report.mrrEstimate.ngnKobo),
    csvRow("revenue", "mrr_estimate_usd_cents", report.mrrEstimate.usdCents),
    csvRow("revenue", "mrr_estimate_note", report.mrrEstimate.note),
    "",
    csvRow("date_utc", "signups", "projects", "exports", "scheduled_posts"),
    ...report.series.map((r) =>
      csvRow(r.date, r.signups, r.projects, r.exports, r.scheduledPosts)),
  );
  return lines.join("\n") + "\n";
}

export const analyticsCsvFilename = (report: AdminAnalytics) =>
  `vidbuilder-analytics-${report.period.key}-${report.generatedAt.slice(0, 10)}.csv`;
