import type { Metadata } from "next";
import type React from "react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: "Terms of Use",
  description:
    "Terms of use for VidBuilder, a short-video editor in beta. Accounts, cloud sync, bring-your-own-key AI assist, scheduling planner, and paid plans (where enabled).",
};

export default function TermsPage() {
  return (
    <div className="relative min-h-screen flex flex-col">
      <SiteHeader />
      <main className="vb-legal flex-1 bg-[#F7FCFF] text-[#04263B]" style={{ "--background": "#F7FCFF", "--foreground": "#04263B", "--muted": "#E6F4FE", "--muted-foreground": "#33566B", "--border": "#BAE6FD", "--card": "#FFFFFF" } as React.CSSProperties}>
        <div className="container max-w-3xl py-10 md:py-16">
          <h1 className="font-heading text-4xl md:text-5xl">Terms of Use</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Last updated: December 25, 2026
          </p>

          <section aria-label="Plain-English summary" className="mt-8 rounded-lg border border-border bg-card p-5 leading-7">
            <h2 className="text-lg font-bold">Plain-English summary</h2>
            <p className="mt-2 text-muted-foreground">In plain English: the editor is free in your browser, cloud
                accounts are invite-only, AI runs on your own key, we do not
                post for you, and paid plans are not open yet. The sections
                below are the full terms.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              See also the <a className="font-medium underline underline-offset-4" href="/privacy">Privacy Policy</a>.
              Questions: <a className="font-medium underline underline-offset-4 break-all" href="mailto:vidbuilder@gadwaytech.com">vidbuilder@gadwaytech.com</a>.
            </p>
          </section>

          <nav aria-label="Contents" className="mt-6 rounded-lg border border-border bg-card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-widest">Contents</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-6">
                <li><a className="underline underline-offset-4" href="#beta-service">Beta service</a></li>
                <li><a className="underline underline-offset-4" href="#planned-features-may-change">Planned features may change</a></li>
                <li><a className="underline underline-offset-4" href="#accounts-and-quotas">Accounts and quotas</a></li>
                <li><a className="underline underline-offset-4" href="#team-workspaces">Team workspaces</a></li>
                <li><a className="underline underline-offset-4" href="#subscriptions-billing-and-refunds">Subscriptions, billing, and refunds</a></li>
                <li><a className="underline underline-offset-4" href="#ai-assist-bring-your-own-key">AI assist (bring your own key)</a></li>
                <li><a className="underline underline-offset-4" href="#acceptable-use">Acceptable use</a></li>
                <li><a className="underline underline-offset-4" href="#intellectual-property">Intellectual property</a></li>
                <li><a className="underline underline-offset-4" href="#no-warranty">No warranty</a></li>
                <li><a className="underline underline-offset-4" href="#changes-and-contact">Changes and contact</a></li>
                <li><a className="underline underline-offset-4" href="#subprocessors-and-retention">Subprocessors and retention</a></li>
                <li><a className="underline underline-offset-4" href="#contact">Contact</a></li>
            </ol>
          </nav>

          <div className="mt-10 space-y-8 leading-7 text-muted-foreground">
            <section>
              <h2 id="beta-service" className="scroll-mt-20 text-xl font-bold text-foreground">Beta service</h2>
              <p className="mt-2">
                VidBuilder is a short-video editor in beta. You can use the editor
                without an account (projects save in your browser), or — where
                enabled on a deployment, possibly invite-only — create a free beta
                account with email sign-in to sync projects and media to the cloud.
                Paid Creator/Pro plans may be offered where enabled on a
                deployment (see Subscriptions below); paid plans may not be
                open on every deployment during the beta. AI assist is available
                on a bring-your-own-key basis (see below). The posting
                schedule is a planner (calendar, queue, export packs): we do
                not post to TikTok, Instagram, or WoopSocial for you. An
                optional YouTube upload beta, where enabled, uploads a file
                you select to a channel you connect, under Google/YouTube
                terms and quotas.
              </p>
            </section>

            <section>
              <h2 id="planned-features-may-change" className="scroll-mt-20 text-xl font-bold text-foreground">Planned features may change</h2>
              <p className="mt-2">
                Descriptions of planned features, workflows, and previews on this site
                are illustrative. Features may be added, changed, delayed, or dropped
                before launch, and concept visuals may not match the final product.
              </p>
            </section>

            <section>
              <h2 id="accounts-and-quotas" className="scroll-mt-20 text-xl font-bold text-foreground">Accounts and quotas</h2>
              <p className="mt-2">
                Beta accounts are subject to fair-use quotas (for example limits on
                cloud projects, daily exports, and cloud storage), shown in the
                editor. We may suspend accounts that abuse the service, attempt to
                bypass quotas, or upload unlawful content. You are responsible for
                having the rights to media and music you upload and to videos you
                export and post.
              </p>
            </section>

            <section>
              <h2 id="team-workspaces" className="scroll-mt-20 text-xl font-bold text-foreground">Team workspaces</h2>
              <p className="mt-2">
                Signed-in users can create team workspaces and invite
                others by email as editors (can create, edit and delete
                shared cloud projects, media and scheduled posts) or
                viewers (read-only). The workspace owner manages members,
                invites and the brand kit, and can transfer ownership to
                another member. Content saved into a workspace is visible
                to all its members, and members can see each other&apos;s
                email addresses — only invite people you trust, and only
                share content you have the rights to share. Removing a
                member or leaving ends access to the workspace&apos;s
                shared content; it does not delete that content or anyone&apos;s
                personal projects. Seat limits follow the workspace
                owner&apos;s plan (Free is personal-only; Creator and Pro
                include team seats — see Pricing). While paid plans are
                not yet open, beta seat limits may be more generous;
                downgrading never removes existing members, it only
                blocks new invites over the limit. Workspace deletion is
                not available in the beta.
              </p>
            </section>

            <section>
              <h2 id="subscriptions-billing-and-refunds" className="scroll-mt-20 text-xl font-bold text-foreground">Subscriptions, billing, and refunds</h2>
              <p className="mt-2">
                Where paid plans are enabled, Creator and Pro are monthly
                or annual subscriptions billed through Paystack (NGN) or
                Stripe (USD) — hosted checkout only; card details never
                touch VidBuilder. Annual billing is charged once a year
                (priced at 10× the monthly price — two months free — unless
                the Pricing page shows otherwise) and renews yearly until
                cancelled; monthly plans renew monthly. One paid
                subscription per account: switch plan or billing interval
                from the Billing page instead of subscribing twice, and
                where a provider cannot change a plan in place we will say
                so rather than double-charge you. Prices shown at checkout
                are the prices charged; beta pricing may change before paid
                plans open, and any change applies from the next billing
                period, not retroactively. You can cancel anytime from the
                Billing page: cancellation takes effect at the end of the
                paid period (the full paid year on annual plans), paid
                features stay until then, and downgrading never deletes
                your projects,
                media, or schedule entries — over-limit content stays
                readable/exportable, only creating new cloud content is
                blocked. If a renewal payment fails, paid features continue
                for a short grace period before downgrading to Free. Refunds:
                because this is a beta, email vidbuilder@gadwaytech.com
                within 14 days of a charge if something went
                wrong (for example a duplicate charge or a plan that never
                activated) and we will review it in good faith; statutory
                consumer rights are unaffected. AI assist is not included in
                any plan price — it always runs on your own provider key
                (see below). These billing terms are a beta draft and will
                be replaced with full service terms, including the legal
                entity and tax details, before paid plans open generally.
              </p>
            </section>

            <section>
              <h2 id="ai-assist-bring-your-own-key" className="scroll-mt-20 text-xl font-bold text-foreground">AI assist (bring your own key)</h2>
              <p className="mt-2">
                Optional AI features (script drafting, voice generation,
                transcription timing, stock and packaging suggestions) run on
                API keys you supply from providers such as OpenAI, Google
                Gemini, or ElevenLabs. Your key is stored only in your browser,
                sent per-request through our server to the provider you chose,
                and never stored or logged by us. Usage is billed by that
                provider to your account under their terms, and content you
                submit is processed by them. AI output is not fact-checked:
                you are responsible for verifying claims, and for rights in
                generated voice/content, before publishing.
              </p>
            </section>

            <section>
              <h2 id="acceptable-use" className="scroll-mt-20 text-xl font-bold text-foreground">Acceptable use</h2>
              <p className="mt-2">
                You may browse this site for personal, informational purposes. You
                agree not to misuse it — for example, by attempting to disrupt it,
                gain unauthorized access to it or its hosting infrastructure, or use
                it in violation of applicable law.
              </p>
            </section>

            <section>
              <h2 id="intellectual-property" className="scroll-mt-20 text-xl font-bold text-foreground">Intellectual property</h2>
              <p className="mt-2">
                The VidBuilder name, branding, and the content of this site belong to
                their respective owners. Source code published in the public GitHub
                repository is governed by whatever license, if any, is stated there.
              </p>
            </section>

            <section>
              <h2 id="no-warranty" className="scroll-mt-20 text-xl font-bold text-foreground">No warranty</h2>
              <p className="mt-2">
                This beta is provided &quot;as is&quot; without warranties of any kind.
                Keep your own copies of important projects and exports — beta cloud
                storage may change or be reset. To the extent permitted by law, we
                are not liable for damages arising from your use of, or inability to
                use, VidBuilder.
              </p>
            </section>

            <section>
              <h2 id="changes-and-contact" className="scroll-mt-20 text-xl font-bold text-foreground">Changes and contact</h2>
              <p className="mt-2">
                These terms will be replaced with full service terms before paid
                plans open generally. Questions about the service can be emailed
                to{" "}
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
                <a href="/privacy" className="font-medium underline underline-offset-4">Privacy Policy</a>.
              </p>
            </section>

          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
