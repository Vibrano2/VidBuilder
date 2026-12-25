"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe } from "@/components/auth/account-menu";

interface Entitlement {
  planId: string; source: string; state: string; provider: string | null;
  interval: string | null;
  currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean;
  graceEndsAt: string | null;
}
interface Usage {
  planName: string;
  projects: number; maxProjects: number;
  exportsToday: number; maxExportsPerDay: number;
  storageBytes: number; maxStorageBytes: number;
  scheduledPosts: number; maxScheduledPosts: number;
}
interface BillingMe {
  entitlement: Entitlement;
  paidSubscription: Entitlement | null;
  subscriptions: {
    id: string; provider: string; plan: string; status: string;
    interval: string | null;
    currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean;
  }[];
  paymentHistory: {
    id: string; provider: string; type: string;
    metadata: Record<string, unknown>; createdAt: string;
  }[];
  providers: { paystack: boolean; stripe: boolean; paystackAnnual: boolean; stripeAnnual: boolean };
  usage: Usage;
}

const PLAN_NAME: Record<string, string> = { free: "Free", creator: "Creator", pro: "Pro" };

function stateText(ent: Entitlement): string {
  const end = ent.currentPeriodEnd
    ? new Date(ent.currentPeriodEnd).toLocaleDateString() : null;
  switch (ent.state) {
    case "admin-grant":
      return end ? `Granted by an admin until ${end}.` : "Granted by an admin (no end date).";
    case "grace":
      return `Payment failed — your plan stays active during a grace period${
        ent.graceEndsAt ? ` until ${new Date(ent.graceEndsAt).toLocaleDateString()}` : ""}. Update your payment method to avoid downgrading to Free.`;
    case "cancel-pending":
      return end
        ? `Cancelled — paid features stay until ${end}, then you move to Free. Your projects and media are never deleted.`
        : "Cancelled — paid features stay until the end of the paid period.";
    case "active":
      return end
        ? `Active (${ent.interval ?? "monthly"}) via ${ent.provider}. Renews / period ends ${end}.`
        : `Active (${ent.interval ?? "monthly"}) via ${ent.provider}.`;
    default:
      return "Free plan. The local editor is unlimited by plan quotas; cloud limits below apply signed in.";
  }
}

function UsageBar({ label, used, max, format }: {
  label: string; used: number; max: number; format?: (n: number) => string;
}) {
  const fmt = format ?? ((n: number) => String(n));
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="text-muted-foreground">{fmt(used)} / {fmt(max)}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded bg-muted">
        <div
          className={`h-full ${used >= max ? "bg-destructive" : "bg-primary"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function BillingClient() {
  const [state, setState] = useState<"loading" | "signed-out" | "unconfigured" | "ready">("loading");
  const [me, setMe] = useState<BillingMe | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  // Target interval for plan/interval changes; null = keep current.
  const [targetInterval, setTargetInterval] = useState<"monthly" | "annual" | null>(null);

  const load = useCallback(async () => {
    const probe = await fetchMe();
    if (!probe.cloudConfigured) { setState("unconfigured"); return; }
    if (!probe.user) { setState("signed-out"); return; }
    const res = await fetch("/api/billing/me").catch(() => null);
    if (!res?.ok) { setState("unconfigured"); return; }
    setMe(await res.json());
    setState("ready");
  }, []);

  useEffect(() => {
    (async () => {
      // Paystack callback: ?provider=paystack&reference=... (or trxref)
      const params = new URLSearchParams(window.location.search);
      const reference = params.get("reference") ?? params.get("trxref");
      if (params.get("provider") === "paystack" && reference) {
        const res = await fetch("/api/billing/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reference }),
        }).catch(() => null);
        const body = res ? await res.json().catch(() => ({})) : {};
        if (res?.ok) setNotice(`Payment verified — your ${PLAN_NAME[body.plan] ?? body.plan} (${body.interval ?? "monthly"}) plan is active.`);
        else setError(body.error ?? "Payment verification is still pending — refresh in a minute; webhooks also activate plans automatically.");
        window.history.replaceState({}, "", "/billing");
      } else if (params.get("checkout") === "success") {
        setNotice("Checkout complete — your plan activates as soon as the provider confirms (usually seconds). Refresh if it still shows Free.");
        window.history.replaceState({}, "", "/billing");
      } else if (params.get("checkout") === "cancelled") {
        setNotice("Checkout cancelled — nothing was charged.");
        window.history.replaceState({}, "", "/billing");
      }
      await load();
    })();
  }, [load]);

  async function act(action: string, body?: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/billing/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error ?? "That didn't work. Nothing changed."); return; }
      if (data.url) { window.location.href = data.url; return; }
      setNotice(
        action === "cancel"
          ? `Subscription will end${data.currentPeriodEnd ? ` on ${new Date(data.currentPeriodEnd).toLocaleDateString()}` : " at the end of the paid period"}. Paid time is kept.`
          : action === "change-plan"
            ? `Switched to ${PLAN_NAME[data.plan] ?? data.plan} (${data.interval ?? "monthly"}). Your provider handles proration where supported.`
            : "Plan updated.");
      await load();
    } catch {
      setError("That didn't work. Nothing changed.");
    } finally {
      setBusy("");
    }
  }

  if (state === "loading") return <LoadingSkeleton label="Loading billing…" />;

  if (state === "unconfigured") {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm leading-6 text-muted-foreground">
        <p className="font-medium text-foreground">Paid plans are not open yet.</p>
        <p className="mt-2">
          There is nothing to buy and no payment method on file. The{" "}
          <Link href="/editor" className="vb-link underline underline-offset-4">free beta editor</Link> is free
          with no account, and beta cloud accounts are free. See{" "}
          <Link href="/pricing" className="vb-link underline underline-offset-4">Pricing</Link> for the
          Creator and Pro tiers, or <Link href="/#early-access" className="vb-link underline underline-offset-4">join the waitlist</Link>.
        </p>
        {notice && <p className="mt-2">{notice}</p>}
        {error && <p className="mt-2 text-destructive">{error}</p>}
      </div>
    );
  }

  if (state === "signed-out") {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm leading-6 text-muted-foreground">
        <p className="font-medium text-foreground">Sign in to see your plan and usage.</p>
        <p className="mt-2">
          Billing applies to cloud accounts only — the local editor needs no
          account and is not limited by plan quotas.
        </p>
        <Button asChild className="mt-4">
          <Link href="/login?next=/billing">Sign in</Link>
        </Button>
      </div>
    );
  }

  if (!me) return null;
  const ent = me.entitlement;
  // The provider-paid subscription (also underneath an admin grant) is
  // what change/cancel acts on.
  const paidEnt = me.paidSubscription
    ?? (ent.planId !== "free" && ent.source === "subscription" ? ent : null);
  const paid = paidEnt !== null;
  const otherPlan = paidEnt?.planId === "creator" ? "pro" : "creator";
  const currentInterval = paidEnt?.interval ?? "monthly";
  const changeInterval = targetInterval ?? currentInterval;
  const annualOpen = paidEnt?.provider === "paystack"
    ? me.providers.paystackAnnual : me.providers.stripeAnnual;

  return (
    <div className="space-y-6">
      {notice && <p className="rounded-lg border border-border bg-card p-4 text-sm">{notice}</p>}
      {error && <p className="rounded-lg border border-border bg-card p-4 text-sm text-destructive">{error}</p>}

      <section className="rounded-xl border border-border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-2xl">
              {PLAN_NAME[ent.planId] ?? ent.planId} plan
              {ent.source === "subscription" && ent.interval && (
                <span className="text-base font-normal text-muted-foreground">
                  {" "}· {ent.interval === "annual" ? "Annual" : "Monthly"}
                </span>
              )}
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">{stateText(ent)}</p>
            {ent.source === "admin" && paidEnt && (
              <p className="mt-1 max-w-xl text-sm text-muted-foreground">
                You also have a paid {PLAN_NAME[paidEnt.planId] ?? paidEnt.planId}{" "}
                ({paidEnt.interval ?? "monthly"}) subscription via {paidEnt.provider} —
                it keeps billing until cancelled below.
              </p>
            )}
          </div>
          {ent.planId === "free" && (me.providers.paystack || me.providers.stripe) && (
            <Button asChild><Link href="/pricing">Upgrade</Link></Button>
          )}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <UsageBar label="Cloud projects" used={me.usage.projects} max={me.usage.maxProjects} />
          <UsageBar label="Exports today" used={me.usage.exportsToday} max={me.usage.maxExportsPerDay} />
          <UsageBar
            label="Cloud storage"
            used={me.usage.storageBytes} max={me.usage.maxStorageBytes}
            format={(n) => `${(n / 1048576).toFixed(1)} MB`}
          />
          <UsageBar label="Scheduled posts (active)" used={me.usage.scheduledPosts} max={me.usage.maxScheduledPosts} />
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Over a limit after a downgrade? Existing projects, media, and
          schedule entries stay readable and exportable — only creating new
          ones is blocked until you are back under the limit or upgrade.
          AI assist is bring-your-own-key on every plan.
        </p>

        {paid && paidEnt && (
          <div className="mt-6 space-y-3">
            {!paidEnt.cancelAtPeriodEnd && (
              <>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Billing interval">
                  <span className="text-sm text-muted-foreground">Billing:</span>
                  {(["monthly", "annual"] as const).map((i) => (
                    <Button
                      key={i} size="sm"
                      variant={changeInterval === i ? "default" : "outline"}
                      aria-pressed={changeInterval === i}
                      disabled={busy !== "" || (i === "annual" && !annualOpen && currentInterval !== "annual")}
                      onClick={() => setTargetInterval(i)}
                    >
                      {i === "monthly" ? "Monthly" : "Annual — 2 months free"}
                    </Button>
                  ))}
                  {changeInterval !== currentInterval && (
                    <Button
                      variant="outline" disabled={busy !== ""}
                      onClick={() => act("change-plan",
                        { plan: paidEnt.planId, interval: changeInterval },
                        `Switch to ${changeInterval} billing? Your provider handles proration where supported; the paid period may reset.`)}
                    >
                      {busy === "change-plan" ? "Switching…" : `Switch to ${changeInterval}`}
                    </Button>
                  )}
                </div>
                {currentInterval !== "annual" && !annualOpen && (
                  <p className="text-xs text-muted-foreground">
                    Annual billing is not open yet for {paidEnt.provider} on
                    this deployment.
                  </p>
                )}
                {paidEnt.provider === "paystack" && (
                  <p className="text-xs text-muted-foreground">
                    Paystack plan/interval changes aren&apos;t automatic here:
                    cancel (paid time is kept), then subscribe to the new
                    plan/interval after the period ends so you are never
                    double-charged.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline" disabled={busy !== ""}
                    onClick={() => act("change-plan",
                      { plan: otherPlan, interval: changeInterval },
                      `Switch to ${PLAN_NAME[otherPlan]} (${changeInterval})? Your provider handles proration where supported.`)}
                  >
                    {busy === "change-plan" ? "Switching…" : `Switch to ${PLAN_NAME[otherPlan]} (${changeInterval})`}
                  </Button>
                  <Button
                    variant="outline" disabled={busy !== ""}
                    onClick={() => act("cancel", {},
                      "Cancel at the end of the paid period? Paid features stay until then, and nothing is deleted.")}
                  >
                    {busy === "cancel" ? "Cancelling…" : "Cancel subscription"}
                  </Button>
                </div>
              </>
            )}
            {paidEnt.provider === "stripe" && (
              <Button variant="ghost" disabled={busy !== ""} onClick={() => act("portal")}>
                {busy === "portal" ? "Opening…" : "Stripe customer portal"}
              </Button>
            )}
          </div>
        )}
        {ent.source === "admin" && (
          <p className="mt-4 text-sm text-muted-foreground">
            This plan was granted by an admin. To change it, contact the VidBuilder team.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="font-heading text-xl">Payment history</h2>
        {me.paymentHistory.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No payments yet. Receipts and invoices are issued by Paystack/Stripe
            to your email when you subscribe.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-border text-sm">
            {me.paymentHistory.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {e.provider} · {e.type}
                  {typeof e.metadata?.interval === "string" && <> · {e.metadata.interval}</>}
                  {typeof e.metadata?.plan === "string" && <> · {PLAN_NAME[e.metadata.plan] ?? e.metadata.plan}</>}
                </span>
                <span className="text-muted-foreground">
                  {new Date(e.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
