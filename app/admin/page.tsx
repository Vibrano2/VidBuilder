"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe } from "@/components/auth/account-menu";
import { AnalyticsPanel } from "@/components/admin/analytics-panel";

interface AdminBilling {
  subscribers: {
    id: string; userId: string; userEmail: string; provider: string;
    plan: string; status: string; interval: string | null; currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  }[];
  mrrEstimate: { ngnKobo: number; usdCents: number; note: string };
  recentEvents: { id: string; provider: string; type: string; createdAt: string }[];
  recentAdminActions: {
    id: string; action: string; targetUserId: string | null;
    reason: string | null; createdAt: string;
  }[];
}

interface AdminUser {
  id: string; email: string; role: string; suspended: boolean;
  suspendReason: string | null; createdAt: string; lastLoginAt: string | null;
  projectCount: number; exportCount: number; storageBytes: number;
}

export default function AdminPage() {
  const [state, setState] = useState<"loading" | "denied" | "ready">("loading");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState("");
  const [billing, setBilling] = useState<AdminBilling | null>(null);

  const load = useCallback(async (): Promise<{ state: "denied" | "ready"; users: AdminUser[]; billing: AdminBilling | null }> => {
    const me = await fetchMe();
    if (!me.user || me.user.role !== "admin") return { state: "denied", users: [], billing: null };
    const res = await fetch("/api/admin/users");
    if (!res.ok) return { state: "denied", users: [], billing: null };
    const data = await res.json();
    const billingRes = await fetch("/api/admin/billing").catch(() => null);
    const billingData = billingRes?.ok ? await billingRes.json() : null;
    return { state: "ready", users: data.users ?? [], billing: billingData };
  }, []);

  useEffect(() => {
    load().then((r) => { setUsers(r.users); setState(r.state); setBilling(r.billing); });
  }, [load]);

  const toggleSuspend = async (u: AdminUser) => {
    let reason: string | null = null;
    if (!u.suspended) {
      reason = window.prompt(`Suspend ${u.email}? Enter a reason (required):`) ?? null;
      if (!reason) return;
    } else if (!window.confirm(`Unsuspend ${u.email}?`)) return;
    setError("");
    const res = await fetch(`/api/admin/users/${u.id}/suspend`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suspended: !u.suspended, reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Action failed.");
    else load().then((r) => { setUsers(r.users); setState(r.state); setBilling(r.billing); });
  };

  if (state === "loading") return <LoadingSkeleton label="Loading…" className="mx-auto w-full max-w-6xl px-4 py-6" />;
  if (state === "denied") {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-heading text-2xl">Admin access only</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This page is for VidBuilder admins. <Link href="/login" className="vb-link underline underline-offset-4">Sign in</Link> with
          an admin email, or head back to the <Link href="/editor" className="vb-link underline underline-offset-4">editor</Link>.
        </p>
      </div>
    );
  }
  const grantPlan = async (u: AdminUser) => {
    const plan = window.prompt(
      `Grant plan to ${u.email}: enter creator, pro, or free (revoke grant):`, "creator");
    if (!plan) return;
    const normalized = plan.trim().toLowerCase();
    if (!["creator", "pro", "free"].includes(normalized)) {
      setError("Plan must be creator, pro, or free.");
      return;
    }
    let days: number | null = null;
    if (normalized !== "free") {
      const daysRaw = window.prompt("Grant length in days (blank = no end date):", "30");
      if (daysRaw === null) return;
      days = daysRaw.trim() ? Number(daysRaw) : null;
      if (days !== null && (!Number.isFinite(days) || days <= 0)) {
        setError("Days must be a positive number.");
        return;
      }
    }
    const reason = window.prompt("Reason (required, audit-logged):");
    if (!reason) return;
    setError("");
    const res = await fetch(`/api/admin/users/${u.id}/plan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: normalized, days, reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Plan grant failed.");
    else load().then((r) => { setUsers(r.users); setState(r.state); setBilling(r.billing); });
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <h1 className="font-heading text-3xl">Admin</h1>
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      <AnalyticsPanel />
      <h2 className="mt-10 font-heading text-2xl">Users ({users.length})</h2>
      <div className="mt-4 overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40">
            <tr>
              <th className="px-3 py-2">Email</th><th className="px-3 py-2">Role</th>
              <th className="px-3 py-2">Projects</th><th className="px-3 py-2">Exports</th>
              <th className="px-3 py-2">Storage</th><th className="px-3 py-2">Joined</th>
              <th className="px-3 py-2">Status</th><th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-border">
                <td className="px-3 py-2">{u.email}</td>
                <td className="px-3 py-2">{u.role}</td>
                <td className="px-3 py-2">{u.projectCount}</td>
                <td className="px-3 py-2">{u.exportCount}</td>
                <td className="px-3 py-2">{(u.storageBytes / 1048576).toFixed(1)} MB</td>
                <td className="px-3 py-2">{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="px-3 py-2">{u.suspended ? `Suspended${u.suspendReason ? `: ${u.suspendReason}` : ""}` : "Active"}</td>
                <td className="px-3 py-2">
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => grantPlan(u)}>
                      Plan
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => toggleSuspend(u)}>
                      {u.suspended ? "Unsuspend" : "Suspend"}
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr><td className="px-3 py-4 text-muted-foreground" colSpan={8}>No users yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <h2 className="mt-10 font-heading text-2xl">Billing</h2>
      {!billing ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Billing data unavailable (cloud database not configured, or migrations
          003/004 not applied yet).
        </p>
      ) : (
        <div className="mt-4 space-y-6">
          <p className="text-sm text-muted-foreground">
            MRR estimate: ₦{(billing.mrrEstimate.ngnKobo / 100).toLocaleString()} (Paystack) ·{" "}
            ${(billing.mrrEstimate.usdCents / 100).toLocaleString()} (Stripe).{" "}
            {billing.mrrEstimate.note}
          </p>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-3 py-2">User</th><th className="px-3 py-2">Provider</th>
                  <th className="px-3 py-2">Plan</th><th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Period end</th>
                </tr>
              </thead>
              <tbody>
                {billing.subscribers.map((sub) => (
                  <tr key={sub.id} className="border-t border-border">
                    <td className="px-3 py-2">{sub.userEmail}</td>
                    <td className="px-3 py-2">{sub.provider}</td>
                    <td className="px-3 py-2">{sub.plan}{sub.interval ? ` (${sub.interval})` : ""}</td>
                    <td className="px-3 py-2">
                      {sub.status}{sub.cancelAtPeriodEnd ? " (cancels at period end)" : ""}
                    </td>
                    <td className="px-3 py-2">
                      {sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString() : "—"}
                    </td>
                  </tr>
                ))}
                {billing.subscribers.length === 0 && (
                  <tr><td className="px-3 py-4 text-muted-foreground" colSpan={5}>No subscriptions or grants yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <section>
              <h3 className="font-semibold">Recent payment events</h3>
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {billing.recentEvents.slice(0, 15).map((e) => (
                  <li key={e.id}>{e.provider} · {e.type} · {new Date(e.createdAt).toLocaleString()}</li>
                ))}
                {billing.recentEvents.length === 0 && <li>None yet.</li>}
              </ul>
            </section>
            <section>
              <h3 className="font-semibold">Recent admin actions</h3>
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {billing.recentAdminActions.slice(0, 15).map((a) => (
                  <li key={a.id}>
                    {a.action}{a.reason ? `: ${a.reason}` : ""} · {new Date(a.createdAt).toLocaleString()}
                  </li>
                ))}
                {billing.recentAdminActions.length === 0 && <li>None yet.</li>}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
