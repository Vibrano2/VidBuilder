import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ScheduleApp } from "@/components/schedule/schedule-app";

export const metadata: Metadata = {
  title: "Posting schedule",
  description:
    "Plan your shorts queue: calendar, bulk one-per-day scheduling, posting packs, and WoopSocial handoff. VidBuilder does not auto-post to TikTok or Instagram.",
};

export default function SchedulePage() {
  return (
    <div className="relative flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <ScheduleApp />
      </main>
      <SiteFooter />
    </div>
  );
}
