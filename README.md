# VidBuilder

VidBuilder is an AI short-video generator in development. The goal: turn a topic
into a ready-to-post vertical short — script, voiceover, visuals, captions —
with scheduling for YouTube Shorts, TikTok, and Instagram Reels.

## Status: beta editor + optional cloud accounts + beta paid plans

The landing page plus a working **browser editor at `/editor`**: script →
scenes, voiceover/music upload, per-scene visuals (upload, or Pexels stock
search when configured), captions with word highlight, 3 templates, 9:16
preview, in-browser MP4 export (720×1280 or 1080×1920, up to 90s), and a
packaging text export. Without an account, projects and media save in the
browser's IndexedDB (local mode).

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
MP4 when uploading. Email reminders are manual-send via the Resend seam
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
Paystack (NGN) and Stripe (USD) hosted checkout, signed idempotent
webhooks (migration `003_billing.sql`), entitlement-based cloud quotas,
cancel-at-period-end, past-due grace, admin plan grants, and an admin
billing view. No card data touches this server. AI remains
bring-your-own-key on every plan — no AI credits are sold. While no
payment provider is configured, final prices are shown with payments
honestly marked as opening soon (purchase buttons disabled), checkout
and webhooks fail closed with 503, and paid feature gates
(bulk queue, 1080p, extra templates) stay open for signed-in beta users;
numeric cloud quotas still apply. Downgrading never deletes projects,
media, or schedule entries.

> **Final prices (owner decision, 2026-12-23):** Creator **₦4,900 / $7**
> and Pro **₦12,900 / $15** per month, monthly only (no annual billing).
> Paystack plans must be created at exactly ₦4,900 / ₦12,900 and Stripe
> prices at exactly $7 / $15.

### Monetization runbook

Defaults (all env-overridable; see `.env.example`):

| Plan | Price / month | Cloud projects | Exports/day | Storage | Active scheduled posts | Bulk | 1080p | Templates |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| Free | ₦0 / $0 | 20 (`QUOTA_*`) | 10 | 500 MB | 30 | No* | No* | Faceless Story* |
| Creator | ₦4,900 / $7 | 100 | 50 | 5 GB | 200 | Yes | Yes | All |
| Pro | ₦12,900 / $15 | 500 | 200 | 25 GB | 1,000 | Yes | Yes | All |

\* Feature gates stay open during the unconfigured-payment beta, as above.
Signed-out local mode is unchanged. Plan quota overrides use
`PLAN_CREATOR_*` / `PLAN_PRO_*`; price overrides use
`BILLING_PRICE_{CREATOR,PRO}_{NGN,USD}` in major units.
`BILLING_GRACE_DAYS` defaults to 7.

1. Apply migration `003_billing.sql` with `npm run db:migrate` after setting
   `DATABASE_URL`; set `APP_URL` to the public deployment origin.
2. **Paystack:** create monthly Creator/Pro plans at exactly ₦4,900 and
   ₦12,900, set `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_CREATOR`, and
   `PAYSTACK_PLAN_PRO`, and register webhook
   `https://YOUR_DOMAIN/api/billing/webhooks/paystack`.
3. **Stripe:** create product and monthly recurring Creator/Pro prices at
   exactly $7 and $15; set `STRIPE_SECRET_KEY`,
   `STRIPE_PRICE_CREATOR`, and `STRIPE_PRICE_PRO`. Register webhook
   `https://YOUR_DOMAIN/api/billing/webhooks/stripe` for
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, and `invoice.payment_failed`; set its signing secret as
   `STRIPE_WEBHOOK_SECRET`.
4. **Test mode:** use provider test keys/plans/prices and test cards in
   hosted checkout; verify activation, `/billing` usage/history, cancel,
   Stripe plan change/portal, failed-payment grace, and webhook replay.
   Paystack plan changes are intentionally cancel-then-resubscribe.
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
2. **Email (Resend):** create a Resend account, verify a sending domain (or
   use their test sender for a first check), set `RESEND_API_KEY` and
   `EMAIL_FROM` (e.g. `VidBuilder <login@yourdomain.com>`). Without both,
   sign-in returns 503. Free-tier sending limits apply — verify at setup.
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
   `QUOTA_MAX_UPLOAD_MB` (100), `QUOTA_MAX_SCHEDULED_POSTS` (30); paid-plan
   overrides are documented in the monetization runbook above.

Security notes: OTPs are hashed, 10-minute expiry, 5-attempt cap, resend
cooldown + hourly rate limits per email/IP, no account enumeration; sessions
are hashed server-side behind an httpOnly SameSite=Lax cookie (Secure in
production); all project/media queries are owner-scoped. Export counting is
client-reported (rendering is in-browser), so the daily export quota is a
soft limit for honest clients, not a security boundary.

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
- `pg` + raw SQL for Postgres (Neon); Resend + S3-compatible storage via
  plain fetch/SigV4 — no heavy SDKs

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

CI (`.github/workflows/ci.yml`) runs install, lint, typecheck, tests, and build on
every push and pull request.

## Project structure

```
app/                  Routes: / (landing), /editor, /schedule, /pricing,
                      /billing, /login, /admin, /terms, /privacy, /api/*
                      (auth, projects, media, usage, exports, admin, billing/
                      webhooks, pexels, ai BYOK proxies, schedule CRUD/
                      bulk/remind, youtube status/connect/callback/upload)
components/landing/   Hero, Features, HowItWorks, EarlyAccess sections
components/editor/    Editor UI (client component, local + cloud sync)
components/auth/      Account menu / session probe
components/billing/   Pricing and billing client UI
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
