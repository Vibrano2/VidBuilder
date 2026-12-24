import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getPlans, parseBillingInterval, planPriceMinor, resolveEntitlement,
} from "@/lib/billing/plans";
import { getConfig } from "./config";
import { MemoryStore } from "./memory-store";
import {
  adminBillingSummary, adminGrantPlan, billingMe, cancelSubscription,
  changePlan, entitlementFor, isError, publicPlans, resetCheckoutRateLimit,
  startCheckout, verifyPaystackTransaction, type FetchFn,
} from "./billing";
import { handlePaystackWebhook, handleStripeWebhook } from "./billing-webhooks";

const NOW = new Date("2026-12-23T12:00:00Z");
const day = 24 * 60 * 60 * 1000;
const plus = (ms: number) => new Date(NOW.getTime() + ms);

const monthlyEnv = {
  DATABASE_URL: "postgres://example",
  APP_URL: "https://vidbuilder.example",
  PAYSTACK_SECRET_KEY: "sk_test_fake_paystack",
  PAYSTACK_PLAN_CREATOR: "PLN_fake_creator",
  PAYSTACK_PLAN_PRO: "PLN_fake_pro",
  STRIPE_SECRET_KEY: "sk_test_fake_stripe",
  STRIPE_WEBHOOK_SECRET: "whsec_fake_stripe",
  STRIPE_PRICE_CREATOR: "price_fake_creator",
  STRIPE_PRICE_PRO: "price_fake_pro",
};
const annualEnv = {
  ...monthlyEnv,
  PAYSTACK_PLAN_CREATOR_ANNUAL: "PLN_fake_creator_annual",
  PAYSTACK_PLAN_PRO_ANNUAL: "PLN_fake_pro_annual",
  STRIPE_PRICE_CREATOR_ANNUAL: "price_fake_creator_annual",
  STRIPE_PRICE_PRO_ANNUAL: "price_fake_pro_annual",
};
const config = getConfig(annualEnv);
const monthlyOnly = getConfig(monthlyEnv);
const unconfigured = getConfig({ DATABASE_URL: "postgres://example" });

async function setup() {
  const store = new MemoryStore();
  const user = await store.createUser("annual@example.com", "user");
  const admin = await store.createUser("admin@example.com", "admin");
  return { store, user, admin };
}

function mockFetch(handler: (url: string, init?: RequestInit) => { status?: number; body: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const { status = 200, body } = handler(String(url), init);
    return new Response(JSON.stringify(body), { status });
  }) as FetchFn;
  return { fn, calls };
}

async function grantSub(
  store: MemoryStore, userId: string,
  over: Record<string, unknown> = {},
) {
  return store.upsertSubscription({
    userId, provider: "stripe", providerCustomerId: "cus_fake",
    providerSubscriptionId: "sub_fake_annual", plan: "creator",
    status: "active", interval: "annual",
    currentPeriodEnd: plus(365 * day), cancelAtPeriodEnd: false,
    metadata: { stripeItemId: "si_fake" }, ...over,
  } as never, NOW);
}

beforeEach(() => resetCheckoutRateLimit());

describe("annual price resolution", () => {
  it("defaults are 10x monthly: Creator ₦49,000/$70, Pro ₦129,000/$150", () => {
    const plans = getPlans({});
    expect(plans.creator.annualPriceNgnKobo).toBe(49000 * 100);
    expect(plans.creator.annualPriceUsdCents).toBe(70 * 100);
    expect(plans.pro.annualPriceNgnKobo).toBe(129000 * 100);
    expect(plans.pro.annualPriceUsdCents).toBe(150 * 100);
    expect(plans.free.annualPriceNgnKobo).toBe(0);
    expect(planPriceMinor(plans.pro, "annual", "NGN")).toBe(129000 * 100);
    expect(planPriceMinor(plans.pro, "monthly", "USD")).toBe(15 * 100);
  });

  it("monthly override scales annual 10x; explicit annual override wins; invalid falls back", () => {
    const scaled = getPlans({ BILLING_PRICE_CREATOR_NGN: "6000", BILLING_PRICE_PRO_USD: "20" });
    expect(scaled.creator.annualPriceNgnKobo).toBe(60000 * 100);
    expect(scaled.pro.annualPriceUsdCents).toBe(200 * 100);
    const explicit = getPlans({
      BILLING_PRICE_CREATOR_NGN: "6000",
      BILLING_PRICE_CREATOR_NGN_ANNUAL: "50000",
      BILLING_PRICE_CREATOR_USD_ANNUAL: "59.5",
    });
    expect(explicit.creator.annualPriceNgnKobo).toBe(50000 * 100);
    expect(explicit.creator.annualPriceUsdCents).toBe(5950);
    const invalid = getPlans({
      BILLING_PRICE_PRO_NGN_ANNUAL: "0",
      BILLING_PRICE_PRO_USD_ANNUAL: "not-a-number",
    });
    expect(invalid.pro.annualPriceNgnKobo).toBe(129000 * 100);
    expect(invalid.pro.annualPriceUsdCents).toBe(150 * 100);
  });

  it("interval parsing: omitted defaults, garbage rejected", () => {
    expect(parseBillingInterval(undefined)).toBeUndefined();
    expect(parseBillingInterval("monthly")).toBe("monthly");
    expect(parseBillingInterval("annual")).toBe("annual");
    expect(parseBillingInterval("yearly")).toBeNull();
    expect(parseBillingInterval(12)).toBeNull();
    expect(parseBillingInterval(null)).toBeNull();
  });

  it("public plans expose annual prices; payments gating unchanged", () => {
    const closed = publicPlans(unconfigured);
    expect(closed.paymentsOpen).toBe(false);
    expect(closed.providers).toEqual({
      paystack: false, stripe: false, paystackAnnual: false, stripeAnnual: false,
    });
    const creator = closed.plans.find((p) => p.id === "creator")!;
    expect(creator.annualPriceNgnKobo).toBe(49000 * 100);
    expect(creator.annualPriceUsdCents).toBe(70 * 100);

    const monthly = publicPlans(monthlyOnly);
    expect(monthly.paymentsOpen).toBe(true);
    expect(monthly.providers.paystackAnnual).toBe(false);
    expect(monthly.providers.stripeAnnual).toBe(false);

    const full = publicPlans(config);
    expect(full.providers.paystackAnnual).toBe(true);
    expect(full.providers.stripeAnnual).toBe(true);
  });
});

describe("annual checkout", () => {
  it("invalid interval is 400 and never calls the provider", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({ body: {} }));
    const res = await startCheckout(store, config, user,
      { provider: "stripe", plan: "creator", interval: "yearly" }, fn, NOW);
    expect(isError(res) && res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("annual unconfigured fails closed 503 while monthly still works", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({
      body: { status: true, data: { authorization_url: "https://checkout.example/x", reference: "r1" } },
    }));
    for (const provider of ["paystack", "stripe"] as const) {
      const res = await startCheckout(store, monthlyOnly, user,
        { provider, plan: "creator", interval: "annual" }, fn, NOW);
      expect(isError(res) && res.status).toBe(503);
      expect(isError(res) && res.error).toContain("Annual billing is not configured");
    }
    expect(calls).toHaveLength(0);
    const monthly = await startCheckout(store, monthlyOnly, user,
      { provider: "paystack", plan: "creator" }, fn, NOW);
    expect(isError(monthly)).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("Paystack annual checkout sets annual plan code + amount server-side", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({
      body: { status: true, data: { authorization_url: "https://checkout.example/x", reference: "ref_a1" } },
    }));
    const res = await startCheckout(store, config, user,
      { provider: "paystack", plan: "pro", interval: "annual", amount: 1 } as never, fn, NOW);
    expect(isError(res)).toBe(false);
    expect(!isError(res) && res.interval).toBe("annual");
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent.plan).toBe("PLN_fake_pro_annual");
    expect(sent.amount).toBe(129000 * 100); // not the client amount
    expect(sent.metadata).toEqual({ user_id: user.id, plan: "pro", interval: "annual" });
    const event = store.paymentEvents[0];
    expect(event.metadata).toMatchObject({ plan: "pro", interval: "annual", amountKobo: 129000 * 100 });
  });

  it("Stripe annual checkout sets annual price + metadata server-side", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({ body: { id: "cs_a1", url: "https://checkout.example/y" } }));
    const res = await startCheckout(store, config, user,
      { provider: "stripe", plan: "creator", interval: "annual" }, fn, NOW);
    expect(isError(res)).toBe(false);
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("line_items[0][price]")).toBe("price_fake_creator_annual");
    expect(form.get("metadata[interval]")).toBe("annual");
    expect(form.get("subscription_data[metadata][interval]")).toBe("annual");
    expect(store.paymentEvents[0].metadata)
      .toMatchObject({ plan: "creator", interval: "annual", amountCents: 70 * 100 });
  });

  it("omitted interval defaults to monthly plan code/price", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({ body: { id: "cs_m1", url: "https://checkout.example/z" } }));
    const res = await startCheckout(store, config, user,
      { provider: "stripe", plan: "creator" }, fn, NOW);
    expect(!isError(res) && res.interval).toBe("monthly");
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("line_items[0][price]")).toBe("price_fake_creator");
  });
});

describe("double-subscribe prevention across intervals/providers", () => {
  it("live annual blocks monthly checkout on the other provider, and vice versa", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id); // stripe creator annual
    const { fn, calls } = mockFetch(() => ({ body: {} }));
    const res = await startCheckout(store, config, user,
      { provider: "paystack", plan: "pro", interval: "monthly" }, fn, NOW);
    expect(isError(res) && res.status).toBe(409);
    expect(isError(res) && res.error).toContain("annual");
    expect(calls).toHaveLength(0);

    const { store: store2, user: user2 } = await setup();
    await grantSub(store2, user2.id, {
      provider: "paystack", providerSubscriptionId: "SUB_m1",
      interval: "monthly", currentPeriodEnd: plus(30 * day),
    });
    const res2 = await startCheckout(store2, config, user2,
      { provider: "stripe", plan: "creator", interval: "annual" }, fn, NOW);
    expect(isError(res2) && res2.status).toBe(409);
    expect(calls).toHaveLength(0);
  });

  it("admin grant on top does not hide a live annual subscription", async () => {
    const { store, user, admin } = await setup();
    await grantSub(store, user.id);
    await adminGrantPlan(store, admin, user.id, { plan: "pro", days: 30, reason: "beta" }, NOW);
    expect((await entitlementFor(store, config, user, NOW)).source).toBe("admin");
    const { fn, calls } = mockFetch(() => ({ body: {} }));
    const res = await startCheckout(store, config, user,
      { provider: "paystack", plan: "creator", interval: "annual" }, fn, NOW);
    expect(isError(res) && res.status).toBe(409);
    expect(calls).toHaveLength(0);
    const me = await billingMe(store, config, user, NOW);
    expect(me.paidSubscription?.interval).toBe("annual");
    expect(me.providers.paystackAnnual).toBe(true);
  });

  it("expired annual subscription no longer blocks checkout", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, {
      status: "cancelled", currentPeriodEnd: plus(-day), cancelAtPeriodEnd: true,
    });
    const { fn } = mockFetch(() => ({ body: { id: "cs_new", url: "https://checkout.example/n" } }));
    const res = await startCheckout(store, config, user,
      { provider: "stripe", plan: "pro", interval: "annual" }, fn, NOW);
    expect(isError(res)).toBe(false);
  });
});

describe("annual entitlement periods", () => {
  const plans = getPlans({});
  const annual = (over: Record<string, unknown> = {}) => ({
    plan: "creator" as const, status: "active" as const, provider: "stripe",
    interval: "annual" as const, currentPeriodEnd: plus(365 * day),
    cancelAtPeriodEnd: false, ...over,
  });

  it("annual stays paid for the full year, interval exposed", () => {
    const ent = resolveEntitlement(plans, [annual()], plus(300 * day));
    expect(ent.planId).toBe("creator");
    expect(ent.interval).toBe("annual");
    expect(resolveEntitlement(plans, [annual()], plus(366 * day)).planId).toBe("free");
  });

  it("annual cancel-at-period-end keeps the paid year, then Free", () => {
    const s = annual({ cancelAtPeriodEnd: true });
    expect(resolveEntitlement(plans, [s], plus(364 * day)).state).toBe("cancel-pending");
    expect(resolveEntitlement(plans, [s], plus(366 * day)).planId).toBe("free");
    const disabled = annual({ status: "cancelled" as const });
    expect(resolveEntitlement(plans, [disabled], plus(200 * day)).planId).toBe("creator");
    expect(resolveEntitlement(plans, [disabled], plus(366 * day)).planId).toBe("free");
  });

  it("failed annual renewal gets the same 7-day grace, then Free", () => {
    const s = annual({ status: "past_due" as const });
    const inGrace = resolveEntitlement(plans, [s], plus(370 * day), 7);
    expect(inGrace.planId).toBe("creator");
    expect(inGrace.state).toBe("grace");
    expect(inGrace.interval).toBe("annual");
    expect(resolveEntitlement(plans, [s], plus(373 * day), 7).planId).toBe("free");
  });
});

describe("Paystack annual verify + webhooks", () => {
  const sign = (raw: string) =>
    createHmac("sha512", "sk_test_fake_paystack").update(raw).digest("hex");

  it("verify activates annual only on the annual amount, ~1 year period", async () => {
    const { store, user } = await setup();
    const good = mockFetch(() => ({
      body: {
        status: true,
        data: {
          status: "success", amount: 49000 * 100, currency: "NGN",
          metadata: { user_id: user.id, plan: "creator", interval: "annual" },
          customer: { id: 42 }, subscription: { subscription_code: "SUB_a1" },
        },
      },
    }));
    const res = await verifyPaystackTransaction(store, config, user, "ref_a1", good.fn, NOW);
    expect(isError(res)).toBe(false);
    expect(!isError(res) && res.interval).toBe("annual");
    const ent = await entitlementFor(store, config, user, plus(300 * day));
    expect(ent.planId).toBe("creator");
    expect(ent.interval).toBe("annual");
    const row = await store.getSubscriptionByProviderId("paystack", "SUB_a1");
    expect(row?.interval).toBe("annual");
    expect(row?.currentPeriodEnd?.getTime()).toBe(plus(365 * day).getTime());
  });

  it("verify rejects monthly amount for annual metadata and vice versa", async () => {
    for (const [amount, interval] of [[4900 * 100, "annual"], [49000 * 100, "monthly"]] as const) {
      const { store, user } = await setup();
      const bad = mockFetch(() => ({
        body: {
          status: true,
          data: {
            status: "success", amount, currency: "NGN",
            metadata: { user_id: user.id, plan: "creator", interval },
            customer: { id: 42 },
          },
        },
      }));
      const res = await verifyPaystackTransaction(store, config, user, "ref_bad", bad.fn, NOW);
      expect(isError(res) && res.status).toBe(400);
      expect((await entitlementFor(store, config, user, NOW)).planId).toBe("free");
    }
  });

  it("charge.success annual activates for a year; monthly amount for annual plan is ignored", async () => {
    const { store, user } = await setup();
    const raw = JSON.stringify({
      event: "charge.success",
      data: {
        id: 3001, reference: "ref_wa1", amount: 129000 * 100, currency: "NGN",
        metadata: { user_id: user.id, plan: "pro", interval: "annual" },
        customer: { id: 42, email: user.email },
        subscription: { subscription_code: "SUB_wa1" },
        next_payment_date: plus(365 * day).toISOString(),
      },
    });
    await handlePaystackWebhook(store, config, raw, sign(raw), NOW);
    const ent = await entitlementFor(store, config, user, plus(300 * day));
    expect(ent.planId).toBe("pro");
    expect(ent.interval).toBe("annual");
    expect(ent.currentPeriodEnd?.getTime()).toBe(plus(365 * day).getTime());

    const { store: store2, user: user2 } = await setup();
    const mismatch = JSON.stringify({
      event: "charge.success",
      data: {
        id: 3002, reference: "ref_wa2", amount: 12900 * 100, currency: "NGN",
        metadata: { user_id: user2.id, plan: "pro", interval: "annual" },
        customer: { id: 42, email: user2.email },
      },
    });
    const res = await handlePaystackWebhook(store2, config, mismatch, sign(mismatch), NOW);
    expect(!isError(res) && res.ignored).toContain("amount mismatch");
    expect((await entitlementFor(store2, config, user2, NOW)).planId).toBe("free");
  });

  it("subscription.create resolves plan+interval from the annual plan code alone", async () => {
    const { store, user } = await setup();
    const raw = JSON.stringify({
      event: "subscription.create",
      data: {
        subscription_code: "SUB_wa3", email_token: "tok_fake",
        next_payment_date: plus(365 * day).toISOString(),
        plan: { plan_code: "PLN_fake_creator_annual" },
        customer: { id: 42, email: user.email },
      },
    });
    await handlePaystackWebhook(store, config, raw, sign(raw), NOW);
    const row = await store.getSubscriptionByProviderId("paystack", "SUB_wa3");
    expect(row?.plan).toBe("creator");
    expect(row?.interval).toBe("annual");
    expect(row?.metadata.emailToken).toBe("tok_fake");
  });

  it("annual disable keeps paid year; failed renewal invoice = grace after year end", async () => {
    const { store, user } = await setup();
    const create = JSON.stringify({
      event: "subscription.create",
      data: {
        subscription_code: "SUB_wa4", email_token: "tok_fake",
        next_payment_date: plus(365 * day).toISOString(),
        plan: { plan_code: "PLN_fake_creator_annual" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator", interval: "annual" },
      },
    });
    await handlePaystackWebhook(store, config, create, sign(create), NOW);

    const failed = JSON.stringify({
      event: "invoice.update",
      data: {
        id: 3004, status: "failed", subscription_code: "SUB_wa4",
        plan: { plan_code: "PLN_fake_creator_annual" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator", interval: "annual" },
      },
    });
    await handlePaystackWebhook(store, config, failed, sign(failed), plus(366 * day));
    const grace = await entitlementFor(store, config, user, plus(370 * day));
    expect(grace.state).toBe("grace");
    expect(grace.interval).toBe("annual");
    expect((await entitlementFor(store, config, user, plus(373 * day))).planId).toBe("free");

    const disable = JSON.stringify({
      event: "subscription.disable",
      data: {
        subscription_code: "SUB_wa4",
        next_payment_date: plus(365 * day).toISOString(),
        plan: { plan_code: "PLN_fake_creator_annual" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator", interval: "annual" },
      },
    });
    await handlePaystackWebhook(store, config, disable, sign(disable), plus(100 * day));
    const after = await entitlementFor(store, config, user, plus(364 * day));
    expect(after.state).toBe("cancel-pending");
    expect(after.planId).toBe("creator");
    expect((await entitlementFor(store, config, user, plus(366 * day))).planId).toBe("free");
  });

  it("annual invoice success renews a full year when no next-payment date is given", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, {
      provider: "paystack", providerSubscriptionId: "SUB_wa5",
      currentPeriodEnd: plus(day),
    });
    const raw = JSON.stringify({
      event: "invoice.update",
      data: {
        id: 3005, status: "success", subscription_code: "SUB_wa5",
        plan: { plan_code: "PLN_fake_creator_annual" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator", interval: "annual" },
      },
    });
    await handlePaystackWebhook(store, config, raw, sign(raw), plus(day));
    const row = await store.getSubscriptionByProviderId("paystack", "SUB_wa5");
    expect(row?.status).toBe("active");
    expect(row?.interval).toBe("annual");
    expect(row?.currentPeriodEnd?.getTime()).toBe(plus(366 * day).getTime());
  });
});

describe("Stripe annual webhooks", () => {
  const sign = (raw: string, at = NOW) => {
    const ts = Math.floor(at.getTime() / 1000);
    const sig = createHmac("sha256", "whsec_fake_stripe").update(`${ts}.${raw}`).digest("hex");
    return `t=${ts},v1=${sig}`;
  };

  it("checkout.session.completed annual falls back to a year, subscription.updated sets real period", async () => {
    const { store, user } = await setup();
    const checkout = JSON.stringify({
      id: "evt_a_checkout", type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_a1", customer: "cus_fake", subscription: "sub_a1",
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: "pro", interval: "annual" },
        },
      },
    });
    await handleStripeWebhook(store, config, checkout, sign(checkout), NOW);
    let row = await store.getSubscriptionByProviderId("stripe", "sub_a1");
    expect(row?.interval).toBe("annual");
    expect(row?.currentPeriodEnd?.getTime()).toBe(plus(365 * day).getTime());
    expect((await entitlementFor(store, config, user, plus(300 * day))).planId).toBe("pro");

    const updated = JSON.stringify({
      id: "evt_a_sub", type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_a1", customer: "cus_fake", status: "active",
          cancel_at_period_end: true,
          current_period_end: Math.floor(plus(365 * day).getTime() / 1000),
          metadata: { user_id: user.id, plan: "pro", interval: "annual" },
          items: { data: [{ id: "si_a1", price: { id: "price_fake_pro_annual" } }] },
        },
      },
    });
    await handleStripeWebhook(store, config, updated, sign(updated), NOW);
    row = await store.getSubscriptionByProviderId("stripe", "sub_a1");
    expect(row?.interval).toBe("annual");
    const ent = await entitlementFor(store, config, user, plus(364 * day));
    expect(ent.state).toBe("cancel-pending");
    expect((await entitlementFor(store, config, user, plus(366 * day))).planId).toBe("free");
  });

  it("annual price ID alone resolves plan+interval on subscription events", async () => {
    const { store, user } = await setup();
    const raw = JSON.stringify({
      id: "evt_a_price_only", type: "customer.subscription.created",
      data: {
        object: {
          id: "sub_a2", customer: "cus_fake", status: "active",
          cancel_at_period_end: false,
          current_period_end: Math.floor(plus(365 * day).getTime() / 1000),
          metadata: { user_id: user.id },
          items: { data: [{ id: "si_a2", price: { id: "price_fake_creator_annual" } }] },
        },
      },
    });
    await handleStripeWebhook(store, config, raw, sign(raw), NOW);
    const row = await store.getSubscriptionByProviderId("stripe", "sub_a2");
    expect(row?.plan).toBe("creator");
    expect(row?.interval).toBe("annual");
  });

  it("invoice.paid annual extends to the line period end (full year)", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, { currentPeriodEnd: plus(day) });
    const raw = JSON.stringify({
      id: "evt_a_paid", type: "invoice.paid",
      data: {
        object: {
          id: "in_a1", customer: "cus_fake", subscription: "sub_fake_annual",
          amount_paid: 70 * 100, currency: "usd",
          lines: {
            data: [{
              price: { id: "price_fake_creator_annual" },
              period: {
                start: Math.floor(plus(day).getTime() / 1000),
                end: Math.floor(plus(366 * day).getTime() / 1000),
              },
            }],
          },
        },
      },
    });
    await handleStripeWebhook(store, config, raw, sign(raw, plus(day)), plus(day));
    const row = await store.getSubscriptionByProviderId("stripe", "sub_fake_annual");
    expect(row?.status).toBe("active");
    expect(row?.interval).toBe("annual");
    expect(row?.currentPeriodEnd?.getTime()).toBe(plus(366 * day).getTime());
  });

  it("invoice.payment_failed annual does NOT grant the unpaid year: grace from paid period end", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, { currentPeriodEnd: plus(365 * day) });
    const raw = JSON.stringify({
      id: "evt_a_failed", type: "invoice.payment_failed",
      data: {
        object: {
          id: "in_a2", customer: "cus_fake", subscription: "sub_fake_annual",
          lines: {
            data: [{
              price: { id: "price_fake_creator_annual" },
              period: {
                start: Math.floor(plus(365 * day).getTime() / 1000),
                end: Math.floor(plus(730 * day).getTime() / 1000),
              },
            }],
          },
        },
      },
    });
    await handleStripeWebhook(store, config, raw, sign(raw, plus(366 * day)), plus(366 * day));
    const row = await store.getSubscriptionByProviderId("stripe", "sub_fake_annual");
    expect(row?.status).toBe("past_due");
    expect(row?.currentPeriodEnd?.getTime()).toBe(plus(365 * day).getTime());
    expect((await entitlementFor(store, config, user, plus(370 * day))).state).toBe("grace");
    expect((await entitlementFor(store, config, user, plus(400 * day))).planId).toBe("free");
  });

  it("subscription.deleted annual keeps paid time until period end", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id);
    const raw = JSON.stringify({
      id: "evt_a_deleted", type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_fake_annual", customer: "cus_fake", status: "canceled",
          cancel_at_period_end: false,
          current_period_end: Math.floor(plus(365 * day).getTime() / 1000),
          metadata: { user_id: user.id, plan: "creator", interval: "annual" },
          items: { data: [{ id: "si_fake", price: { id: "price_fake_creator_annual" } }] },
        },
      },
    });
    await handleStripeWebhook(store, config, raw, sign(raw, plus(10 * day)), plus(10 * day));
    const ent = await entitlementFor(store, config, user, plus(364 * day));
    expect(ent.state).toBe("cancel-pending");
    expect(ent.interval).toBe("annual");
    expect((await entitlementFor(store, config, user, plus(366 * day))).planId).toBe("free");
  });
});

describe("annual change-plan / cancel / MRR", () => {
  it("Stripe monthly→annual same plan swaps to the annual price", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, {
      interval: "monthly", currentPeriodEnd: plus(15 * day),
    });
    const { fn, calls } = mockFetch(() => ({
      body: {
        id: "sub_fake_annual",
        current_period_end: Math.floor(plus(365 * day).getTime() / 1000),
      },
    }));
    const res = await changePlan(store, config, user,
      { plan: "creator", interval: "annual" }, fn, NOW);
    expect(isError(res)).toBe(false);
    expect(!isError(res) && res.interval).toBe("annual");
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("items[0][price]")).toBe("price_fake_creator_annual");
    expect(form.get("metadata[interval]")).toBe("annual");
    const ent = await entitlementFor(store, config, user, plus(300 * day));
    expect(ent.planId).toBe("creator");
    expect(ent.interval).toBe("annual");
  });

  it("Stripe plan change with omitted interval keeps annual", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id);
    const { fn, calls } = mockFetch(() => ({
      body: {
        id: "sub_fake_annual",
        current_period_end: Math.floor(plus(365 * day).getTime() / 1000),
      },
    }));
    const res = await changePlan(store, config, user, { plan: "pro" }, fn, NOW);
    expect(isError(res)).toBe(false);
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("items[0][price]")).toBe("price_fake_pro_annual");
    expect((await entitlementFor(store, config, user, NOW)).interval).toBe("annual");
  });

  it("same plan+interval is 400; annual target unconfigured is 503; invalid interval 400", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, { interval: "monthly", currentPeriodEnd: plus(15 * day) });
    const { fn, calls } = mockFetch(() => ({ body: {} }));
    const same = await changePlan(store, config, user,
      { plan: "creator", interval: "monthly" }, fn, NOW);
    expect(isError(same) && same.status).toBe(400);
    const unconf = await changePlan(store, monthlyOnly, user,
      { plan: "creator", interval: "annual" }, fn, NOW);
    expect(isError(unconf) && unconf.status).toBe(503);
    expect(isError(unconf) && unconf.error).toContain("Annual billing is not configured");
    const invalid = await changePlan(store, config, user,
      { plan: "pro", interval: "weekly" }, fn, NOW);
    expect(isError(invalid) && invalid.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("Paystack annual change is honest 409 guidance, provider never called", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, {
      provider: "paystack", providerSubscriptionId: "SUB_a9",
      metadata: { emailToken: "tok_fake" },
    });
    const { fn, calls } = mockFetch(() => ({ body: {} }));
    const res = await changePlan(store, config, user,
      { plan: "pro", interval: "annual" }, fn, NOW);
    expect(isError(res) && res.status).toBe(409);
    expect(isError(res) && res.error).toContain("never double-charged");
    expect(calls).toHaveLength(0);
    const intervalOnly = await changePlan(store, config, user,
      { plan: "creator", interval: "monthly" }, fn, NOW);
    expect(isError(intervalOnly) && intervalOnly.status).toBe(409);
  });

  it("Stripe annual cancel keeps the paid year", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id);
    const { fn, calls } = mockFetch(() => ({ body: { id: "sub_fake_annual", cancel_at_period_end: true } }));
    const res = await cancelSubscription(store, config, user, fn, NOW);
    expect(isError(res)).toBe(false);
    expect(new URLSearchParams(String(calls[0].init?.body)).get("cancel_at_period_end")).toBe("true");
    const ent = await entitlementFor(store, config, user, plus(364 * day));
    expect(ent.state).toBe("cancel-pending");
    expect(ent.interval).toBe("annual");
    expect((await entitlementFor(store, config, user, plus(366 * day))).planId).toBe("free");
  });

  it("admin MRR counts annual as annual/12", async () => {
    const { store, user } = await setup();
    await grantSub(store, user.id, {
      provider: "paystack", providerSubscriptionId: "SUB_mrr",
    }); // creator annual ₦49,000
    const summary = await adminBillingSummary(store, config, NOW);
    expect(summary.mrrEstimate.ngnKobo).toBe(Math.round(49000 * 100 / 12));
    expect(summary.subscribers[0].interval).toBe("annual");
    expect(summary.mrrEstimate.note).toContain("annual ÷ 12");
  });
});
