# VidBuilder

VidBuilder is an AI short-video generator in development. The goal: turn a topic
into a ready-to-post vertical short — script, voiceover, visuals, captions —
with scheduling for YouTube Shorts, TikTok, and Instagram Reels.

## Status: beta editor + optional cloud accounts + beta paid plans

The landing page plus a working **browser editor at `/editor`**: script →
scenes, voiceover upload, background music (upload your own, or pick a
built-in loop — see "Music & SFX" below), per-scene sound effects,
per-scene visuals (upload, or Pexels stock
search when configured), captions with word highlight and
5 caption style presets (Classic, Bold Pop, Karaoke, Highlight Box, Minimal —
font weight/size, colours, backdrop and word animation), per-scene
transition-in (fade/slide/zoom), per-scene title/lower-third text overlays
(position + style presets), an optional logo/watermark (corner + opacity),
7 templates (Faceless Story, Facts & Quotes, Product Promo, News Flash,
Quote Card, Listicle / Top 5, Tutorial — each with its own title/caption
treatment, numbered/step badges where relevant), aspect-ratio setting
(9:16 vertical for TikTok/Reels/Shorts, 1:1 square for feeds, 16:9
landscape for regular YouTube) with an adaptive preview, in-browser MP4
export at the 720 or 1080 tier for the chosen ratio (9:16 720×1280 /
1080×1920, 1:1 720×720 / 1080×1080, 16:9 1280×720 / 1920×1080, up to
90s), and a packaging text export that states the ratio and which
platforms it suits. Templates, caption styles, transitions, overlays and
the watermark render through the same draw code in preview and export and
reflow to the frame (layout scales off the short side, long captions
shrink to fit). Scheduling seeds a per-platform ratio-suitability note
into the entry notes (e.g. 16:9 defaults to YouTube and is flagged as a
regular video, not a Short) — still no auto-posting or conversion.
Projects saved before these features existed load unchanged (9:16, no
transition, no overlay, no watermark, Classic captions, no library music,
no scene SFX, saved music volume kept). Without an account, projects and
media save in the browser's IndexedDB (local mode).

**Phase 3 (AI, bring-your-own-key)** is built: AI script generation and
rewrite, ElevenLabs/OpenAI voiceover generation, transcription-based exact
scene/caption timing (OpenAI Whisper or ElevenLabs Scribe), per-scene stock
search suggestions, and packaging suggestions. It needs **no server env
vars and no VidBuilder key**: the user pastes their own OpenAI, Google
Gemini, or ElevenLabs API key into the editor's AI settings. Keys are
stored only in the user's browser (localStorage, or sessionStorage in
session-only mode, with a forget-keys button), sent per-request in a header
to `/api/ai/*` proxy routes, used for exactly one provider call, and never
stored, logged, echoed, or placed in a URL server-side. Provider base URLs
are hard-coded allowlists (no client-supplied URLs / SSRF), inputs are
capped, proxy routes are rate-limited, every paid call shows an estimate
and needs an explicit confirm, and provider errors (invalid key,
billing/past-due, quota, rate limit, unknown model) are mapped honestly.
Usage is billed by the provider to the user's account. Works signed-out
(local mode) and signed-in. AI output is never presented as fact-checked.

**Phase 2 (accounts + cloud)** is built but only activates when configured
(see runbook below): email-OTP sign-in (no passwords), cloud project sync,
S3-compatible cloud media with presigned uploads, per-user quotas
(projects / exports-per-day / storage), an `/admin` user console, and an
optional invite-only beta allowlist. Unconfigured, every cloud route fails
closed with an honest 503 and local mode is unaffected.

**Phase 4 (scheduling planner)** is built: `/schedule` calendar (month +
agenda, timezone-aware with a Europe/Berlin preset) and queue for
TikTok/YouTube/Instagram entries — local IndexedDB queue signed-out, cloud
queue (migration `002_scheduling.sql`) signed-in — with per-platform
title/caption/hashtags seeded from project packaging, status workflow,
overdue/due badges, bulk one-per-day queueing with conflict preview
(skip/replace/keep), posting packs (per-post .txt, CSV, .ics with
reminders, .zip), copy-to-clipboard captions, and a guided WoopSocial
handoff checklist. **VidBuilder does not post to TikTok, Instagram, or
WoopSocial** — there is no TikTok direct-post integration (TikTok's API is
audit-gated: unaudited clients can only post privately), and packs contain
captions/schedule files only, never your videos; you attach the exported
MP4 when uploading. Email reminders are manual-send via the email seam (Resend or SMTP)
(cloud users, fail-closed unconfigured); there is no background scheduler
and nothing posts automatically — except the optional YouTube upload
below, after a real upload you start.

**YouTube direct upload (optional beta)** activates only when configured:
Google OAuth client (`YOUTUBE_CLIENT_ID`/`YOUTUBE_CLIENT_SECRET`/
`YOUTUBE_REDIRECT_URI`, YouTube Data API v3 enabled) +
`TOKEN_ENCRYPTION_KEY` (32 bytes base64/hex) + `DATABASE_URL`. Connect a
channel from `/schedule`, upload an exported MP4 (resumable upload, 128 MB
cap), private/unlisted/public or scheduled `publishAt` (private until
then). OAuth tokens are AES-256-GCM encrypted at rest, never logged.
Caveats — verify at setup: Google may restrict uploads from unverified
API projects to private videos, and uploads consume YouTube Data API
quota units. Without configuration the panel honestly reports "not
configured" and the planner/packs/handoff work without it.

**Phase 5 (monetization)** is built but only activates when configured
(see runbook below): Free / Creator / Pro plans, `/pricing` and `/billing`,
Paystack (NGN) and Stripe (USD) hosted checkout, monthly or annual
billing, signed idempotent webhooks (migrations `003_billing.sql` +
`004_annual_billing.sql`), entitlement-based cloud quotas,
cancel-at-period-end, past-due grace, admin plan grants, and an admin
billing view. No card data touches this server. AI remains
bring-your-own-key on every plan — no AI credits are sold. While no
payment provider is configured, final prices are shown with payments
honestly marked as opening soon (purchase buttons disabled), checkout
and webhooks fail closed with 503, and paid feature gates
(bulk queue, 1080-tier export, extra templates, team-workspace seats) stay
open for signed-in beta users at the Creator level;
numeric cloud quotas still apply. Downgrading never deletes projects,
media, or schedule entries, and never removes workspace members — it only
blocks new invites/accepts over the seat cap.

> **Final prices (owner decision, 2026-12-23; annual Slice 5):** Creator
> **₦4,900 / $7** per month or **₦49,000 / $70** per year, Pro
> **₦12,900 / $15** per month or **₦129,000 / $150** per year — annual is
> 10× monthly (2 months free). Paystack plans must be created at exactly
> ₦4,900 / ₦12,900 monthly and ₦49,000 / ₦129,000 annually; Stripe prices
> at exactly $7 / $15 monthly and $70 / $150 yearly.

**Team workspaces (Slice 6)** are built on the cloud accounts (migration
`005_workspaces.sql`; needs `DATABASE_URL`, invites additionally use the
email seam — Resend or SMTP — when configured): `/workspaces` to create/manage, a workspace
switcher in the editor and schedule (Personal = the original private
scope, unchanged), shared cloud projects/media/scheduled posts with
**owner / editor / viewer** roles (viewer read-only, editor CRUD, owner
admin), email invites (hashed single-use token, expiry, bound to one
email — accepting requires signing in with that address; the link is also
copyable by the owner, and unconfigured email is reported honestly rather
than faked), role change, member removal, leave, and ownership transfer
to an existing member (previous owner stays as editor). Existing data is
untouched: `workspace_id` is nullable and `NULL` means personal, exactly
as before. **Quotas for workspace resources follow the workspace owner's
plan** (projects/storage/scheduled posts counted within the workspace;
exports stay personal to whoever exports). **Seats** (owner included):
Free 1 (personal only), Creator 3, Pro 10 — env-overridable
(`QUOTA_MAX_SEATS`, `PLAN_CREATOR_MAX_SEATS`, `PLAN_PRO_MAX_SEATS`); while
payments are closed the beta gate raises the cap to the Creator level
because there is no way to upgrade yet, and a later downgrade never
removes members. Each workspace has a **brand kit** (owner-set logo,
primary/accent colours, default template/caption style): new projects
created while the workspace is active start with the logo as watermark,
the accent colour, and those defaults — all still editable per project,
existing projects never rewritten. The logo must be uploaded to cloud
storage while the workspace is active so every member can download it;
without storage configured, colours/defaults still work and the UI says
so. Known limitations: no workspace deletion yet (transfer ownership or
leave it unused), no moving existing personal projects into a workspace
(save a copy from the editor while the workspace is active), and members
can see each other's email addresses in the member list. Apply migration
`005` before deploying this code.

**Admin analytics (Slice 7)** live at the top of `/admin` (admin-only via
`ADMIN_EMAILS`; `GET /api/admin/analytics?period=7d|30d|90d|all`, plus
`&format=csv` for a CSV export of the same aggregates). Everything is a
first-party aggregate count over the real database tables — signups,
projects (personal vs workspace), exports, scheduled posts (by
status/platform), subscriptions (by plan/interval/status/provider),
workspace counts/seats/roles — with whole-UTC-day periods including
today, period-over-period deltas (percent is omitted when the previous
period is zero), a zero-filled daily series charted as inline SVG (no
chart library), paid conversion (live provider-paid users ÷ total
users), and the MRR estimate (configured plan prices, annual ÷ 12,
admin grants excluded and reported separately). No tracking events are
recorded for analytics, there are no pixels/cookies/third-party
analytics, and the report contains no per-user rows; local-mode
activity never reaches the server and is not counted. No new migration
or env var: it reads the existing tables (so migrations `001`–`005`
must be applied) and fails closed with 503 when `DATABASE_URL` is
unset, like every cloud route. Empty databases show honest zeros.

**Installable PWA + offline local mode (Slice 8)** is built: a web app
manifest (`/manifest.webmanifest`, standalone display, `start_url`
`/editor`, theme/background from the brand near-black) with procedurally
generated icons (`scripts/generate-icons.mjs` — hand-rolled PNG encoder,
no image dependencies or third-party artwork; 192/512 + 512 maskable +
180 Apple touch icon in `public/icons/`), and a hand-rolled service
worker served at `/sw.js` (no Workbox) that registers **in production
only**. It precaches the app shell — `/`, `/editor`, `/schedule`,
`/offline`, the manifest and icons, plus the hashed `/_next/static`
assets discovered from those pages' HTML — so the editor and schedule
open and run **offline in local mode** (projects/queue in IndexedDB,
in-browser export included) once the worker has installed. Page shells
are network-first (fresh when online, cache only as offline fallback),
hashed static assets/icons are cache-first, and caches are versioned
(`SW_VERSION` in `lib/pwa/logic.ts`; bump it to invalidate) with old
caches deleted on activate. **`/api/*` is never intercepted or cached**
— auth/OTP, billing, cloud projects, AI proxies and webhooks always go
to the network, as do non-GET and cross-origin requests and Next.js RSC
payloads; `/login`, `/billing`, `/admin`, `/workspaces` and `/pricing`
navigations are never stored and show the offline page when offline.
A new worker waits instead of taking over: the UI shows an "Update
available" prompt and only then activates it and reloads once, so there
is no stale-shell trap and no surprise reload mid-edit. The install
offer is dismissible and not nagging (native `beforeinstallprompt`
where available, Share → Add to Home Screen instructions on iOS,
suppressed for 14 days after dismissal, never shown when already
installed), and an offline indicator appears while disconnected. No new
migration or env var. Requires HTTPS (or localhost) like every service
worker; cloud sync, AI assist, stock search, YouTube upload and billing
still need a connection and fail honestly offline.

**First-run onboarding guide (Slice 9)** is built: a dismissible,
resumable 3-step checklist in the editor (edit the script → add a
voice or visuals → export your first MP4) with progress detected from
real actions — editing away from the sample text (or writing your own
script), adding a voiceover or a scene visual, and finishing an export
— never from clicking "next". It starts from a clearly labelled,
fully editable **sample project** (VidBuilder's own instructional
script, scenes split, built-in music; no voiceover/visual yet, and it
exports even without them) that is created in local storage and reused
on reopen instead of duplicated; using your own project counts just
the same. The guide auto-shows only on a genuine first run (no
projects yet) or while in progress — existing users are not nagged,
and after dismissal or completion it never reappears on its own; the
editor's **Guide** button, the footer Guide link, and the editor/
schedule empty states (`/editor?onboarding=1`) reopen it explicitly.
Signed-out progress persists in `localStorage`; signed-in progress
syncs to the account (`GET/PUT /api/onboarding`, stored as versioned
JSONB on the user row — migration `006_onboarding.sql`, apply before
deploying) and merges on sign-in by union, so dismissal/completion on
any device stops the guide everywhere and a stale client cannot
resurrect it; only an explicit replay reopens it. Unconfigured cloud
fails closed with 503 and the local guide is unaffected. No new env
var.

### Monetization runbook

Defaults (all env-overridable; see `.env.example`):

| Plan | Price / month | Price / year | Cloud projects | Exports/day | Storage | Active scheduled posts | Workspace seats | Bulk | 1080 tier | Templates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| Free | ₦0 / $0 | — | 20 (`QUOTA_*`) | 10 | 500 MB | 30 | 1 (personal)* | No* | No* | Faceless Story* |
| Creator | ₦4,900 / $7 | ₦49,000 / $70 | 100 | 50 | 5 GB | 200 | 3 | Yes | Yes | All |
| Pro | ₦12,900 / $15 | ₦129,000 / $150 | 500 | 200 | 25 GB | 1,000 | 10 | Yes | Yes | All |

\* Feature gates stay open during the unconfigured-payment beta, as above.
Signed-out local mode is unchanged. Plan quota overrides use
`PLAN_CREATOR_*` / `PLAN_PRO_*`; monthly price overrides use
`BILLING_PRICE_{CREATOR,PRO}_{NGN,USD}` and annual overrides
`BILLING_PRICE_{CREATOR,PRO}_{NGN,USD}_ANNUAL`, all in major units. An
unset/invalid annual price defaults to exactly 10× the resolved monthly
price. `BILLING_GRACE_DAYS` defaults to 7 (same grace after a failed
monthly or annual renewal). One live paid subscription per account across
providers and intervals: checkout refuses a second one (409), including
under an admin grant. Stripe plan/interval changes swap the price with
proration; Paystack changes are honestly cancel-then-resubscribe after
the paid period ends (409 guidance, never a double charge). Admin MRR
counts annual subscriptions as annual ÷ 12.

1. Apply migrations `003_billing.sql` and `004_annual_billing.sql` with
   `npm run db:migrate` after setting `DATABASE_URL` (004 adds
   `subscriptions.billing_interval`; apply it before deploying code that
   writes it); set `APP_URL` to the public deployment origin.
2. **Paystack:** create Creator/Pro plans at exactly ₦4,900 / ₦12,900
   (interval monthly) and ₦49,000 / ₦129,000 (interval annually); set
   `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_CREATOR`, `PAYSTACK_PLAN_PRO`,
   `PAYSTACK_PLAN_CREATOR_ANNUAL`, and `PAYSTACK_PLAN_PRO_ANNUAL`, and
   register webhook `https://YOUR_DOMAIN/api/billing/webhooks/paystack`.
   Monthly checkout works with only the monthly codes; annual checkout
   fails closed (503, annual button disabled) until both annual codes
   are set.
3. **Stripe:** create product and recurring Creator/Pro prices at exactly
   $7 / $15 monthly and $70 / $150 yearly; set `STRIPE_SECRET_KEY`,
   `STRIPE_PRICE_CREATOR`, `STRIPE_PRICE_PRO`,
   `STRIPE_PRICE_CREATOR_ANNUAL`, and `STRIPE_PRICE_PRO_ANNUAL` (annual
   checkout/change fails closed until both annual price IDs are set).
   Register webhook
   `https://YOUR_DOMAIN/api/billing/webhooks/stripe` for
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, and `invoice.payment_failed`; set its signing secret as
   `STRIPE_WEBHOOK_SECRET`.
4. **Test mode:** use provider test keys/plans/prices and test cards in
   hosted checkout; verify monthly and annual activation (annual period
   end ~1 year out), `/billing` usage/history, cancel-at-period-end on
   annual, Stripe plan/interval change + portal, failed-renewal grace
   (period end must not jump to the unpaid year), double-subscribe
   refusal across intervals/providers, and webhook replay. Paystack
   plan/interval changes are intentionally cancel-then-resubscribe.
5. **Go-live checklist:** prices are final (above) and quotas set; create
   live provider plans/prices at those exact amounts; confirm legal entity,
   tax/VAT treatment, refund/cancellation policy, provider acceptable-use
   approval, support contact, and privacy/terms; obtain legal review.
   Terms/Privacy billing text is a beta draft with no invented legal entity
   or address and needs replacement before general paid launch.

### Cloud setup runbook ($0 tiers — verify current limits at setup)

All env vars are documented in `.env.example`. Never commit real values.

1. **Database (Neon):** create a free Neon project/database, copy the
   connection string (`...?sslmode=require`) into `DATABASE_URL`, then run
   `npm run db:migrate` (applies `db/migrations/*.sql`, tracked in
   `schema_migrations`, safe to re-run).
2. **Email (Resend or SMTP):** either create a Resend account, verify a
   sending domain (or use their test sender for a first check), and set
   `RESEND_API_KEY` + `EMAIL_FROM` (e.g. `VidBuilder <login@yourdomain.com>`;
   free-tier sending limits apply — verify at setup), **or** use SMTP from
   your own hosting mailbox: set `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS /
   465 implicit TLS; `SMTP_SECURE` overrides), `SMTP_USER`, `SMTP_PASS`,
   and `SMTP_FROM` (or reuse `EMAIL_FROM`). Precedence is Resend first,
   then SMTP; a partially configured transport never half-activates, and
   with neither complete, sign-in returns an honest 503.
3. **Media storage (Cloudflare R2):** create a bucket + S3 API token, set
   `STORAGE_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`,
   `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`,
   `STORAGE_REGION=auto`. Add a CORS rule on the bucket allowing `PUT`/`GET`
   from your site origin (browser presigned uploads need it). Without these,
   project data syncs but media stays in the browser. R2 free tier exists —
   verify current storage/operation limits at setup.
4. **First admin:** set `ADMIN_EMAILS=you@example.com` before your first
   sign-in; that account is created as admin and can open `/admin`.
5. **Invite-only beta (optional):** set `BETA_ALLOWLIST=a@example.com,b@example.com`.
   Non-listed emails get the same generic response as everyone else but no
   code is sent; the login page states the beta is invite-only.
6. **Quotas (optional):** Free-plan `QUOTA_MAX_PROJECTS` (20),
   `QUOTA_MAX_EXPORTS_PER_DAY` (10), `QUOTA_MAX_STORAGE_MB` (500),
   `QUOTA_MAX_UPLOAD_MB` (100), `QUOTA_MAX_SCHEDULED_POSTS` (30),
   `QUOTA_MAX_SEATS` (1); paid-plan overrides are documented in the
   monetization runbook above.
7. **Team workspaces:** migration `005_workspaces.sql` (applied by the
   same `db:migrate`) plus the email setup in step 2 for invite emails
   (without it, owners copy invite links manually). Optional caps:
   `WORKSPACE_MAX_OWNED_PER_USER` (5), `WORKSPACE_INVITE_TTL_DAYS` (7).
   If `BETA_ALLOWLIST` is set, invited teammates must also be on it to
   sign in and accept — the invite UI warns when they are not.
8. **Onboarding sync:** migration `006_onboarding.sql` (same
   `db:migrate`) adds `users.onboarding_state` for per-account guide
   progress. Apply it before deploying Slice 9 code; without cloud
   accounts the guide is local-only and needs nothing.

Security notes: OTPs are hashed, 10-minute expiry, 5-attempt cap, resend
cooldown + hourly rate limits per email/IP, no account enumeration; sessions
are hashed server-side behind an httpOnly SameSite=Lax cookie (Secure in
production); personal project/media/schedule queries are owner-scoped and
workspace rows are membership/role-checked server-side (non-members get
404, viewers cannot write); invite tokens are hashed, single-use and
expiring. Export counting is
client-reported (rendering is in-browser), so the daily export quota is a
soft limit for honest clients, not a security boundary.

### cPanel standalone deploy (Passenger)

`next.config.ts` sets `output: "standalone"`, so `npm run build` emits a
self-contained server under `.next/standalone` (traced `node_modules`
included — **no `npm install` on the host**, which keeps the deploy small
enough for shared-hosting inode quotas). The repo-root `server.js` is the
Passenger startup file: it pins `PORT` (supplied by cPanel, default 3000)
and `HOSTNAME=0.0.0.0`, then hands off to the standalone server.

Package exactly this tree (nothing else — no source, no dev
`node_modules`, no `.env` files; env vars go in the cPanel Node app
settings):

```
<app-root>/                     <- cPanel Node app root (outside docroot)
  server.js                     <- Passenger startup file (repo root)
  standalone/
    server.js                   <- generated by next build
    package.json                <- generated by next build
    node_modules/               <- traced by next build
    .next/                      <- generated server build
      static/                   <- COPY of .next/static (required)
    public/                     <- COPY of public/ (required)
```

Build + package (from a clean checkout):

```bash
npm ci
npm run build
rm -rf deploy && mkdir -p deploy/standalone
cp server.js deploy/
cp -a .next/standalone/. deploy/standalone/
cp -a .next/static deploy/standalone/.next/static
cp -a public deploy/standalone/public
tar -czf vidbuilder-deploy.tgz -C deploy .
```

Forgetting either copy is the classic standalone trap: without
`.next/static` pages load unstyled/without JS, without `public/` the PWA
icons 404. Smoke-test the exact tree before uploading:

```bash
cd deploy && PORT=3100 node server.js   # then curl /, /editor, /pricing, /login
```

On cPanel: create the Node app (application root = the extracted tree,
startup file = `server.js`, Node >= 20.9), set env vars there
(`DATABASE_URL`, email — Resend or SMTP —, `ADMIN_EMAILS`, `APP_URL`, …),
and restart the app. Permissions matter on LiteSpeed/Passenger: app root
`755`, `.htaccess` `644` (a `660` `.htaccess` is silently unreadable and
the app 404s); if the app shows stopped, start it via the Node selector
(`cloudlinux-selector start --json --interpreter nodejs --app-root <root>`)
so the Passenger block in `.htaccess` is regenerated. Apply DB migrations
(`npm run db:migrate` with `DATABASE_URL` set, from any machine) before
first sign-in. Redeploy = rebuild, repackage, replace `standalone/` +
`server.js`, restart; keep the previous tarball for rollback.

### Music & SFX (built-in starter library)

The editor ships a small starter library: **6 music loops** (Dawn
Arpeggio, Bright Pulse, Deep Focus, Story Tension, Playful Bounce, Night
Drive) and **5 per-scene sound effects** (Whoosh, Pop, Ding, Riser, Thump,
played at the scene start). Every sound is **synthesized in the browser**
with WebAudio from deterministic recipes in `lib/editor/audio-library.ts` —
there are no audio files, no samples and no copyrighted material.
**Licence:** the sounds are generated by VidBuilder itself and are free to
use in videos you make with VidBuilder, commercially, with no credit
required (the packaging export notes the track/effects used anyway).
Picking a built-in track replaces uploaded music and vice versa; the upload
path is unchanged, and uploaded files remain your responsibility to clear.

Music defaults to **half the voice level (-6.0 dB relative to the
voiceover)** with a fixed gain — no ducking, no compression — in both
preview playback and the export audio mix; the music and SFX volume
sliders (labelled in dB vs voice) adjust it, with a one-tap reset to
-6.0 dB. Preview and export schedule the identical synth events, so what
you hear is what renders. Browsers without WebAudio cannot preview the
built-in sounds and say so; export still needs WebCodecs AAC (below), and
audio is never silently dropped.

### Editor requirements & limits

- Export uses WebCodecs (H.264 + AAC): use a recent Chrome/Edge on Android or
  desktop. Browsers without AAC encoding get an explicit choice to export
  without audio — audio is never silently dropped.
- Rendering happens on-device; full-quality/long exports take a while on
  phones and very large uploads can fill browser storage.
- Stock search is optional: set `PEXELS_API_KEY` server-side (see
  `.env.example`, free key from pexels.com/api). Without it, the stock route
  returns 503 and the editor works with uploaded media.

## Stack

- [Next.js 16](https://nextjs.org) (App Router) + React 19 + TypeScript (strict)
- [Tailwind CSS 4](https://tailwindcss.com) with a premium dark theme
- [shadcn/ui](https://ui.shadcn.com) conventions (components in `components/ui/`)
- [lucide-react](https://lucide.dev) icons, Inter font via `next/font`
- `pg` + raw SQL for Postgres (Neon); Resend via plain fetch, SMTP via
  nodemailer (zero-dependency), S3-compatible storage via SigV4

## Getting started

Requires Node.js >= 20.9.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

| Command             | What it does                          |
| ------------------- | ------------------------------------- |
| `npm run dev`       | Start the development server          |
| `npm run build`     | Production build                      |
| `npm run start`     | Serve the production build            |
| `npm run lint`      | ESLint (Next core-web-vitals + TS)     |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`)     |
| `npm test`          | Unit tests (Vitest)                   |
| `npm run db:migrate`| Apply SQL migrations (needs DATABASE_URL) |
| `node scripts/generate-icons.mjs` | Regenerate PWA icons in `public/icons/` |

CI (`.github/workflows/ci.yml`) runs install, lint, typecheck, tests, and build on
every push and pull request.

## Project structure

```
app/                  Routes: / (landing), /editor, /schedule, /pricing, /offline,
                      /manifest.webmanifest, /sw.js (PWA),
                      /billing, /workspaces (+ /workspaces/accept), /login,
                      /admin, /terms, /privacy, /api/*
                      (auth, projects, media, usage, exports, admin, billing/
                      webhooks, pexels, ai BYOK proxies, schedule CRUD/
                      bulk/remind, youtube status/connect/callback/upload,
                      workspaces CRUD/members/invites/leave/transfer/accept, onboarding)
components/landing/   Hero, Features, HowItWorks, EarlyAccess sections
components/editor/    Editor UI (client component, local + cloud sync)
components/auth/      Account menu / session probe
components/billing/   Pricing and billing client UI
components/workspaces/ Workspace switcher, management + invite-accept UI
lib/workspaces/       Brand-kit model + application, roles (+tests)
components/onboarding/ First-run guide panel (sample + 3-step checklist)
lib/onboarding/       Guide state, sample project, merge logic (+tests)
components/pwa/       SW registration, install/update prompts, offline indicator
lib/pwa/              Manifest + cache-rule logic, SW source builder (+tests)
public/icons/         Procedurally generated PWA icons (scripts/generate-icons.mjs)
components/ui/        shadcn/ui primitives (currently: Button)
components/           SiteHeader, SiteFooter
lib/editor/           Project model, scene/timing logic (+tests), IndexedDB,
                      shared canvas drawing, WebCodecs MP4 export
lib/ai/               Phase 3 shared AI logic: prompts, usage estimates,
                      structured-output parsing, transcript alignment
lib/schedule/         Phase 4: planner types/logic (timezones, bulk queue,
                      conflicts, CSV/ICS/ZIP packs +tests), local IDB queue
components/schedule/  Calendar/agenda UI, bulk queue, WoopSocial handoff,
                      YouTube upload panel
lib/billing/          Phase 5 plan definitions + entitlement resolution
lib/server/           Phase 2: config, store (pg + in-memory for tests),
                      email-OTP auth, mailer, SigV4 storage presigning,
                      validation, quota services (+tests); Phase 3 AI
                      provider adapters/proxy guards (+tests); Phase 5
                      billing services + signed webhook handlers (+tests)
db/migrations/        SQL migrations; scripts/migrate.mjs applies them
lib/                  Shared utilities (cn)
```
