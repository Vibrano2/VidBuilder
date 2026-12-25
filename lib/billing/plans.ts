/**
 * Phase 5 plans + entitlements (pure, shared client/server — no secrets).
 *
 * Final prices (owner decision, 2026-12-23; annual added Slice 5):
 * Creator ₦4,900 / $7 per month or ₦49,000 / $70 per year, Pro
 * ₦12,900 / $15 per month or ₦129,000 / $150 per year — annual is
 * 10× monthly (2 months free). Amounts stay env-overridable for
 * operations, but defaults are the final prices.
 * Until a payment provider is configured the pricing page shows these
 * prices with payments honestly marked as not open yet.
 *
 * AI assist stays bring-your-own-key on every plan — no AI credits are
 * sold, so plans only gate cloud quotas and editor/scheduling features.
 */

export type PlanId = "free" | "creator" | "pro";
export const PLAN_IDS: PlanId[] = ["free", "creator", "pro"];
export const PAID_PLAN_IDS: PlanId[] = ["creator", "pro"];
export const isPlanId = (v: unknown): v is PlanId =>
  v === "free" || v === "creator" || v === "pro";
export const isPaidPlanId = (v: unknown): v is "creator" | "pro" =>
  v === "creator" || v === "pro";

/** Billing interval. Annual = 10× monthly by default (2 months free). */
export type BillingInterval = "monthly" | "annual";
export const BILLING_INTERVALS: BillingInterval[] = ["monthly", "annual"];
export const isBillingInterval = (v: unknown): v is BillingInterval =>
  v === "monthly" || v === "annual";
/** Parse a client/provider interval value; undefined = omitted (caller
 * defaults to monthly for backward compatibility), null = invalid. */
export function parseBillingInterval(v: unknown): BillingInterval | undefined | null {
  if (v === undefined) return undefined;
  return isBillingInterval(v) ? v : null;
}
/** Fallback period length when a provider gives no period-end date.
 * Provider dates are always authoritative when present. */
export const periodFallbackMs = (interval: BillingInterval) =>
  (interval === "annual" ? 365 : 30) * 24 * 60 * 60 * 1000;
export const periodEndFallback = (interval: BillingInterval, from: Date) =>
  new Date(from.getTime() + periodFallbackMs(interval));

/** Higher wins when comparing tiers (admin override, double-subscribe). */
export const PLAN_RANK: Record<PlanId, number> = { free: 0, creator: 1, pro: 2 };

export interface PlanQuotas {
  maxProjects: number;
  maxExportsPerDay: number;
  maxStorageBytes: number;
  /** Active queue entries (draft/scheduled/ready) in the cloud planner. */
  maxScheduledPosts: number;
  /** Bulk one-per-day queueing in cloud mode (local mode is unchanged). */
  bulkQueue: boolean;
  /** 1080-tier export (short side 1080, any aspect ratio) for signed-in
   *  users; local mode is unchanged. */
  export1080: boolean;
  /** Template ids available to signed-in users on this plan. */
  templates: string[];
  /** Team-workspace seats, owner included. Free = 1 (personal only);
   * Creator = 3, Pro = 10 by default, env-overridable. While no payment
   * provider is configured the beta gate raises this to the Creator
   * level (see entitlementFor) — there is no way to upgrade yet. */
  maxWorkspaceSeats: number;
}

export interface PlanDef {
  id: PlanId;
  name: string;
  blurb: string;
  /** Monthly price in kobo (NGN × 100) for Paystack. */
  priceNgnKobo: number;
  /** Monthly price in cents (USD × 100) for Stripe. */
  priceUsdCents: number;
  /** Annual price in kobo (NGN × 100) for Paystack: 10× monthly unless
   * BILLING_PRICE_<TIER>_NGN_ANNUAL overrides it. */
  annualPriceNgnKobo: number;
  /** Annual price in cents (USD × 100) for Stripe: 10× monthly unless
   * BILLING_PRICE_<TIER>_USD_ANNUAL overrides it. */
  annualPriceUsdCents: number;
  quotas: PlanQuotas;
}

/** Server-resolved price for a plan + interval + currency, in minor units
 * (kobo / cents). The only price source checkout/verification may use —
 * client-supplied amounts are never trusted. */
export function planPriceMinor(
  plan: PlanDef, interval: BillingInterval, currency: "NGN" | "USD",
): number {
  if (currency === "NGN") {
    return interval === "annual" ? plan.annualPriceNgnKobo : plan.priceNgnKobo;
  }
  return interval === "annual" ? plan.annualPriceUsdCents : plan.priceUsdCents;
}

const MB = 1024 * 1024;
// Every template in lib/editor/types TEMPLATE_IDS. Free signed-in users get
// Faceless Story once payments open; paid plans (and everyone, while the
// beta feature gates stay open) get all of them.
const ALL_TEMPLATES = [
  "faceless-story", "facts-quotes", "product-promo",
  "news-flash", "quote-card", "listicle", "tutorial",
];

function int(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
/** Money env values are major units (naira / dollars, decimals allowed). */
function moneyMinor(v: string | undefined, fallbackMinor: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : fallbackMinor;
}

export interface FreeQuotaBase {
  maxProjects: number;
  maxExportsPerDay: number;
  maxStorageBytes: number;
}

/**
 * Build the plan catalogue from env. The Free tier inherits the Phase 2
 * QUOTA_* values so existing deployments keep identical free limits.
 * Paid-tier quotas/prices use PLAN_<TIER>_* / BILLING_PRICE_* overrides.
 */
export function getPlans(
  env: Record<string, string | undefined> = {},
  freeBase: FreeQuotaBase = { maxProjects: 20, maxExportsPerDay: 10, maxStorageBytes: 500 * MB },
): Record<PlanId, PlanDef> {
  const tier = (
    prefix: string,
    defaults: { projects: number; exports: number; storageMb: number; scheduled: number; seats: number },
  ): PlanQuotas => ({
    maxProjects: int(env[`${prefix}_MAX_PROJECTS`], defaults.projects),
    maxExportsPerDay: int(env[`${prefix}_MAX_EXPORTS_PER_DAY`], defaults.exports),
    maxStorageBytes: int(env[`${prefix}_MAX_STORAGE_MB`], defaults.storageMb) * MB,
    maxScheduledPosts: int(env[`${prefix}_MAX_SCHEDULED_POSTS`], defaults.scheduled),
    bulkQueue: true,
    export1080: true,
    templates: ALL_TEMPLATES,
    maxWorkspaceSeats: int(env[`${prefix}_MAX_SEATS`], defaults.seats),
  });
  // Annual defaults to exactly 10× the resolved monthly price (so a
  // monthly env override scales annual with it); an explicit
  // BILLING_PRICE_<TIER>_<CUR>_ANNUAL override wins. Invalid/≤0 annual
  // values fall back to 10× monthly, never to a free/negative price.
  const prices = (tierName: string, ngnMonthly: number, usdMonthly: number) => {
    const priceNgnKobo = moneyMinor(env[`BILLING_PRICE_${tierName}_NGN`], ngnMonthly * 100);
    const priceUsdCents = moneyMinor(env[`BILLING_PRICE_${tierName}_USD`], usdMonthly * 100);
    return {
      priceNgnKobo,
      priceUsdCents,
      annualPriceNgnKobo: moneyMinor(env[`BILLING_PRICE_${tierName}_NGN_ANNUAL`], priceNgnKobo * 10),
      annualPriceUsdCents: moneyMinor(env[`BILLING_PRICE_${tierName}_USD_ANNUAL`], priceUsdCents * 10),
    };
  };
  return {
    free: {
      id: "free",
      name: "Free",
      blurb: "Local editor with no account, plus a free cloud account for sync.",
      priceNgnKobo: 0,
      priceUsdCents: 0,
      annualPriceNgnKobo: 0,
      annualPriceUsdCents: 0,
      quotas: {
        maxProjects: freeBase.maxProjects,
        maxExportsPerDay: freeBase.maxExportsPerDay,
        maxStorageBytes: freeBase.maxStorageBytes,
        maxScheduledPosts: int(env.QUOTA_MAX_SCHEDULED_POSTS, 30),
        bulkQueue: false,
        export1080: false,
        templates: ["faceless-story"],
        // 1 seat = personal workspace only; team invites need a paid plan
        // (or the beta gate while payments are closed).
        maxWorkspaceSeats: int(env.QUOTA_MAX_SEATS, 1),
      },
    },
    creator: {
      id: "creator",
      name: "Creator",
      blurb: "For posting every day: more cloud room, full-quality export, bulk queue.",
      // Final price: ₦4,900 / $7 per month, ₦49,000 / $70 per year.
      ...prices("CREATOR", 4900, 7),
      quotas: tier("PLAN_CREATOR", { projects: 100, exports: 50, storageMb: 5120, scheduled: 200, seats: 3 }),
    },
    pro: {
      id: "pro",
      name: "Pro",
      blurb: "For multiple channels and big stockpiles: the highest cloud limits.",
      // Final price: ₦12,900 / $15 per month, ₦129,000 / $150 per year.
      ...prices("PRO", 12900, 15),
      quotas: tier("PLAN_PRO", { projects: 500, exports: 200, storageMb: 25600, scheduled: 1000, seats: 10 }),
    },
  };
}

export const formatNgn = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: kobo % 100 ? 2 : 0 })}`;
export const formatUsd = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Cloud storage in friendly units: 500 MB stays MB; 5,120 MB shows as
 * 5 GB and 25,600 MB as 25 GB (never a four/five-digit MB figure). */
export function formatStorage(bytes: number): string {
  const mb = bytes / MB;
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${Math.round(mb).toLocaleString()} MB`;
}

/** Rounded monthly equivalent of an annual price, in minor units, for
 * display only (the annual price itself is unchanged): NGN to the
 * nearest ₦100 (₦49,000/yr -> about ₦4,100/mo), USD to the nearest
 * 10c ($70/yr -> about $5.80/mo). */
export function monthlyEquivalentMinor(annualMinor: number, currency: "NGN" | "USD"): number {
  const monthly = annualMinor / 12;
  const step = currency === "NGN" ? 100 * 100 : 10;
  return Math.round(monthly / step) * step;
}

// ---- entitlement resolution ----

export type SubscriptionStatus =
  | "active" | "trialing" | "past_due" | "cancelled"
  | "expired" | "unpaid" | "incomplete";

export interface SubscriptionLike {
  plan: PlanId;
  status: SubscriptionStatus;
  provider: string; // 'paystack' | 'stripe' | 'admin'
  /** Null for admin grants / legacy rows (treated as monthly). */
  interval?: BillingInterval | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface Entitlement {
  planId: PlanId;
  quotas: PlanQuotas;
  source: "free" | "subscription" | "admin";
  /** Human state for UI: free, active, grace, cancel-pending, admin grant… */
  state: "free" | "active" | "grace" | "cancel-pending" | "admin-grant";
  provider: string | null;
  /** Billing interval of the winning subscription; null on Free/admin. */
  interval: BillingInterval | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  graceEndsAt: Date | null;
}

export const DEFAULT_GRACE_DAYS = 7;

/**
 * Resolve what a signed-in user is entitled to right now.
 *
 * Rules (downgrade never deletes data — over-quota users keep read/export
 * access to what exists; only new creation is blocked by quota checks):
 * - An unexpired admin grant overrides everything.
 * - active/trialing subscription: paid until currentPeriodEnd.
 * - cancel-at-period-end (or provider-cancelled with time left): paid
 *   until currentPeriodEnd, then Free.
 * - past_due: paid through a grace window after currentPeriodEnd
 *   (default 7 days), then Free.
 * - anything else (expired/unpaid/incomplete/no subscription): Free.
 * Interval (monthly/annual) changes only the period length the provider
 * reports in currentPeriodEnd — the rules above are identical, so an
 * annual subscriber keeps paid features for the full paid year, then
 * the same grace/cancel-at-period-end handling applies.
 */
export function resolveEntitlement(
  plans: Record<PlanId, PlanDef>,
  subscriptions: SubscriptionLike[],
  now = new Date(),
  graceDays = DEFAULT_GRACE_DAYS,
): Entitlement {
  const free: Entitlement = {
    planId: "free", quotas: plans.free.quotas, source: "free", state: "free",
    provider: null, interval: null, currentPeriodEnd: null,
    cancelAtPeriodEnd: false, graceEndsAt: null,
  };
  const paid = subscriptions.filter((s) => isPaidPlanId(s.plan));

  const grant = paid
    .filter((s) => s.provider === "admin" && s.status === "active"
      && (!s.currentPeriodEnd || s.currentPeriodEnd > now))
    .sort((a, b) => PLAN_RANK[b.plan] - PLAN_RANK[a.plan])[0];
  if (grant) {
    return {
      planId: grant.plan, quotas: plans[grant.plan].quotas, source: "admin",
      state: "admin-grant", provider: "admin", interval: null,
      currentPeriodEnd: grant.currentPeriodEnd,
      cancelAtPeriodEnd: false, graceEndsAt: null,
    };
  }

  const candidates = paid
    .filter((s) => s.provider !== "admin")
    .map((s): Entitlement | null => {
      const end = s.currentPeriodEnd;
      const base = {
        planId: s.plan, quotas: plans[s.plan].quotas, source: "subscription" as const,
        provider: s.provider, interval: s.interval ?? "monthly" as BillingInterval,
        currentPeriodEnd: end,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd, graceEndsAt: null as Date | null,
      };
      if (s.status === "active" || s.status === "trialing") {
        if (end && end <= now) return null; // period over, no renewal recorded
        return { ...base, state: s.cancelAtPeriodEnd ? "cancel-pending" : "active" };
      }
      if (s.status === "cancelled") {
        // Provider disabled it, but paid time may remain.
        if (end && end > now) return { ...base, state: "cancel-pending", cancelAtPeriodEnd: true };
        return null;
      }
      if (s.status === "past_due") {
        const anchor = end ?? now;
        const graceEndsAt = new Date(anchor.getTime() + graceDays * 24 * 60 * 60 * 1000);
        if (now <= graceEndsAt) return { ...base, state: "grace", graceEndsAt };
        return null;
      }
      return null; // expired / unpaid / incomplete
    })
    .filter((e): e is Entitlement => e !== null)
    .sort((a, b) => PLAN_RANK[b.planId] - PLAN_RANK[a.planId]);

  return candidates[0] ?? free;
}

/** True when the user already holds a live paid entitlement (any provider),
 * so a second checkout would double-subscribe them. Admin grants don't
 * block checkout (they may still choose to pay), but a live paid
 * subscription does — change/cancel it instead. */
export function hasLivePaidSubscription(ent: Entitlement): boolean {
  return ent.source === "subscription" && isPaidPlanId(ent.planId);
}

export function planFeatureLines(plan: PlanDef): string[] {
  const q = plan.quotas;
  const lines: string[] = [];
  // Paid tiers lead with what they inherit, then the raised limits.
  if (plan.id === "creator") lines.push("Everything in Free, plus:");
  if (plan.id === "pro") lines.push("Everything in Creator, plus:");
  lines.push(
    `${q.maxProjects} cloud projects`,
    `${q.maxExportsPerDay} exports/day (signed in)`,
    `${formatStorage(q.maxStorageBytes)} cloud media storage`,
    `${q.maxScheduledPosts} scheduled posts in the planner queue`,
    q.bulkQueue ? "Bulk one-per-day scheduling queue" : "One-by-one scheduling (bulk queue on paid plans)",
    q.export1080 ? "1080-tier full-quality export (all aspect ratios)" : "720-tier export signed in (1080 tier on paid plans; local mode unaffected)",
    q.templates.length >= ALL_TEMPLATES.length ? `All ${ALL_TEMPLATES.length} templates` : "Faceless Story template signed in (all templates on paid plans; local mode unaffected)",
    q.maxWorkspaceSeats > 1 ? `Team workspace with up to ${q.maxWorkspaceSeats} seats (owner included)` : "Personal workspace only (team seats on Creator/Pro)",
    "AI assist with your own API key (all plans — no AI credits sold)",
  );
  return lines;
}
