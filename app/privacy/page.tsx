import type { Metadata } from "next";
import type React from "react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Privacy policy for VidBuilder beta: local mode collects nothing; optional accounts store your email, cloud projects, and media; optional paid plans via Paystack/Stripe hosted checkout; optional AI runs on your own provider key. No third-party analytics, tracking pixels, or ads — admins see only first-party aggregate counts.",
};

export default function PrivacyPage() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="vb-legal flex-1 bg-[#F7FCFF] text-[#04263B]" style={{ "--background": "#F7FCFF", "--foreground": "#04263B", "--muted": "#E6F4FE", "--muted-foreground": "#33566B", "--border": "#BAE6FD", "--card": "#FFFFFF" } as React.CSSProperties}>
        <div className="container max-w-3xl py-10 md:py-16">
          <h1 className="font-heading text-4xl md:text-5xl">Privacy Policy</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Last updated: December 25, 2026
          </p>

          <section aria-label="Plain-English summary" className="mt-8 rounded-lg border border-border bg-card p-5 leading-7">
            <h2 className="text-lg font-bold">Plain-English summary</h2>
            <p className="mt-2 text-muted-foreground">In plain English: without an account nothing is uploaded.
                With an account we store only what sync, billing and the
                schedule need. No ads, no tracking pixels, no selling data.
                The sections below are the full policy.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              See also the <a className="font-medium underline underline-offset-4" href="/terms">Terms of Use</a>.
              Questions: <a className="font-medium underline underline-offset-4 break-all" href="mailto:vidbuilder@gadwaytech.com">vidbuilder@gadwaytech.com</a>.
            </p>
          </section>

          <nav aria-label="Contents" className="mt-6 rounded-lg border border-border bg-card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-widest">Contents</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-6">
                <li><a className="underline underline-offset-4" href="#the-short-version">The short version</a></li>
                <li><a className="underline underline-offset-4" href="#account-and-cloud-data">Account and cloud data</a></li>
                <li><a className="underline underline-offset-4" href="#billing-data">Billing data</a></li>
                <li><a className="underline underline-offset-4" href="#ai-assist-bring-your-own-key">AI assist (bring your own key)</a></li>
                <li><a className="underline underline-offset-4" href="#admin-analytics-first-party-counts-only">Admin analytics (first-party counts only)</a></li>
                <li><a className="underline underline-offset-4" href="#installable-app-and-offline-cache">Installable app and offline cache</a></li>
                <li><a className="underline underline-offset-4" href="#cookies">Cookies</a></li>
                <li><a className="underline underline-offset-4" href="#hosting-logs">Hosting logs</a></li>
                <li><a className="underline underline-offset-4" href="#external-links">External links</a></li>
                <li><a className="underline underline-offset-4" href="#deletion-and-changes">Deletion and changes</a></li>
                <li><a className="underline underline-offset-4" href="#questions">Questions</a></li>
                <li><a className="underline underline-offset-4" href="#subprocessors-and-retention">Subprocessors and retention</a></li>
                <li><a className="underline underline-offset-4" href="#contact">Contact</a></li>
            </ol>
          </nav>

          <div className="mt-10 space-y-8 leading-7 text-muted-foreground">
            <section>
              <h2 id="the-short-version" className="scroll-mt-20 text-xl font-bold text-foreground">The short version</h2>
              <p className="mt-2">
                VidBuilder is in beta and has no third-party analytics,
                tracking pixels, or advertising trackers. Used without an
                account, the editor runs entirely in your browser:
                projects and media stay on your device and nothing is uploaded.
                If you create a beta account, we store the data described below so
                your projects can sync between devices.
              </p>
            </section>

            <section>
              <h2 id="account-and-cloud-data" className="scroll-mt-20 text-xl font-bold text-foreground">Account and cloud data</h2>
              <p className="mt-2">
                With an account we store: your email address; sign-in code records
                (hashed, short-lived) and session records (hashed); the projects you
                choose to sync (scripts, scene text, settings, packaging); media
                files you upload to cloud storage and their metadata (including
                stock-photo licence credits); and export counts used for beta
                quotas; scheduled-post entries you save to the cloud
                (platform, planned time, title/caption/hashtags, notes, post
                URL); and, if you connect YouTube, your channel id/title and
                OAuth tokens encrypted at rest. Local projects and the local
                schedule queue are never uploaded unless you save them to
                the cloud. Email sign-in codes are sent through our cPanel
                SMTP mailbox; cloud data is stored in our Neon database and
                configured object storage. We do not sell personal data.
              </p>
              <p className="mt-2">
                Team workspaces: if you create or join one, we store the
                workspace name and brand kit (logo file, colours, default
                template/caption style), membership records (your account,
                role, join date), and invite records (invited email, role,
                expiry, and a hash of the invite token — never the token
                itself). Invite emails are sent through our cPanel SMTP mailbox. Projects, media and scheduled posts saved
                into a workspace are visible to all its members, and
                members can see each other&apos;s email addresses in the
                member list. Your personal projects are never shared with
                a workspace unless you save them into it. Leaving or being
                removed ends your access to the workspace&apos;s shared
                content; content you added stays in the workspace.
              </p>
            </section>

            <section>
              <h2 id="billing-data" className="scroll-mt-20 text-xl font-bold text-foreground">Billing data</h2>
              <p className="mt-2">
                If you subscribe to a paid plan, checkout is hosted by
                Paystack or Stripe: they collect and process your payment
                details under their own privacy policies, and card numbers
                never reach VidBuilder. We store only what we need to run
                your plan: provider customer/subscription identifiers, plan
                and status, period dates, and payment-event records
                (event type, amount/currency metadata, and a hash of the
                provider webhook) for activation, history, and dispute
                handling. Admin plan grants/revokes are audit-logged with
                the reason given.
              </p>
            </section>

            <section>
              <h2 id="ai-assist-bring-your-own-key" className="scroll-mt-20 text-xl font-bold text-foreground">AI assist (bring your own key)</h2>
              <p className="mt-2">
                If you use the optional AI features, you enter your own API key
                (OpenAI, Google Gemini, or ElevenLabs) in the editor. The key
                is stored only in your browser (local or session storage, your
                choice, with a forget-keys option) and is sent per-request
                through our server to the provider you chose, solely to make
                that one call. We do not store or log your key, and we do not
                retain the script or audio you submit for AI processing. The
                provider processes that content under their own privacy policy
                and bills usage to your account.
              </p>
            </section>

            <section>
              <h2 id="admin-analytics-first-party-counts-only" className="scroll-mt-20 text-xl font-bold text-foreground">Admin analytics (first-party counts only)</h2>
              <p className="mt-2">
                VidBuilder admins can see aggregate counts computed from the
                account data already described above — for example how many
                accounts, cloud projects, exports, scheduled posts,
                subscriptions, and team workspaces exist or were created in
                a period, broken down by plan, billing interval, platform,
                and status, plus an estimated monthly recurring revenue
                figure derived from plan prices. These are first-party
                counts over our own database: we record no tracking events,
                page views, or clickstreams for analytics, we use no
                third-party analytics service, and the analytics view
                contains no per-user rows. Local-mode activity never
                reaches our server and is not counted.
              </p>
            </section>

            <section>
              <h2 id="installable-app-and-offline-cache" className="scroll-mt-20 text-xl font-bold text-foreground">Installable app and offline cache</h2>
              <p className="mt-2">
                VidBuilder can be installed to your home screen like an app.
                To make that work, your browser stores a service worker and
                a cache on your device containing only the app shell: the
                landing, editor, schedule, terms, privacy and offline page
                shells, the app icons and manifest, and the built
                JavaScript/CSS/font files those pages load. That is what
                lets the editor and schedule open offline in local mode;
                your local projects and schedule entries themselves stay in
                your browser&apos;s IndexedDB, as described above.
              </p>
              <p className="mt-2">
                The cache never stores API responses: sign-in codes,
                sessions, cloud projects, billing, admin and workspace
                pages, AI requests and payment checkouts are always fetched
                live and are not available offline. Nothing in the cache is
                sent anywhere, and it contains no tracking identifiers. You
                can remove it at any time by clearing site data for
                VidBuilder in your browser (which also removes local
                projects, so export anything you want to keep first), or by
                uninstalling the app. If you dismiss the install offer, we
                remember that choice and the date in your browser&apos;s
                local storage so we do not keep asking.
              </p>
            </section>

            <section>
              <h2 id="cookies" className="scroll-mt-20 text-xl font-bold text-foreground">Cookies</h2>
              <p className="mt-2">
                We set one essential cookie when you sign in, to keep your session.
                We do not set cookies for tracking, advertising, or analytics.
              </p>
            </section>

            <section>
              <h2 id="hosting-logs" className="scroll-mt-20 text-xl font-bold text-foreground">Hosting logs</h2>
              <p className="mt-2">
                Like most websites, the hosting infrastructure serving this site may
                automatically record standard technical request data (such as IP
                address, browser type, and pages requested) for security and
                operational purposes. We do not use that data to identify or profile
                visitors.
              </p>
            </section>

            <section>
              <h2 id="external-links" className="scroll-mt-20 text-xl font-bold text-foreground">External links</h2>
              <p className="mt-2">
                This site links to the public VidBuilder repository on GitHub. If you
                follow that link, GitHub&apos;s own privacy policy applies to your use
                of GitHub.
              </p>
            </section>

            <section>
              <h2 id="deletion-and-changes" className="scroll-mt-20 text-xl font-bold text-foreground">Deletion and changes</h2>
              <p className="mt-2">
                You can delete cloud projects in the editor. To delete your account
                and its cloud data during the beta, email
                vidbuilder@gadwaytech.com (billing records may be kept where
                the law requires). This policy will be replaced with a full privacy
                policy before paid plans open generally.
              </p>
            </section>

            <section>
              <h2 id="questions" className="scroll-mt-20 text-xl font-bold text-foreground">Questions</h2>
              <p className="mt-2">
                Questions about privacy can be emailed to{" "}
                <a href="mailto:vidbuilder@gadwaytech.com" className="font-medium underline underline-offset-4 break-all">vidbuilder@gadwaytech.com</a>,
                or raised through the{" "}
                <a
                  href="https://github.com/Vibrano2/VidBuilder"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  VidBuilder GitHub repository
                </a>
                .
              </p>
            </section>

            <section>
              <h2 id="subprocessors-and-retention" className="scroll-mt-20 text-xl font-bold text-foreground">Subprocessors and retention</h2>
              <p className="mt-2">
                We keep the list short and only use a provider for the job
                named here: <strong className="text-foreground">Neon</strong> hosts
                the cloud database (accounts, synced projects, schedule and
                billing records) for signed-in users; our 
                <strong className="text-foreground">cPanel SMTP mailbox</strong> 
                (vidbuilder@gadwaytech.com) sends sign-in codes, invites and
                reminders; <strong className="text-foreground">Paystack and Stripe</strong> 
                process payments only when paid plans open — until then they
                receive nothing; <strong className="text-foreground">AI providers</strong> 
                (such as OpenAI, Google Gemini or ElevenLabs) receive content
                only when you use AI assist with your own key, and we do not
                store or log that key; <strong className="text-foreground">Pexels</strong> 
                receives your stock search terms only if stock search is
                enabled and you use it.
              </p>
              <p className="mt-2">
                Retention: sign-in codes are hashed and expire in 10 minutes;
                local projects stay in your browser until you delete them or
                clear site data; cloud projects, media and schedule entries
                stay until you delete them or ask us to delete your account;
                billing records may be kept where the law requires. AI
                requests are not retained by us beyond making the call you asked for.
              </p>
            </section>

            <section>
              <h2 id="contact" className="scroll-mt-20 text-xl font-bold text-foreground">Contact</h2>
              <p className="mt-2">
                Email 
                <a href="mailto:vidbuilder@gadwaytech.com" className="font-medium underline underline-offset-4 break-all">
                  vidbuilder@gadwaytech.com
                </a> 
                for access requests, account deletion, billing questions or
                anything in this document. See also the 
                <a href="/terms" className="font-medium underline underline-offset-4">Terms of Use</a>.
              </p>
            </section>

          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
