import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { AcceptClient } from "@/components/workspaces/accept-client";

export const metadata: Metadata = {
  title: "Accept workspace invite",
  description: "Accept an invitation to a VidBuilder team workspace.",
  robots: { index: false, follow: false },
};

export default function AcceptInvitePage() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="container max-w-2xl py-16 md:py-24">
          <h1 className="font-heading text-4xl md:text-5xl">Workspace invite</h1>
          <div className="mt-10">
            <AcceptClient />
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
