import Link from "next/link";
import { SiteLogo } from "@/components/site-logo";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60 py-8">
      <div className="container flex max-w-screen-2xl flex-col gap-5 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-2">
          <SiteLogo />
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            Free beta editor in your browser. Cloud accounts are invite-only
            and paid plans are priced but not open yet. Follow progress in the{" "}
            <a href="https://github.com/Vibrano2/VidBuilder" target="_blank" rel="noreferrer"
              className="vb-link font-medium underline underline-offset-4">
              GitHub repository
            </a>.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/editor?onboarding=1" className="text-sm font-medium hover:underline underline-offset-4">
            Guide <span className="font-normal text-muted-foreground">(3-step sample)</span>
          </Link>
          <Link href="/pricing" className="text-sm font-medium hover:underline underline-offset-4">Pricing</Link>
          <Link href="/billing" className="text-sm font-medium hover:underline underline-offset-4">
            Billing <span className="font-normal text-muted-foreground">(your plan)</span>
          </Link>
          <Link href="/terms" className="text-sm font-medium hover:underline underline-offset-4">Terms</Link>
          <Link href="/privacy" className="text-sm font-medium hover:underline underline-offset-4">Privacy</Link>
        </nav>
      </div>
    </footer>
  );
}
