import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowUpRight } from "lucide-react";

export function EarlyAccess() {
  return (
    <section id="early-access" className="container max-w-[64rem] scroll-mt-20 pb-16 md:pb-24">
      <div className="vb-reveal rounded-xl border border-border bg-card px-5 py-10 text-left shadow-2xl sm:px-8 md:px-12">
        <h2 className="font-heading text-3xl leading-tight md:text-4xl">
          Early access: cloud sync &amp; paid plans
        </h2>
        <div className="mt-4 max-w-[42rem] space-y-3 leading-7 text-muted-foreground">
          <p>
            The editor is already free to use — no account, projects save in
            your browser. Join early access if you want an invite-only cloud
            account for sync and team workspaces, or first word when Creator
            and Pro paid plans open.
          </p>
          <p>
            AI assist works today with your own provider key. VidBuilder
            does not auto-post to TikTok or Instagram.
          </p>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg" className="h-11 px-6 sm:px-8">
            <Link href="/editor?onboarding=1">Try the free beta editor</Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-11 px-6 sm:px-8">
            <Link href="/login#request-access">Request access</Link>
          </Button>
          <Button asChild size="lg" variant="ghost" className="h-11 px-4">
            <a href="https://github.com/Vibrano2/VidBuilder" target="_blank" rel="noreferrer">
              Follow on GitHub <ArrowUpRight className="ml-1 h-4 w-4" />
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}
