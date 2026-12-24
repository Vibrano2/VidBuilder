"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchMe } from "@/components/auth/account-menu";
import {
  formatNgn, formatUsd, planFeatureLines, planPriceMinor,
  type BillingInterval, type PlanDef, type PlanId,
} from "@/lib/billing/plans";

export interface PricingData {
  pricingFinal: boolean;
  paymentsOpen: boolean;
  providers: {
    paystack: boolean; stripe: boolean;
    paystackAnnual: boolean; stripeAnnual: boolean;
  };
  plans: PlanDef[];
}

export function PricingClient({ data }: { data: PricingData }) {
  const router = useRouter();
  const both = data.providers.paystack && data.providers.stripe;
  const [currency, setCurrency] = useState<"NGN" | "USD">(
    data.providers.paystack ? "NGN" : "USD");
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");

  useEffect(() => { fetchMe().then((me) => setSignedIn(Boolean(me.user))); }, []);

  const provider = currency === "NGN" ? "paystack" : "stripe";
  // Annual purchase needs the annual plan codes/price IDs for the chosen
  // provider; monthly can be open while annual is not.
  const annualAvailable = currency === "NGN"
    ? data.providers.paystackAnnual : data.providers.stripeAnnual;
  const intervalAvailable = interval === "monthly" || annualAvailable;

  async function checkout(plan: PlanId) {
    setError("");
    if (!signedIn) {
      router.push("/login?next=/pricing");
      return;
    }
    setBusy(plan);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, plan, interval }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        setError(body.error ?? "Checkout could not start. Nothing was charged.");
        return;
      }
      window.location.assign(body.url);
    } catch {
      setError("Checkout could not start. Nothing was charged.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      {!data.paymentsOpen && (
        <div className="vb-enter mx-auto mb-10 max-w-3xl rounded-lg border border-border bg-card px-5 py-4 text-center text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Beta — payments opening soon.</span>{" "}
          Prices below are final, but paid plans are not open on this
          deployment yet, so nothing can be bought here today. The editor
          is free to use locally with no account, and beta cloud accounts
          are free. Team-workspace seats are open at the Creator level
          during the beta, since there is no way to upgrade yet.
        </div>
      )}

      <div className="mb-4 flex justify-center gap-2" role="group" aria-label="Billing interval">
        {(["monthly", "annual"] as const).map((i) => (
          <Button
            key={i} size="sm"
            variant={interval === i ? "default" : "outline"}
            aria-pressed={interval === i}
            onClick={() => setInterval(i)}
          >
            {i === "monthly" ? "Monthly" : "Annual — 2 months free"}
          </Button>
        ))}
      </div>
      <p className="mb-8 text-center text-sm text-muted-foreground">
        Annual billing is 10× the monthly price, charged once a year.
        {data.paymentsOpen && interval === "annual" && !annualAvailable && (
          <> Annual billing is not open yet for{" "}
            {currency === "NGN" ? "Paystack (NGN)" : "Stripe (USD)"} on this
            deployment — monthly billing is unaffected.</>
        )}
      </p>

      {data.paymentsOpen && both && (
        <div className="mb-8 flex justify-center gap-2">
          {(["NGN", "USD"] as const).map((c) => (
            <Button
              key={c} size="sm"
              variant={currency === c ? "default" : "outline"}
              onClick={() => setCurrency(c)}
            >
              {c === "NGN" ? "₦ Naira (Paystack)" : "$ USD (Stripe)"}
            </Button>
          ))}
        </div>
      )}

      {error && <p className="mb-6 text-center text-sm text-destructive">{error}</p>}

      <div className="grid gap-6 md:grid-cols-3">
        {data.plans.map((plan, i) => (
          <section
            key={plan.id}
            style={{ animationDelay: `${i * 90}ms` }}
            className={`vb-enter vb-card flex flex-col rounded-xl border bg-card p-6 ${
              plan.id === "creator" ? "border-primary" : "border-border"}`}
          >
            <h2 className="font-heading text-2xl">{plan.name}</h2>
            <p className="mt-2 min-h-10 text-sm text-muted-foreground">{plan.blurb}</p>
            <p className="mt-4 text-3xl font-bold">
              {plan.id === "free"
                ? "Free"
                : !data.paymentsOpen || currency === "NGN"
                  ? formatNgn(planPriceMinor(plan, interval, "NGN"))
                  : formatUsd(planPriceMinor(plan, interval, "USD"))}
              {plan.id !== "free" && (
                <span className="text-sm font-normal text-muted-foreground">
                  {" "}/ {interval === "annual" ? "year" : "month"}
                </span>
              )}
            </p>
            {plan.id !== "free" && interval === "annual" && (
              <p className="mt-1 text-xs text-muted-foreground">
                {(!data.paymentsOpen || currency === "NGN"
                  ? formatNgn(Math.round(plan.annualPriceNgnKobo / 12))
                  : formatUsd(Math.round(plan.annualPriceUsdCents / 12)))}
                {" "}/ month equivalent, billed annually (2 months free)
              </p>
            )}
            {!data.paymentsOpen && plan.id !== "free" && (
              <p className="mt-1 text-xs text-muted-foreground">
                or {formatUsd(planPriceMinor(plan, interval, "USD"))}
                {" "}/ {interval === "annual" ? "year" : "month"}
              </p>
            )}
            <ul className="mt-6 flex-1 space-y-2 text-sm text-muted-foreground">
              {planFeatureLines(plan).map((line) => (
                <li key={line} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <div className="mt-8">
              {plan.id === "free" ? (
                <Button asChild className="w-full" variant="outline">
                  <Link href="/editor">Open the free editor</Link>
                </Button>
              ) : data.paymentsOpen && intervalAvailable ? (
                <Button
                  className="w-full"
                  disabled={busy === plan.id}
                  onClick={() => checkout(plan.id)}
                >
                  {busy === plan.id
                    ? "Starting checkout…"
                    : signedIn
                      ? `Subscribe to ${plan.name} (${interval})`
                      : `Sign in to subscribe`}
                </Button>
              ) : data.paymentsOpen ? (
                <Button className="w-full" variant="outline" disabled>
                  Annual billing opening soon
                </Button>
              ) : (
                <Button className="w-full" variant="outline" disabled>
                  Payments opening soon
                </Button>
              )}
            </div>
          </section>
        ))}
      </div>

      <div className="mx-auto mt-12 max-w-3xl space-y-3 text-sm leading-6 text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">AI is bring-your-own-key on every plan.</span>{" "}
          Script, voice, and caption-timing AI runs on your own OpenAI,
          Gemini, or ElevenLabs key and is billed by that provider to you.
          VidBuilder does not sell AI credits, on Free or paid plans.
        </p>
        <p>
          Paid plans raise <em>cloud</em> limits (projects, storage, exports,
          scheduling queue) and unlock bulk queueing, 1080-tier signed-in
          export, and all templates. The local editor — projects in your
          browser, no account — stays free and is not limited by plan quotas.
        </p>
        <p>
          Checkout is hosted by {data.providers.stripe && !data.providers.paystack
            ? "Stripe" : data.providers.paystack && !data.providers.stripe
              ? "Paystack" : "Paystack (NGN) or Stripe (USD)"} — card details
          never touch VidBuilder. Monthly plans renew monthly and annual
          plans renew yearly at the annual price, until cancelled. Cancel
          anytime from{" "}
          <Link href="/billing" className="underline">Billing</Link>; paid time
          is kept until the end of the paid period (the full year on annual),
          and downgrading never deletes your projects or media. One paid
          subscription per account — switch plan or interval from Billing
          instead of subscribing twice.
        </p>
      </div>
    </div>
  );
}
