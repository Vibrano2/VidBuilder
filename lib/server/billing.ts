/**
 * Phase 5 billing services: entitlement lookup, hosted checkout
 * (Paystack NGN / Stripe USD), cancel/change-plan, admin grants.
 * No SDKs — plain fetch, matching the rest of the codebase. No card data
 * ever touches this server: checkout is hosted by the provider, amounts
 * and plan codes are always set server-side from config.
 */
import {
  hasLivePaidSubscription, isPaidPlanId, resolveEntitlement,
  type Entitlement, type PlanId,
} from "@/lib/billing/plans";
import {
  billingConfigured, paystackConfigured, stripeConfigured, type ServerConfig,
} from "./config";
import { isError, type ServiceError } from "./services";
import type { Store, SubscriptionRow, User } from "./store";

export { isError, type ServiceError };
const err = (status: number, error: string): ServiceError => ({ status, error });

export type FetchFn = typeof fetch;

export const PAYSTACK_BASE = "https://api.paystack.co";
export const STRIPE_BASE = "https://api.stripe.com";

export const BILLING_UNCONFIGURED =
  "Paid plans are not configured on this deployment yet. The free plan and local editor keep working.";

export async function entitlementFor(
  store: Store, config: ServerConfig, user: User, now = new Date(),
): Promise<Entitlement> {
  const subs = await store.listSubscriptions(user.id);
  const ent = resolveEntitlement(config.plans, subs, now, config.billing.graceDays);
  // Beta policy: while no payment provider is configured there is no way
  // to upgrade, so paid *feature* gates (bulk queue, 1080p, templates)
  // stay open for signed-in users. Numeric cloud quotas still apply.
  // The moment a provider is configured, plan gates apply as configured.
  if (ent.planId === "free" && !billingConfigured(config)) {
    return {
      ...ent,
      quotas: { ...ent.quotas, bulkQueue: true, export1080: true, templates: config.plans.creator.quotas.templates },
    };
  }
  return ent;
}

export function serializeSubscription(s: SubscriptionRow) {
  return {
    id: s.id, provider: s.provider, plan: s.plan, status: s.status,
    currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    createdAt: s.createdAt.toISOString(), updatedAt: s.updatedAt.toISOString(),
  };
}

export function serializeEntitlement(ent: Entitlement) {
  return {
    planId: ent.planId, source: ent.source, state: ent.state,
    provider: ent.provider,
    currentPeriodEnd: ent.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: ent.cancelAtPeriodEnd,
    graceEndsAt: ent.graceEndsAt?.toISOString() ?? null,
    quotas: {
      maxProjects: ent.quotas.maxProjects,
      maxExportsPerDay: ent.quotas.maxExportsPerDay,
      maxStorageBytes: ent.quotas.maxStorageBytes,
      maxScheduledPosts: ent.quotas.maxScheduledPosts,
      bulkQueue: ent.quotas.bulkQueue,
      export1080: ent.quotas.export1080,
      templates: ent.quotas.templates,
    },
  };
}

// ---- checkout rate limiting (per user, in-memory; webhooks use signatures) ----
const checkoutHits = new Map<string, number[]>();
export const CHECKOUT_MAX_PER_HOUR = 10;
export function checkoutRateLimited(userId: string, now = new Date()): boolean {
  const since = now.getTime() - 60 * 60 * 1000;
  const hits = (checkoutHits.get(userId) ?? []).filter((t) => t >= since);
  if (hits.length >= CHECKOUT_MAX_PER_HOUR) {
    checkoutHits.set(userId, hits);
    return true;
  }
  hits.push(now.getTime());
  checkoutHits.set(userId, hits);
  return false;
}
export function resetCheckoutRateLimit() { checkoutHits.clear(); }

function appUrl(config: ServerConfig, reqOrigin?: string): string {
  return config.billing.appUrl || reqOrigin || "http://localhost:3000";
}

async function providerJson(
  fetchFn: FetchFn, url: string, init: RequestInit,
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const res = await fetchFn(url, init);
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, body };
}

export interface CheckoutInput { provider?: unknown; plan?: unknown }

/**
 * Start hosted checkout for a paid plan. Server sets plan code/price and
 * amount from config — client input is only provider + plan id.
 * One live paid subscription per user across providers: a second checkout
 * is refused (change or cancel the existing one instead).
 */
export async function startCheckout(
  store: Store, config: ServerConfig, user: User, input: CheckoutInput,
  fetchFn: FetchFn = fetch, now = new Date(), reqOrigin?: string,
) {
  const plan = input.plan;
  if (!isPaidPlanId(plan)) return err(400, "Choose the Creator or Pro plan.");
  const provider = input.provider;
  if (provider !== "paystack" && provider !== "stripe") {
    return err(400, "Choose a payment provider (paystack or stripe).");
  }
  if (provider === "paystack" && !paystackConfigured(config)) return err(503, BILLING_UNCONFIGURED);
  if (provider === "stripe" && !stripeConfigured(config)) return err(503, BILLING_UNCONFIGURED);
  if (user.suspended) return err(403, "This account has been suspended.");
  if (checkoutRateLimited(user.id, now)) {
    return err(429, "Too many checkout attempts. Try again in an hour.");
  }
  const ent = await entitlementFor(store, config, user, now);
  if (hasLivePaidSubscription(ent)) {
    return err(409,
      `You already have an active ${config.plans[ent.planId].name} subscription via ${ent.provider}. ` +
      "Change or cancel it from Billing instead of subscribing again.");
  }
  return provider === "paystack"
    ? paystackCheckout(store, config, user, plan, fetchFn, now, reqOrigin)
    : stripeCheckout(store, config, user, plan, fetchFn, now, reqOrigin);
}

async function paystackCheckout(
  store: Store, config: ServerConfig, user: User, plan: "creator" | "pro",
  fetchFn: FetchFn, now: Date, reqOrigin?: string,
) {
  const planCode = plan === "creator"
    ? config.billing.paystack.planCreator! : config.billing.paystack.planPro!;
  const amountKobo = config.plans[plan].priceNgnKobo;
  const { ok, body } = await providerJson(fetchFn, `${PAYSTACK_BASE}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.billing.paystack.secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: amountKobo,
      plan: planCode,
      callback_url: `${appUrl(config, reqOrigin)}/billing?provider=paystack`,
      metadata: { user_id: user.id, plan },
    }),
  }).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
  const data = (body.data ?? {}) as Record<string, unknown>;
  if (!ok || body.status !== true || typeof data.authorization_url !== "string") {
    return err(502, "Paystack could not start checkout. Nothing was charged — try again.");
  }
  const reference = typeof data.reference === "string" ? data.reference : "";
  await store.recordPaymentEvent({
    userId: user.id, provider: "paystack",
    eventId: `checkout:${reference || `${user.id}:${now.getTime()}`}`,
    type: "checkout.initiated", payloadHash: "",
    metadata: { plan, amountKobo, reference },
    processedAt: now,
  }, now);
  return { url: data.authorization_url, provider: "paystack" as const, reference };
}

async function stripeCheckout(
  store: Store, config: ServerConfig, user: User, plan: "creator" | "pro",
  fetchFn: FetchFn, now: Date, reqOrigin?: string,
) {
  const priceId = plan === "creator"
    ? config.billing.stripe.priceCreator! : config.billing.stripe.pricePro!;
  const base = appUrl(config, reqOrigin);
  const existing = await store.getBillingCustomer(user.id, "stripe");
  const form = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    success_url: `${base}/billing?provider=stripe&checkout=success`,
    cancel_url: `${base}/billing?provider=stripe&checkout=cancelled`,
    client_reference_id: user.id,
    "metadata[user_id]": user.id,
    "metadata[plan]": plan,
    "subscription_data[metadata][user_id]": user.id,
    "subscription_data[metadata][plan]": plan,
  });
  if (existing) form.set("customer", existing.providerCustomerId);
  else form.set("customer_email", user.email);
  const { ok, body } = await providerJson(fetchFn, `${STRIPE_BASE}/v1/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.billing.stripe.secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  }).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
  if (!ok || typeof body.url !== "string") {
    return err(502, "Stripe could not start checkout. Nothing was charged — try again.");
  }
  await store.recordPaymentEvent({
    userId: user.id, provider: "stripe",
    eventId: `checkout:${typeof body.id === "string" ? body.id : `${user.id}:${now.getTime()}`}`,
    type: "checkout.initiated", payloadHash: "",
    metadata: { plan, amountCents: config.plans[plan].priceUsdCents },
    processedAt: now,
  }, now);
  return { url: body.url, provider: "stripe" as const, reference: typeof body.id === "string" ? body.id : "" };
}

/**
 * Verify a Paystack transaction after the callback redirect. Server-side
 * re-verification: status, amount, currency and metadata must all match
 * the plan price from config before anything is activated. Webhooks remain
 * the authoritative path; this makes the post-checkout UX immediate.
 */
export async function verifyPaystackTransaction(
  store: Store, config: ServerConfig, user: User, reference: unknown,
  fetchFn: FetchFn = fetch, now = new Date(),
) {
  if (!paystackConfigured(config)) return err(503, BILLING_UNCONFIGURED);
  if (typeof reference !== "string" || !reference || reference.length > 200) {
    return err(400, "Missing transaction reference.");
  }
  const { ok, body } = await providerJson(
    fetchFn,
    `${PAYSTACK_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${config.billing.paystack.secretKey}` } },
  ).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
  const data = (body.data ?? {}) as Record<string, unknown>;
  if (!ok || body.status !== true) return err(502, "Could not verify that payment with Paystack yet.");
  if (data.status !== "success") {
    return err(402, "That payment has not completed. If you were charged, wait a minute and refresh Billing.");
  }
  const metadata = (data.metadata ?? {}) as Record<string, unknown>;
  const plan = metadata.plan;
  if (!isPaidPlanId(plan) || metadata.user_id !== user.id) {
    return err(400, "That transaction does not belong to this account.");
  }
  const expectedKobo = config.plans[plan].priceNgnKobo;
  if (Number(data.amount) !== expectedKobo || data.currency !== "NGN") {
    return err(400, "Payment amount does not match the plan price, so nothing was activated. Contact support with your reference.");
  }
  const customer = (data.customer ?? {}) as Record<string, unknown>;
  const customerId = customer.id != null ? String(customer.id) : null;
  const subscription = (data.subscription ?? {}) as Record<string, unknown>;
  const subCode = typeof subscription.subscription_code === "string"
    ? subscription.subscription_code
    : typeof data.subscription_code === "string" ? data.subscription_code : null;
  if (customerId) {
    await store.upsertBillingCustomer(
      { userId: user.id, provider: "paystack", providerCustomerId: customerId, email: user.email }, now);
  }
  // Subscription code may only arrive via the subscription.create webhook;
  // until then key the row by reference so verify+webhook converge.
  const periodEnd = typeof subscription.next_payment_date === "string"
    ? new Date(subscription.next_payment_date)
    : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const saved = await store.upsertSubscription({
    userId: user.id, provider: "paystack", providerCustomerId: customerId,
    providerSubscriptionId: subCode ?? `ref:${reference}`,
    plan, status: "active", currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: false,
    metadata: { reference, verifiedVia: "callback" },
  }, now);
  await store.recordPaymentEvent({
    userId: user.id, provider: "paystack",
    eventId: `verify:${reference}`, type: "charge.verified", payloadHash: "",
    metadata: { plan, amountKobo: expectedKobo, reference }, processedAt: now,
  }, now);
  return { ok: true as const, plan, subscription: serializeSubscription(saved) };
}

/** The user's live paid subscription row (provider-managed), if any. */
export async function liveSubscription(
  store: Store, config: ServerConfig, user: User, now = new Date(),
): Promise<{ ent: Entitlement; row: SubscriptionRow | null }> {
  const ent = await entitlementFor(store, config, user, now);
  if (!hasLivePaidSubscription(ent)) return { ent, row: null };
  const rows = await store.listSubscriptions(user.id);
  const row = rows.find((r) => r.provider === ent.provider && r.plan === ent.planId
    && ["active", "trialing", "past_due", "cancelled"].includes(r.status)) ?? null;
  return { ent, row };
}

/**
 * Cancel at period end (paid time is kept). Stripe: cancel_at_period_end.
 * Paystack: subscription/disable needs the email_token from the
 * subscription.create webhook; without it we say so honestly instead of
 * pretending. Admin grants are revoked by admins, not here.
 */
export async function cancelSubscription(
  store: Store, config: ServerConfig, user: User,
  fetchFn: FetchFn = fetch, now = new Date(),
) {
  const { ent, row } = await liveSubscription(store, config, user, now);
  if (!row) return err(400, "No active paid subscription to cancel.");
  if (row.cancelAtPeriodEnd || row.status === "cancelled") {
    return { ok: true as const, alreadyCancelling: true, currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null };
  }
  if (row.provider === "stripe") {
    if (!stripeConfigured(config)) return err(503, BILLING_UNCONFIGURED);
    const form = new URLSearchParams({ cancel_at_period_end: "true" });
    const { ok } = await providerJson(
      fetchFn, `${STRIPE_BASE}/v1/subscriptions/${encodeURIComponent(row.providerSubscriptionId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.billing.stripe.secretKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      },
    ).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
    if (!ok) return err(502, "Stripe could not cancel the subscription. Nothing changed — try again or use the customer portal.");
  } else if (row.provider === "paystack") {
    if (!paystackConfigured(config)) return err(503, BILLING_UNCONFIGURED);
    const emailToken = row.metadata.emailToken;
    if (typeof emailToken !== "string" || !emailToken || row.providerSubscriptionId.startsWith("ref:")) {
      return err(409,
        "We don't have the Paystack management token for this subscription yet (it arrives by webhook). " +
        "Use the manage-subscription link in your Paystack receipt email, or contact support — your paid time is unaffected.");
    }
    const { ok, body } = await providerJson(fetchFn, `${PAYSTACK_BASE}/subscription/disable`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.billing.paystack.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code: row.providerSubscriptionId, token: emailToken }),
    }).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
    if (!ok || body.status !== true) {
      return err(502, "Paystack could not disable the subscription. Nothing changed — try again.");
    }
  } else {
    return err(400, "This plan was granted by an admin — ask an admin to change it.");
  }
  const saved = await store.upsertSubscription(
    { ...row, status: row.status === "past_due" ? "past_due" : "active", cancelAtPeriodEnd: true }, now);
  await store.recordPaymentEvent({
    userId: user.id, provider: row.provider,
    eventId: `cancel:${row.providerSubscriptionId}:${now.getTime()}`,
    type: "subscription.cancel_requested", payloadHash: "",
    metadata: { plan: ent.planId }, processedAt: now,
  }, now);
  return {
    ok: true as const, alreadyCancelling: false,
    currentPeriodEnd: saved.currentPeriodEnd?.toISOString() ?? null,
  };
}

/**
 * Change plan. Stripe: swap the subscription item price (proration handled
 * by Stripe). Paystack has no in-place plan change in this integration:
 * honest guidance to cancel and re-subscribe after the period ends, so the
 * user is never double-charged by us.
 */
export async function changePlan(
  store: Store, config: ServerConfig, user: User, planRaw: unknown,
  fetchFn: FetchFn = fetch, now = new Date(),
) {
  if (!isPaidPlanId(planRaw)) return err(400, "Choose the Creator or Pro plan.");
  const { ent, row } = await liveSubscription(store, config, user, now);
  if (!row) return err(400, "No active paid subscription — subscribe first from Pricing.");
  if (ent.planId === planRaw) return err(400, `You are already on ${config.plans[planRaw].name}.`);
  if (row.provider === "paystack") {
    return err(409,
      "Paystack plan changes aren't automatic here: cancel the current plan (paid time is kept), " +
      "then subscribe to the new plan after it ends so you are never double-charged.");
  }
  if (row.provider !== "stripe") return err(400, "This plan was granted by an admin — ask an admin to change it.");
  if (!stripeConfigured(config)) return err(503, BILLING_UNCONFIGURED);
  const itemId = row.metadata.stripeItemId;
  if (typeof itemId !== "string" || !itemId) {
    return err(409, "We don't have the Stripe subscription item yet (it arrives by webhook). Try again in a minute or use the customer portal.");
  }
  const priceId = planRaw === "creator"
    ? config.billing.stripe.priceCreator! : config.billing.stripe.pricePro!;
  const form = new URLSearchParams({
    "items[0][id]": itemId,
    "items[0][price]": priceId,
    proration_behavior: "create_prorations",
    "metadata[plan]": planRaw,
  });
  const { ok, body } = await providerJson(
    fetchFn, `${STRIPE_BASE}/v1/subscriptions/${encodeURIComponent(row.providerSubscriptionId)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.billing.stripe.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    },
  ).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
  if (!ok) return err(502, "Stripe could not change the plan. Nothing changed — try again or use the customer portal.");
  const periodEnd = typeof body.current_period_end === "number"
    ? new Date(body.current_period_end * 1000) : row.currentPeriodEnd;
  const saved = await store.upsertSubscription(
    { ...row, plan: planRaw, currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false }, now);
  return { ok: true as const, plan: planRaw, subscription: serializeSubscription(saved) };
}

/** Stripe customer portal (manage payment method / invoices / cancel). */
export async function stripePortalUrl(
  store: Store, config: ServerConfig, user: User,
  fetchFn: FetchFn = fetch, reqOrigin?: string,
) {
  if (!stripeConfigured(config)) return err(503, BILLING_UNCONFIGURED);
  const customer = await store.getBillingCustomer(user.id, "stripe");
  if (!customer) return err(400, "No Stripe customer yet — subscribe first.");
  const form = new URLSearchParams({
    customer: customer.providerCustomerId,
    return_url: `${appUrl(config, reqOrigin)}/billing`,
  });
  const { ok, body } = await providerJson(fetchFn, `${STRIPE_BASE}/v1/billing_portal/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.billing.stripe.secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  }).catch(() => ({ ok: false, status: 0, body: {} as Record<string, unknown> }));
  if (!ok || typeof body.url !== "string") {
    return err(502, "Stripe could not open the customer portal. Try again.");
  }
  return { url: body.url };
}

// ---- admin ----

export async function adminGrantPlan(
  store: Store, admin: User, targetUserId: string,
  input: { plan?: unknown; days?: unknown; reason?: unknown },
  now = new Date(),
) {
  const target = await store.getUserById(targetUserId);
  if (!target) return err(404, "User not found.");
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
  if (!reason) return err(400, "A reason is required for plan grants/revokes (audit log).");
  const providerSubscriptionId = `admin:${targetUserId}`;
  if (input.plan === null || input.plan === "free") {
    const existing = await store.getSubscriptionByProviderId("admin", providerSubscriptionId);
    if (existing) {
      await store.upsertSubscription(
        { ...existing, status: "cancelled", currentPeriodEnd: now, cancelAtPeriodEnd: false }, now);
    }
    await store.recordAdminAction({
      adminId: admin.id, action: "plan.revoke", targetUserId, reason,
      metadata: { previousPlan: existing?.plan ?? null },
    }, now);
    return { ok: true as const, plan: "free" as PlanId };
  }
  if (!isPaidPlanId(input.plan)) return err(400, "Grant the Creator or Pro plan, or revoke to Free.");
  const days = typeof input.days === "number" && input.days > 0
    ? Math.min(Math.floor(input.days), 3650) : null;
  const periodEnd = days ? new Date(now.getTime() + days * 24 * 60 * 60 * 1000) : null;
  const saved = await store.upsertSubscription({
    userId: targetUserId, provider: "admin", providerCustomerId: null,
    providerSubscriptionId, plan: input.plan, status: "active",
    currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false,
    metadata: { grantedBy: admin.email, reason },
  }, now);
  await store.recordAdminAction({
    adminId: admin.id, action: "plan.grant", targetUserId, reason,
    metadata: { plan: input.plan, days },
  }, now);
  return { ok: true as const, plan: input.plan, subscription: serializeSubscription(saved) };
}

export async function adminBillingSummary(store: Store, config: ServerConfig, now = new Date()) {
  const [subs, events, actions] = await Promise.all([
    store.listAllSubscriptions(),
    store.listRecentPaymentEvents(50),
    store.listAdminActions(50),
  ]);
  // MRR estimate from config prices (placeholder prices => placeholder MRR).
  let mrrNgnKobo = 0;
  let mrrUsdCents = 0;
  const byUser = new Map<string, typeof subs>();
  for (const s of subs) {
    const list = byUser.get(s.userId) ?? [];
    list.push(s);
    byUser.set(s.userId, list);
  }
  for (const list of byUser.values()) {
    const ent = resolveEntitlement(config.plans, list, now, config.billing.graceDays);
    if (!isPaidPlanId(ent.planId) || ent.source !== "subscription") continue;
    if (ent.provider === "paystack") mrrNgnKobo += config.plans[ent.planId].priceNgnKobo;
    if (ent.provider === "stripe") mrrUsdCents += config.plans[ent.planId].priceUsdCents;
  }
  return {
    subscribers: subs.map((s) => ({
      ...serializeSubscription(s), userId: s.userId, userEmail: s.userEmail,
    })),
    mrrEstimate: { ngnKobo: mrrNgnKobo, usdCents: mrrUsdCents, note: "Estimate from config prices (placeholders until final prices are set)." },
    recentEvents: events.map((e) => ({
      id: e.id, provider: e.provider, type: e.type, userId: e.userId,
      metadata: e.metadata, createdAt: e.createdAt.toISOString(),
    })),
    recentAdminActions: actions.map((a) => ({
      id: a.id, adminId: a.adminId, action: a.action, targetUserId: a.targetUserId,
      reason: a.reason, metadata: a.metadata, createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function billingMe(
  store: Store, config: ServerConfig, user: User, now = new Date(),
) {
  const [ent, subs, events] = await Promise.all([
    entitlementFor(store, config, user, now),
    store.listSubscriptions(user.id),
    store.listPaymentEvents(user.id, 50),
  ]);
  return {
    entitlement: serializeEntitlement(ent),
    subscriptions: subs.map(serializeSubscription),
    paymentHistory: events
      .filter((e) => !e.type.startsWith("checkout."))
      .map((e) => ({
        id: e.id, provider: e.provider, type: e.type, metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
      })),
    providers: {
      paystack: paystackConfigured(config),
      stripe: stripeConfigured(config),
    },
  };
}

export function publicPlans(config: ServerConfig) {
  const paystack = paystackConfigured(config);
  const stripe = stripeConfigured(config);
  return {
    // Prices are placeholders until the owner sets final ones AND a
    // provider is configured; UI must not present them as final before.
    pricingFinal: paystack || stripe,
    providers: { paystack, stripe },
    plans: (Object.values(config.plans)).map((p) => ({
      id: p.id, name: p.name, blurb: p.blurb,
      priceNgnKobo: p.priceNgnKobo, priceUsdCents: p.priceUsdCents,
      quotas: {
        maxProjects: p.quotas.maxProjects,
        maxExportsPerDay: p.quotas.maxExportsPerDay,
        maxStorageBytes: p.quotas.maxStorageBytes,
        maxScheduledPosts: p.quotas.maxScheduledPosts,
        bulkQueue: p.quotas.bulkQueue,
        export1080: p.quotas.export1080,
        templates: p.quotas.templates,
      },
    })),
  };
}
