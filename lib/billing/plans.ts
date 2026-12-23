/**
 * Phase 5 plans + entitlements (pure, shared client/server — no secrets).
 *
 * PRICES ARE PLACEHOLDERS. The owner has not set final prices yet: every
 * amount below is env-overridable and must not be presented as final on
 * public copy until a payment provider is configured (the pricing page
 * hides amounts and says pricing is not final while unconfigured).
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
  /** 1080×1920 export for signed-in users (local mode is unchanged). */
  export1080: boolean;
  /** Template ids available to signed-in users on this plan. */
  templates: string[];
}

export interface PlanDef {
  id: PlanId;
  name: string;
  blurb: string;
  /** Monthly price in kobo (NGN × 100) for Paystack. Placeholder default. */
  priceNgnKobo: number;
  /** Monthly price in cents (USD × 100) for Stripe. Placeholder default. */
  priceUsdCents: number;
  quotas: PlanQuotas;
}

const MB = 1024 * 1024;
const ALL_TEMPLATES = ["faceless-story", "facts-quotes", "product-promo"];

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
    defaults: { projects: number; exports: number; storageMb: number; scheduled: number },
  ): PlanQuotas => ({
    maxProjects: int(env[`${prefix}_MAX_PROJECTS`], defaults.projects),
    maxExportsPerDay: int(env[`${prefix}_MAX_EXPORTS_PER_DAY`], defaults.exports),
    maxStorageBytes: int(env[`${prefix}_MAX_STORAGE_MB`], defaults.storageMb) * MB,
    maxScheduledPosts: int(env[`${prefix}_MAX_SCHEDULED_POSTS`], defaults.scheduled),
    bulkQueue: true,
    export1080: true,
    templates: ALL_TEMPLATES,
  });
  return {
    free: {
      id: "free",
      name: "Free",
      blurb: "Local editor with no account, plus a free cloud account for sync.",
      priceNgnKobo: 0,
      priceUsdCents: 0,
      quotas: {
        maxProjects: freeBase.maxProjects,
        maxExportsPerDay: freeBase.maxExportsPerDay,
        maxStorageBytes: freeBase.maxStorageBytes,
        maxScheduledPosts: int(env.QUOTA_MAX_SCHEDULED_POSTS, 30),
        bulkQueue: false,
        export1080: false,
        templates: ["faceless-story"],
      },
    },
    creator: {
      id: "creator",
      name: "Creator",
      blurb: "For posting every day: more cloud room, full-quality export, bulk queue.",
      // PLACEHOLDER prices — owner decision pending (see README runbook).
      priceNgnKobo: moneyMinor(env.BILLING_PRICE_CREATOR_NGN, 7500 * 100),
      priceUsdCents: moneyMinor(env.BILLING_PRICE_CREATOR_USD, 9 * 100),
      quotas: tier("PLAN_CREATOR", { projects: 100, exports: 50, storageMb: 5120, scheduled: 200 }),
    },
    pro: {
      id: "pro",
      name: "Pro",
      blurb: "For multiple channels and big stockpiles: the highest cloud limits.",
      // PLACEHOLDER prices — owner decision pending (see README runbook).
      priceNgnKobo: moneyMinor(env.BILLING_PRICE_PRO_NGN, 19500 * 100),
      priceUsdCents: moneyMinor(env.BILLING_PRICE_PRO_USD, 24 * 100),
      quotas: tier("PLAN_PRO", { projects: 500, exports: 200, storageMb: 25600, scheduled: 1000 }),
    },
  };
}

export const formatNgn = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: kobo % 100 ? 2 : 0 })}`;
export const formatUsd = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// ---- entitlement resolution ----

export type SubscriptionStatus =
  | "active" | "trialing" | "past_due" | "cancelled"
  | "expired" | "unpaid" | "incomplete";

export interface SubscriptionLike {
  plan: PlanId;
  status: SubscriptionStatus;
  provider: string; // 'paystack' | 'stripe' | 'admin'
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
 */
export function resolveEntitlement(
  plans: Record<PlanId, PlanDef>,
  subscriptions: SubscriptionLike[],
  now = new Date(),
  graceDays = DEFAULT_GRACE_DAYS,
): Entitlement {
  const free: Entitlement = {
    planId: "free", quotas: plans.free.quotas, source: "free", state: "free",
    provider: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null,
  };
  const paid = subscriptions.filter((s) => isPaidPlanId(s.plan));

  const grant = paid
    .filter((s) => s.provider === "admin" && s.status === "active"
      && (!s.currentPeriodEnd || s.currentPeriodEnd > now))
    .sort((a, b) => PLAN_RANK[b.plan] - PLAN_RANK[a.plan])[0];
  if (grant) {
    return {
      planId: grant.plan, quotas: plans[grant.plan].quotas, source: "admin",
      state: "admin-grant", provider: "admin",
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
        provider: s.provider, currentPeriodEnd: end,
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
  const lines = [
    `${q.maxProjects} cloud projects`,
    `${q.maxExportsPerDay} exports/day (signed in)`,
    `${Math.round(q.maxStorageBytes / MB).toLocaleString()} MB cloud media storage`,
    `${q.maxScheduledPosts} scheduled posts in the planner queue`,
    q.bulkQueue ? "Bulk one-per-day scheduling queue" : "One-by-one scheduling (bulk queue on paid plans)",
    q.export1080 ? "1080×1920 full-quality export" : "720×1280 export signed in (1080×1920 on paid plans; local mode unaffected)",
    q.templates.length >= ALL_TEMPLATES.length ? "All 3 templates" : "Faceless Story template signed in (all templates on paid plans; local mode unaffected)",
    "AI assist with your own API key (all plans — no AI credits sold)",
  ];
  return lines;
}
