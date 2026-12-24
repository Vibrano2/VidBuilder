"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** Slice 7 admin analytics panel. First-party aggregate counts from
 * /api/admin/analytics (real DB tables only, no tracking). Charts are
 * hand-rolled inline SVG/CSS — no chart library. */

type PeriodKey = "7d" | "30d" | "90d" | "all";
const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "all", label: "All time" },
];

interface Delta { current: number; previous: number; change: number; pctChange: number | null }
interface WindowCounts {
  signups: number; projects: number; exports: number;
  scheduledPosts: number; subscriptions: number; workspaces: number;
}
interface Analytics {
  generatedAt: string;
  period: { key: PeriodKey; days: number | null; start: string | null; end: string };
  totals: {
    users: number; suspendedUsers: number; projects: number;
    personalProjects: number; workspaceProjects: number; exports: number;
    scheduledPosts: number; subscriptions: number; workspaces: number;
    workspaceSeats: number; distinctWorkspaceMembers: number;
  };
  current: WindowCounts;
  previous: WindowCounts | null;
  deltas: Record<keyof WindowCounts, Delta> | null;
  series: { date: string; signups: number; projects: number; exports: number; scheduledPosts: number }[];
  scheduledPosts: { byStatus: Record<string, number>; byPlatform: Record<string, number> };
  subscriptions: {
    byPlan: Record<string, number>; byInterval: Record<string, number>;
    byStatus: Record<string, number>; byProvider: Record<string, number>;
  };
  workspaces: {
    total: number; seats: number; distinctMembers: number;
    avgSeatsPerWorkspace: number | null; membersByRole: Record<string, number>;
  };
  paidUsers: number;
  adminGrantUsers: number;
  conversion: { paidUsers: number; totalUsers: number; rate: number | null };
  mrrEstimate: { ngnKobo: number; usdCents: number; payingUsers: number; note: string };
  notes: string[];
}

const SERIES = [
  { key: "signups", label: "Signups", color: "var(--chart-1)" },
  { key: "projects", label: "Projects", color: "var(--chart-2)" },
  { key: "exports", label: "Exports", color: "var(--chart-3)" },
  { key: "scheduledPosts", label: "Scheduled posts", color: "var(--chart-4)" },
] as const;

function deltaText(d: Delta | undefined, days: number | null): string {
  if (!d || days === null) return "all-time";
  const sign = d.change > 0 ? "+" : "";
  const pct = d.pctChange === null
    ? `previous ${days} days: ${d.previous}`
    : `${sign}${d.pctChange}% vs previous ${days} days`;
  return `${sign}${d.change} (${pct})`;
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-border p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-3xl">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function Breakdown({ title, data }: { title: string; data: Record<string, number> }) {
  const entries = Object.entries(data);
  const max = Math.max(0, ...entries.map(([, v]) => v));
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-2 space-y-1.5 text-sm">
        {entries.map(([k, v]) => (
          <li key={k} className="flex items-center gap-2">
            <span className="w-28 shrink-0 capitalize text-muted-foreground">
              {k.replace(/_/g, " ")}
            </span>
            <span className="h-2 flex-1 overflow-hidden rounded bg-muted/60">
              <span
                className="block h-full rounded bg-primary/70"
                style={{ width: max === 0 ? "0%" : `${(v / max) * 100}%` }}
              />
            </span>
            <span className="w-10 shrink-0 text-right tabular-nums">{v}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SeriesChart({ data }: { data: Analytics }) {
  const W = 720, H = 220, PAD = { l: 36, r: 8, t: 10, b: 24 };
  const innerW = W - PAD.l - PAD.r, innerH = H - PAD.t - PAD.b;
  const max = Math.max(1, ...data.series.flatMap((r) => SERIES.map((s) => r[s.key])));
  const x = (i: number) =>
    PAD.l + (data.series.length <= 1 ? innerW / 2 : (i / (data.series.length - 1)) * innerW);
  const y = (v: number) => PAD.t + innerH - (v / max) * innerH;
  const summary = SERIES.map(
    (s) => `${s.label} ${data.series.reduce((sum, r) => sum + r[s.key], 0)}`,
  ).join(", ");
  return (
    <div>
      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 rounded" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img"
        aria-label={`Daily activity chart (UTC): ${summary}.`}
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line
              x1={PAD.l} x2={W - PAD.r} y1={y(max * f)} y2={y(max * f)}
              className="stroke-border" strokeWidth="1"
            />
            <text x={PAD.l - 6} y={y(max * f) + 4} textAnchor="end"
              className="fill-muted-foreground" fontSize="11">
              {Math.round(max * f)}
            </text>
          </g>
        ))}
        {SERIES.map((s) => data.series.length <= 1 ? (
          <circle key={s.key} cx={x(0)} cy={y(data.series[0]?.[s.key] ?? 0)}
            r="3.5" fill={s.color} />
        ) : (
          <polyline key={s.key} fill="none" stroke={s.color} strokeWidth="2"
            strokeLinejoin="round" strokeLinecap="round"
            points={data.series.map((r, i) => `${x(i)},${y(r[s.key])}`).join(" ")} />
        ))}
        <text x={PAD.l} y={H - 6} className="fill-muted-foreground" fontSize="11">
          {data.series[0]?.date ?? ""}
        </text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end"
          className="fill-muted-foreground" fontSize="11">
          {data.series[data.series.length - 1]?.date ?? ""}
        </text>
      </svg>
      <details className="mt-1 text-sm">
        <summary className="cursor-pointer text-muted-foreground">Daily data table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="px-3 py-2">Date (UTC)</th>
                {SERIES.map((s) => <th key={s.key} className="px-3 py-2">{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.series.map((r) => (
                <tr key={r.date} className="border-t border-border">
                  <td className="px-3 py-1.5">{r.date}</td>
                  {SERIES.map((s) => (
                    <td key={s.key} className="px-3 py-1.5 tabular-nums">{r[s.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function AnalyticsPanel() {
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/analytics?period=${period}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setData(null);
          setError(body.error
            ?? "Analytics unavailable (cloud database not configured, or migrations not applied yet).");
        } else {
          setData(body as Analytics);
          setError("");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setError("Analytics unavailable (request failed).");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [period]);

  const empty = data !== null
    && data.totals.users === 0 && data.totals.projects === 0
    && data.totals.exports === 0 && data.totals.scheduledPosts === 0;

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-2xl">Analytics</h2>
        <div className="flex flex-wrap items-center gap-2">
          {PERIODS.map((p) => (
            <Button
              key={p.key} size="sm"
              variant={period === p.key ? "default" : "outline"}
              onClick={() => { setLoading(true); setPeriod(p.key); }}
              aria-pressed={period === p.key}
            >
              {p.label}
            </Button>
          ))}
          <Button asChild size="sm" variant="outline">
            <a href={`/api/admin/analytics?period=${period}&format=csv`}>
              Download CSV
            </a>
          </Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        First-party aggregate counts from the VidBuilder database only — no
        tracking pixels, cookies, or third-party analytics. Periods are whole
        UTC days including today; local-mode (signed-out) activity is never
        uploaded and is not counted.
      </p>

      {loading && (
        <p className="mt-4 text-sm text-muted-foreground">
          {data ? "Updating analytics…" : "Loading analytics…"}
        </p>
      )}
      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
      {data && (
        <div className="mt-4 space-y-8">
          {empty && (
            <p className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              No cloud activity recorded yet — every count below is a real zero
              from the database, not sample data.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Signups in period" value={String(data.current.signups)}
              sub={deltaText(data.deltas?.signups, data.period.days)} />
            <Kpi label="Projects created" value={String(data.current.projects)}
              sub={deltaText(data.deltas?.projects, data.period.days)} />
            <Kpi label="Exports" value={String(data.current.exports)}
              sub={deltaText(data.deltas?.exports, data.period.days)} />
            <Kpi label="Scheduled posts created" value={String(data.current.scheduledPosts)}
              sub={deltaText(data.deltas?.scheduledPosts, data.period.days)} />
          </div>

          <div>
            <h3 className="font-semibold">Daily activity (UTC)</h3>
            <div className="mt-2 rounded-lg border border-border p-4">
              <SeriesChart data={data} />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Total users" value={String(data.totals.users)}
              sub={`${data.totals.suspendedUsers} suspended`} />
            <Kpi label="Paid conversion"
              value={data.conversion.rate === null
                ? "—" : `${(data.conversion.rate * 100).toFixed(1)}%`}
              sub={data.conversion.rate === null
                ? "no users yet"
                : `${data.paidUsers} paying of ${data.conversion.totalUsers} users (admin grants excluded)`} />
            <Kpi label="MRR estimate"
              value={`₦${(data.mrrEstimate.ngnKobo / 100).toLocaleString()} · $${(data.mrrEstimate.usdCents / 100).toLocaleString()}`}
              sub={data.mrrEstimate.note} />
            <Kpi label="Workspaces" value={String(data.workspaces.total)}
              sub={`${data.workspaces.seats} seats · ${data.workspaces.distinctMembers} members${
                data.workspaces.avgSeatsPerWorkspace === null
                  ? "" : ` · avg ${data.workspaces.avgSeatsPerWorkspace} seats`}`} />
          </div>

          <p className="text-sm text-muted-foreground">
            All-time totals: {data.totals.projects} projects (
            {data.totals.personalProjects} personal, {data.totals.workspaceProjects}{" "}
            workspace), {data.totals.exports} exports, {data.totals.scheduledPosts}{" "}
            scheduled posts, {data.totals.subscriptions} subscription rows,{" "}
            {data.adminGrantUsers} user(s) on a live admin grant,{" "}
            {data.current.subscriptions} subscription(s) and {data.current.workspaces}{" "}
            workspace(s) created in this period
            {data.deltas
              ? ` (subscriptions ${deltaText(data.deltas.subscriptions, data.period.days)}; workspaces ${deltaText(data.deltas.workspaces, data.period.days)})`
              : ""}.
          </p>

          <div className="grid gap-6 md:grid-cols-2">
            <Breakdown title="Scheduled posts by status (all time)" data={data.scheduledPosts.byStatus} />
            <Breakdown title="Scheduled posts by platform (all time)" data={data.scheduledPosts.byPlatform} />
            <Breakdown title="Subscriptions by plan (all time)" data={data.subscriptions.byPlan} />
            <Breakdown title="Subscriptions by interval (all time; none = admin grant)" data={data.subscriptions.byInterval} />
            <Breakdown title="Subscriptions by status (all time)" data={data.subscriptions.byStatus} />
            <Breakdown title="Subscriptions by provider (all time)" data={data.subscriptions.byProvider} />
            <Breakdown title="Workspace members by role (all time)" data={data.workspaces.membersByRole} />
          </div>
        </div>
      )}
    </section>
  );
}
