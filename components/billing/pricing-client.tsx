"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchMe } from "@/components/auth/account-menu";
import {
  formatNgn, formatUsd, planFeatureLines,
  type PlanDef, type PlanId,
} from "@/lib/billing/plans";

export interface PricingData {
  pricingFinal: boolean;
  providers: { paystack: boolean; stripe: boolean };
  plans: PlanDef[];
}

export function PricingClient({ data }: { data: PricingData }) {
  const both = data.providers.paystack && data.providers.stripe;
  const [currency, setCurrency] = useState<"NGN" | "USD">(
    data.providers.paystack ? "NGN" : "USD");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");

  useEffect(() => { fetchMe().then((me) => setSignedIn(Boolean(me.user))); }, []);

  const provider = currency === "NGN" ? "paystack" : "stripe";

  async function checkout(plan: PlanId) {
    setError("");
    if (!signedIn) {
      window.location.href = "/login?next=/pricing";
      return;
    }
    setBusy(plan);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, plan }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        setError(body.error ?? "Checkout could not start. Nothing was charged.");
        return;
      }
      window.location.href = body.url;
    } catch {
      setError("Checkout could not start. Nothing was charged.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      {!data.pricingFinal && (
        <div className="mx-auto mb-10 max-w-3xl rounded-lg border border-border bg-card px-5 py-4 text-center text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Beta — pricing is not final yet.</span>{" "}
          Paid plans are not open on this deployment, so no prices are shown
          and nothing can be bought here yet. The editor is free to use
          locally with no account, and beta cloud accounts are free.
          Plan limits below are the current beta defaults and may change
          before paid plans open.
        </div>
      )}

      {data.pricingFinal && both && (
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
        {data.plans.map((plan) => (
          <section
            key={plan.id}
            className={`flex flex-col rounded-xl border bg-card p-6 ${
              plan.id === "creator" ? "border-primary" : "border-border"}`}
          >
            <h2 className="font-heading text-2xl">{plan.name}</h2>
            <p className="mt-2 min-h-10 text-sm text-muted-foreground">{plan.blurb}</p>
            <p className="mt-4 text-3xl font-bold">
              {!data.pricingFinal
                ? plan.id === "free" ? "Free" : "—"
                : plan.id === "free"
                  ? "Free"
                  : currency === "NGN"
                    ? formatNgn(plan.priceNgnKobo)
                    : formatUsd(plan.priceUsdCents)}
              {data.pricingFinal && plan.id !== "free" && (
                <span className="text-sm font-normal text-muted-foreground"> / month</span>
              )}
            </p>
            {!data.pricingFinal && plan.id !== "free" && (
              <p className="mt-1 text-xs text-muted-foreground">Price to be announced</p>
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
              ) : data.pricingFinal ? (
                <Button
                  className="w-full"
                  disabled={busy === plan.id}
                  onClick={() => checkout(plan.id)}
                >
                  {busy === plan.id
                    ? "Starting checkout…"
                    : signedIn
                      ? `Subscribe to ${plan.name}`
                      : `Sign in to subscribe`}
                </Button>
              ) : (
                <Button className="w-full" variant="outline" disabled>
                  Not open yet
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
          scheduling queue) and unlock bulk queueing, 1080×1920 signed-in
          export, and all templates. The local editor — projects in your
          browser, no account — stays free and is not limited by plan quotas.
        </p>
        <p>
          Checkout is hosted by {data.providers.stripe && !data.providers.paystack
            ? "Stripe" : data.providers.paystack && !data.providers.stripe
              ? "Paystack" : "Paystack (NGN) or Stripe (USD)"} — card details
          never touch VidBuilder. Cancel anytime from{" "}
          <Link href="/billing" className="underline">Billing</Link>; paid time
          is kept until the end of the period, and downgrading never deletes
          your projects or media.
        </p>
      </div>
    </div>
  );
}
