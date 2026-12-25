import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { PricingClient } from "@/components/billing/pricing-client";
import { getConfig } from "@/lib/server/config";
import { publicPlans } from "@/lib/server/billing";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "VidBuilder plans: free local editor and beta cloud account; Creator and Pro raise cloud limits. AI assist is bring-your-own-key on every plan. Creator ₦4,900/$7 monthly or ₦49,000/$70 annual; Pro ₦12,900/$15 monthly or ₦129,000/$150 annual (annual = 2 months free).",
};

// Reads env config (provider availability + final prices) per request.
export const dynamic = "force-dynamic";

export default function PricingPage() {
  const data = publicPlans(getConfig());
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="container max-w-6xl py-16 md:py-24">
          <h1 className="font-heading text-4xl md:text-5xl">Pricing</h1>
          <p className="mt-4 max-w-2xl leading-normal text-muted-foreground sm:text-lg">
            Try the free beta editor in your browser — no account needed.
            Paid plans (not open yet) raise cloud limits, monthly or
            annual with two months free.
          </p>
          <div className="mt-12">
            <PricingClient data={data} />
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
