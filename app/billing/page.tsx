import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { BillingClient } from "@/components/billing/billing-client";

export const metadata: Metadata = {
  title: "Billing",
  description:
    "Your VidBuilder plan, cloud usage, subscription controls, and payment history. Paid plans are in beta; AI assist stays bring-your-own-key.",
};

export default function BillingPage() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="container max-w-4xl py-16 md:py-24">
          <h1 className="font-heading text-4xl md:text-5xl">Billing</h1>
          <p className="mt-4 max-w-2xl leading-normal text-muted-foreground">
            Your plan, cloud usage, and subscription controls.
          </p>
          <div className="mt-10">
            <BillingClient />
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
