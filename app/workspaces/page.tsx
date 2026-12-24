import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { WorkspacesClient } from "@/components/workspaces/workspaces-client";

export const metadata: Metadata = {
  title: "Team workspaces",
  description:
    "Shared VidBuilder workspaces for your team: shared cloud projects, media and posting schedule with owner, editor and viewer roles, plus a brand kit for new projects.",
};

export default function WorkspacesPage() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="container max-w-4xl py-16 md:py-24">
          <h1 className="font-heading text-4xl md:text-5xl">Team workspaces</h1>
          <p className="mt-4 max-w-2xl leading-normal text-muted-foreground">
            Work on shorts together: shared cloud projects, media and posting
            schedule, with viewer, editor and owner roles. Your personal
            projects and local editor stay exactly as they are.
          </p>
          <div className="mt-10">
            <WorkspacesClient />
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
