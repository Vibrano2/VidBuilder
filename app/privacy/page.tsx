import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Privacy policy for VidBuilder beta: local mode collects nothing; optional accounts store your email, cloud projects, and media; optional paid plans via Paystack/Stripe hosted checkout; optional AI runs on your own provider key. No analytics or ads.",
};

export default function PrivacyPage() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="container max-w-3xl py-16 md:py-24">
          <h1 className="font-heading text-4xl md:text-5xl">Privacy Policy</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Last updated: December 23, 2026
          </p>

          <div className="mt-10 space-y-8 leading-7 text-muted-foreground">
            <section>
              <h2 className="text-xl font-bold text-foreground">The short version</h2>
              <p className="mt-2">
                VidBuilder is in beta and has no analytics or advertising trackers.
                Used without an account, the editor runs entirely in your browser:
                projects and media stay on your device and nothing is uploaded.
                If you create a beta account, we store the data described below so
                your projects can sync between devices.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-foreground">Account and cloud data</h2>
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
                the cloud. Email sign-in codes are sent through our email provider
                (Resend); cloud data is stored with our database and object-storage
                providers. We do not sell personal data.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-foreground">Billing data</h2>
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
              <h2 className="text-xl font-bold text-foreground">AI assist (bring your own key)</h2>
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
              <h2 className="text-xl font-bold text-foreground">Cookies</h2>
              <p className="mt-2">
                We set one essential cookie when you sign in, to keep your session.
                We do not set cookies for tracking, advertising, or analytics.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-foreground">Hosting logs</h2>
              <p className="mt-2">
                Like most websites, the hosting infrastructure serving this site may
                automatically record standard technical request data (such as IP
                address, browser type, and pages requested) for security and
                operational purposes. We do not use that data to identify or profile
                visitors.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-foreground">External links</h2>
              <p className="mt-2">
                This site links to the public VidBuilder repository on GitHub. If you
                follow that link, GitHub&apos;s own privacy policy applies to your use
                of GitHub.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-foreground">Deletion and changes</h2>
              <p className="mt-2">
                You can delete cloud projects in the editor. To delete your account
                and its cloud data during the beta, contact us through the GitHub
                repository below (billing records may be kept where the law
                requires). This policy will be replaced with a full privacy
                policy before paid plans open generally.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-bold text-foreground">Questions</h2>
              <p className="mt-2">
                Questions about privacy on this site can be raised through the{" "}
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
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
