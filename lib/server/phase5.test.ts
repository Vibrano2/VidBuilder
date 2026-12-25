import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { formatNgn, formatStorage, formatUsd, getPlans, monthlyEquivalentMinor, planFeatureLines, resolveEntitlement } from "@/lib/billing/plans";
import { getConfig } from "./config";
import { MemoryStore } from "./memory-store";
import {
  adminBillingSummary, adminGrantPlan, cancelSubscription, changePlan,
  entitlementFor, isError, publicPlans, resetCheckoutRateLimit, startCheckout,
  verifyPaystackTransaction, type FetchFn,
} from "./billing";
import {
  handlePaystackWebhook, handleStripeWebhook,
  verifyPaystackSignature, verifyStripeSignature,
} from "./billing-webhooks";
import {
  checkExportQuota, createCloudProject, presignUpload, recordExport, usageSummary,
} from "./services";
import { bulkCreateScheduledPosts, createScheduledPost } from "./schedule-services";
import { TEMPLATE_IDS, emptyProject } from "@/lib/editor/types";

const NOW = new Date("2026-12-23T12:00:00Z");
const day = 24 * 60 * 60 * 1000;
const plus = (ms: number) => new Date(NOW.getTime() + ms);

const baseEnv = { DATABASE_URL: "postgres://example" };
// Billing fully configured with obviously fake keys.
const billingEnv = {
  ...baseEnv,
  APP_URL: "https://vidbuilder.example",
  PAYSTACK_SECRET_KEY: "sk_test_fake_paystack",
  PAYSTACK_PLAN_CREATOR: "PLN_fake_creator",
  PAYSTACK_PLAN_PRO: "PLN_fake_pro",
  STRIPE_SECRET_KEY: "sk_test_fake_stripe",
  STRIPE_WEBHOOK_SECRET: "whsec_fake_stripe",
  STRIPE_PRICE_CREATOR: "price_fake_creator",
  STRIPE_PRICE_PRO: "price_fake_pro",
};
const config = getConfig(billingEnv);
const unconfigured = getConfig(baseEnv);

async function setup() {
  const store = new MemoryStore();
  const user = await store.createUser("creator@example.com", "user");
  const admin = await store.createUser("admin@example.com", "admin");
  return { store, user, admin };
}

async function grantCreator(store: MemoryStore, userId: string, periodEnd = plus(30 * day)) {
  return store.upsertSubscription({
    userId, provider: "paystack", providerCustomerId: "123",
    providerSubscriptionId: "SUB_fake_1", plan: "creator", status: "active", interval: "monthly",
    currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false, metadata: {},
  }, NOW);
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

beforeEach(() => resetCheckoutRateLimit());

describe("plans config parsing", () => {
  it("free tier inherits Phase 2 quota env; final prices are env-overridable", () => {
    const plans = getPlans(
      { BILLING_PRICE_CREATOR_NGN: "9000", BILLING_PRICE_PRO_USD: "29.5", PLAN_PRO_MAX_PROJECTS: "999" },
      { maxProjects: 7, maxExportsPerDay: 3, maxStorageBytes: 123 },
    );
    expect(plans.free.quotas.maxProjects).toBe(7);
    expect(plans.free.quotas.maxExportsPerDay).toBe(3);
    expect(plans.creator.priceNgnKobo).toBe(9000 * 100);
    expect(plans.pro.priceUsdCents).toBe(2950);
    expect(plans.pro.quotas.maxProjects).toBe(999);
    // Defaults are the owner-decided final prices (2026-12-23).
    expect(getPlans({}).creator.priceNgnKobo).toBe(4900 * 100);
    expect(getPlans({}).creator.priceUsdCents).toBe(7 * 100);
    expect(getPlans({}).pro.priceNgnKobo).toBe(12900 * 100);
    expect(getPlans({}).pro.priceUsdCents).toBe(15 * 100);
  });

  it("config wires plans + billing flags, fail-closed without keys", () => {
    expect(config.plans.creator.quotas.bulkQueue).toBe(true);
    expect(config.plans.free.quotas.maxProjects).toBe(20); // Phase 2 default
    expect(unconfigured.billing.paystack.secretKey).toBeUndefined();
    // Final prices may display unconfigured, but payments stay closed.
    const pub = publicPlans(unconfigured);
    expect(pub.pricingFinal).toBe(true);
    expect(pub.paymentsOpen).toBe(false);
    expect(publicPlans(config).paymentsOpen).toBe(true);
  });
});

describe("entitlement resolution", () => {
  const plans = getPlans({});
  const sub = (over: Record<string, unknown> = {}) => ({
    plan: "creator" as const, status: "active" as const, provider: "stripe",
    currentPeriodEnd: plus(10 * day), cancelAtPeriodEnd: false, ...over,
  });

  it("no subscription = Free; active paid = plan quotas", () => {
    expect(resolveEntitlement(plans, [], NOW).planId).toBe("free");
    const ent = resolveEntitlement(plans, [sub()], NOW);
    expect(ent.planId).toBe("creator");
    expect(ent.state).toBe("active");
    expect(ent.quotas.maxProjects).toBe(plans.creator.quotas.maxProjects);
  });

  it("cancel-at-period-end keeps paid until period end, then Free", () => {
    const s = sub({ cancelAtPeriodEnd: true });
    expect(resolveEntitlement(plans, [s], NOW).state).toBe("cancel-pending");
    expect(resolveEntitlement(plans, [s], plus(11 * day)).planId).toBe("free");
    const disabled = sub({ status: "cancelled" as const });
    expect(resolveEntitlement(plans, [disabled], NOW).planId).toBe("creator");
    expect(resolveEntitlement(plans, [disabled], plus(11 * day)).planId).toBe("free");
  });

  it("past_due gets a grace window, then downgrades", () => {
    const s = sub({ status: "past_due" as const, currentPeriodEnd: plus(-1 * day) });
    const inGrace = resolveEntitlement(plans, [s], NOW, 7);
    expect(inGrace.planId).toBe("creator");
    expect(inGrace.state).toBe("grace");
    expect(resolveEntitlement(plans, [s], plus(8 * day), 7).planId).toBe("free");
  });

  it("admin grant overrides subscription; expired grant falls back", () => {
    const grant = sub({ provider: "admin", plan: "pro" as const });
    const ent = resolveEntitlement(plans, [sub(), grant], NOW);
    expect(ent.planId).toBe("pro");
    expect(ent.source).toBe("admin");
    const expiredGrant = sub({ provider: "admin", plan: "pro" as const, currentPeriodEnd: plus(-day) });
    expect(resolveEntitlement(plans, [sub(), expiredGrant], NOW).planId).toBe("creator");
  });

  it("beta policy: feature gates open while billing unconfigured, numeric quotas still apply", async () => {
    const { store, user } = await setup();
    const beta = await entitlementFor(store, unconfigured, user, NOW);
    expect(beta.planId).toBe("free");
    expect(beta.quotas.bulkQueue).toBe(true);
    expect(beta.quotas.export1080).toBe(true);
    expect(beta.quotas.maxProjects).toBe(20);
    // All templates (incl. the Slice 2 additions) are beta-open…
    expect(beta.quotas.templates).toEqual([...TEMPLATE_IDS]);
    const live = await entitlementFor(store, config, user, NOW);
    expect(live.quotas.bulkQueue).toBe(false);
    expect(live.quotas.export1080).toBe(false);
    // …but paid once payments open: Free keeps Faceless Story signed in.
    expect(live.quotas.templates).toEqual(["faceless-story"]);
  });
});

describe("quota enforcement per tier", () => {
  it("free project quota blocks creation but never deletes; creator raises it", async () => {
    const { store, user } = await setup();
    const small = getConfig({ ...billingEnv, QUOTA_MAX_PROJECTS: "1" });
    const data = { ...emptyProject(), title: "One" };
    expect(isError(await createCloudProject(store, small, user, data, NOW))).toBe(false);
    const blocked = await createCloudProject(store, small, user, { ...emptyProject(), title: "Two" }, NOW);
    expect(isError(blocked) && blocked.status).toBe(403);
    expect(isError(blocked) && blocked.error).toContain("/pricing");
    expect(await store.countProjects(user.id)).toBe(1); // nothing deleted
    await grantCreator(store, user.id);
    expect(isError(await createCloudProject(store, small, user, { ...emptyProject(), title: "Two" }, NOW))).toBe(false);
  });

  it("export quota + 1080 gate follow the plan", async () => {
    const { store, user } = await setup();
    const freeCheck = await checkExportQuota(store, config, user, NOW, "1080x1920");
    expect(freeCheck.allowed).toBe(false);
    expect(freeCheck.reason).toBe("1080-requires-paid-plan");
    const blocked = await recordExport(store, config, user, null, "1080x1920", NOW);
    expect(isError(blocked) && blocked.status).toBe(403);
    expect(isError(await recordExport(store, config, user, null, "720x1280", NOW))).toBe(false);
    // 1080 tier is gated at every aspect ratio; the 720 tier is not,
    // including landscape 1280x720 whose long side exceeds 1080.
    for (const res of ["1080x1080", "1920x1080"]) {
      const check = await checkExportQuota(store, config, user, NOW, res);
      expect(check.allowed).toBe(false);
      expect(check.reason).toBe("1080-requires-paid-plan");
    }
    for (const res of ["720x720", "1280x720"]) {
      expect((await checkExportQuota(store, config, user, NOW, res)).allowed).toBe(true);
    }
    await grantCreator(store, user.id);
    expect((await checkExportQuota(store, config, user, NOW, "1920x1080")).allowed).toBe(true);
    expect((await checkExportQuota(store, config, user, NOW, "1080x1920")).allowed).toBe(true);
  });

  it("storage quota follows the plan", async () => {
    const { store, user } = await setup();
    const storageConfig = getConfig({
      ...billingEnv,
      STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
      STORAGE_BUCKET: "vidbuilder",
      STORAGE_ACCESS_KEY_ID: "AKIDEXAMPLE",
      STORAGE_SECRET_ACCESS_KEY: "secret-example",
      QUOTA_MAX_STORAGE_MB: "1",
    });
    const big = { mime: "video/mp4", sizeBytes: 2 * 1024 * 1024 };
    const blocked = await presignUpload(store, storageConfig, user, big, NOW);
    expect(isError(blocked) && blocked.status).toBe(403);
    await grantCreator(store, user.id);
    expect(isError(await presignUpload(store, storageConfig, user, big, NOW))).toBe(false);
  });

  it("scheduled-post quota + bulk gate follow the plan; downgrade keeps entries", async () => {
    const { store, user } = await setup();
    const entry = (i: number) => ({
      projectId: null, localProjectId: `local-${i}`, projectTitle: `Short ${i}`,
      platform: "tiktok", scheduledAt: new Date(NOW.getTime() + (i + 1) * day).toISOString(),
      timezone: "Europe/Berlin", status: "scheduled", title: "t", caption: "c",
      hashtags: "", notes: "", postedUrl: null,
    });
    const bulkBlocked = await bulkCreateScheduledPosts(store, config, user, [entry(0)], "skip", NOW);
    expect(isError(bulkBlocked) && bulkBlocked.status).toBe(403);
    const small = getConfig({ ...billingEnv, QUOTA_MAX_SCHEDULED_POSTS: "1" });
    expect(isError(await createScheduledPost(store, small, user, entry(0), false, NOW))).toBe(false);
    const over = await createScheduledPost(store, small, user, entry(1), false, NOW);
    expect(isError(over) && over.status).toBe(403);
    await grantCreator(store, user.id);
    const bulk = await bulkCreateScheduledPosts(store, small, user, [entry(1), entry(2)], "skip", NOW);
    expect(isError(bulk)).toBe(false);
    // Downgrade: entries remain, new creation blocked again.
    await store.upsertSubscription({
      userId: user.id, provider: "paystack", providerCustomerId: "123",
      providerSubscriptionId: "SUB_fake_1", plan: "creator", status: "cancelled", interval: "monthly",
      currentPeriodEnd: plus(-day), cancelAtPeriodEnd: true, metadata: {},
    }, NOW);
    expect((await store.listScheduledPosts(user.id)).length).toBe(3);
    const after = await createScheduledPost(store, small, user, entry(3), false, NOW);
    expect(isError(after) && after.status).toBe(403);
  });

  it("usage summary reports plan + scheduled counts", async () => {
    const { store, user } = await setup();
    await grantCreator(store, user.id);
    const usage = await usageSummary(store, config, user, NOW);
    expect(usage.planName).toBe("Creator");
    expect(usage.maxProjects).toBe(config.plans.creator.quotas.maxProjects);
    expect(usage.bulkQueue).toBe(true);
  });
});

describe("checkout", () => {
  it("unconfigured providers fail closed 503", async () => {
    const { store, user } = await setup();
    const res = await startCheckout(store, unconfigured, user,
      { provider: "paystack", plan: "creator" }, fetch, NOW);
    expect(isError(res) && res.status).toBe(503);
    const res2 = await startCheckout(store, unconfigured, user,
      { provider: "stripe", plan: "pro" }, fetch, NOW);
    expect(isError(res2) && res2.status).toBe(503);
  });

  it("Paystack initialize sets plan code + amount server-side", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({
      body: { status: true, data: { authorization_url: "https://checkout.paystack.example/x", reference: "ref_1" } },
    }));
    const res = await startCheckout(store, config, user,
      { provider: "paystack", plan: "creator", amount: 1 } as never, fn, NOW);
    expect(isError(res)).toBe(false);
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent.plan).toBe("PLN_fake_creator");
    expect(sent.amount).toBe(config.plans.creator.priceNgnKobo); // not client amount
    expect(sent.metadata).toEqual({ user_id: user.id, plan: "creator", interval: "monthly" });
    expect(calls[0].init?.headers).toMatchObject({ Authorization: "Bearer sk_test_fake_paystack" });
  });

  it("Stripe checkout session sets price server-side", async () => {
    const { store, user } = await setup();
    const { fn, calls } = mockFetch(() => ({
      body: { id: "cs_fake_1", url: "https://checkout.stripe.example/x" },
    }));
    const res = await startCheckout(store, config, user,
      { provider: "stripe", plan: "pro" }, fn, NOW);
    expect(isError(res)).toBe(false);
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("line_items[0][price]")).toBe("price_fake_pro");
    expect(form.get("client_reference_id")).toBe(user.id);
  });

  it("double-subscribe is refused across providers", async () => {
    const { store, user } = await setup();
    await grantCreator(store, user.id);
    const { fn, calls } = mockFetch(() => ({ body: {} }));
    const res = await startCheckout(store, config, user,
      { provider: "stripe", plan: "pro" }, fn, NOW);
    expect(isError(res) && res.status).toBe(409);
    expect(calls).toHaveLength(0); // provider never called
  });

  it("Paystack verify activates only on exact amount/currency/owner match", async () => {
    const { store, user } = await setup();
    const good = mockFetch(() => ({
      body: {
        status: true,
        data: {
          status: "success", amount: config.plans.creator.priceNgnKobo, currency: "NGN",
          metadata: { user_id: user.id, plan: "creator" },
          customer: { id: 42 }, subscription: { subscription_code: "SUB_fake_9" },
        },
      },
    }));
    const res = await verifyPaystackTransaction(store, config, user, "ref_9", good.fn, NOW);
    expect(isError(res)).toBe(false);
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("creator");

    const { store: store2, user: user2 } = await setup();
    const badAmount = mockFetch(() => ({
      body: {
        status: true,
        data: {
          status: "success", amount: 100, currency: "NGN",
          metadata: { user_id: user2.id, plan: "creator" }, customer: { id: 42 },
        },
      },
    }));
    const rejected = await verifyPaystackTransaction(store2, config, user2, "ref_bad", badAmount.fn, NOW);
    expect(isError(rejected) && rejected.status).toBe(400);
    expect((await entitlementFor(store2, config, user2, NOW)).planId).toBe("free");
  });
});

describe("Paystack webhooks", () => {
  const sign = (raw: string) =>
    createHmac("sha512", "sk_test_fake_paystack").update(raw).digest("hex");

  it("signature verification: valid passes, forged fails", () => {
    const raw = JSON.stringify({ event: "charge.success", data: {} });
    expect(verifyPaystackSignature(raw, sign(raw), "sk_test_fake_paystack")).toBe(true);
    expect(verifyPaystackSignature(raw, sign(raw + "x"), "sk_test_fake_paystack")).toBe(false);
    expect(verifyPaystackSignature(raw, null, "sk_test_fake_paystack")).toBe(false);
  });

  it("charge.success activates; replay is deduped; forged is 401", async () => {
    const { store, user } = await setup();
    const raw = JSON.stringify({
      event: "charge.success",
      data: {
        id: 1001, reference: "ref_w1", amount: config.plans.creator.priceNgnKobo,
        currency: "NGN", metadata: { user_id: user.id, plan: "creator" },
        customer: { id: 42, email: user.email },
        subscription: { subscription_code: "SUB_w1" },
      },
    });
    const forged = await handlePaystackWebhook(store, config, raw, "deadbeef", NOW);
    expect(isError(forged) && forged.status).toBe(401);
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("free");

    const first = await handlePaystackWebhook(store, config, raw, sign(raw), NOW);
    expect(isError(first)).toBe(false);
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("creator");
    const eventsAfterFirst = store.paymentEvents.length;

    const replay = await handlePaystackWebhook(store, config, raw, sign(raw), NOW);
    expect(!isError(replay) && replay.duplicate).toBe(true);
    expect(store.paymentEvents.length).toBe(eventsAfterFirst);
  });

  it("amount mismatch is recorded but never activates", async () => {
    const { store, user } = await setup();
    const raw = JSON.stringify({
      event: "charge.success",
      data: {
        id: 1002, reference: "ref_w2", amount: 500, currency: "NGN",
        metadata: { user_id: user.id, plan: "pro" },
        customer: { id: 42, email: user.email },
      },
    });
    const res = await handlePaystackWebhook(store, config, raw, sign(raw), NOW);
    expect(isError(res)).toBe(false);
    expect(!isError(res) && res.ignored).toContain("amount mismatch");
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("free");
    expect(store.paymentEvents).toHaveLength(1);
  });

  it("subscription.create stores email token; disable keeps paid time; invoice failure = past_due grace", async () => {
    const { store, user } = await setup();
    const create = JSON.stringify({
      event: "subscription.create",
      data: {
        subscription_code: "SUB_w3", email_token: "tok_fake",
        next_payment_date: plus(30 * day).toISOString(),
        plan: { plan_code: "PLN_fake_creator" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator" },
      },
    });
    await handlePaystackWebhook(store, config, create, sign(create), NOW);
    const row = await store.getSubscriptionByProviderId("paystack", "SUB_w3");
    expect(row?.status).toBe("active");
    expect(row?.metadata.emailToken).toBe("tok_fake");

    const failed = JSON.stringify({
      event: "invoice.update",
      data: {
        id: 2001, status: "failed", subscription_code: "SUB_w3",
        plan: { plan_code: "PLN_fake_creator" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator" },
      },
    });
    await handlePaystackWebhook(store, config, failed, sign(failed), plus(31 * day));
    const ent = await entitlementFor(store, config, user, plus(31 * day));
    expect(ent.state).toBe("grace"); // period end was +30d, grace 7d
    expect(ent.planId).toBe("creator");

    const disable = JSON.stringify({
      event: "subscription.disable",
      data: {
        subscription_code: "SUB_w3",
        next_payment_date: plus(60 * day).toISOString(),
        plan: { plan_code: "PLN_fake_creator" },
        customer: { id: 42, email: user.email },
        metadata: { user_id: user.id, plan: "creator" },
      },
    });
    await handlePaystackWebhook(store, config, disable, sign(disable), plus(32 * day));
    const after = await entitlementFor(store, config, user, plus(32 * day));
    expect(after.state).toBe("cancel-pending");
    expect(after.planId).toBe("creator");
    expect((await entitlementFor(store, config, user, plus(61 * day))).planId).toBe("free");
  });

  it("unconfigured webhook fails closed 503", async () => {
    const { store } = await setup();
    const res = await handlePaystackWebhook(store, unconfigured, "{}", "sig", NOW);
    expect(isError(res) && res.status).toBe(503);
  });
});

describe("Stripe webhooks", () => {
  const sign = (raw: string, ts = Math.floor(NOW.getTime() / 1000)) => {
    const sig = createHmac("sha256", "whsec_fake_stripe").update(`${ts}.${raw}`).digest("hex");
    return `t=${ts},v1=${sig}`;
  };

  it("signature verification: valid passes, forged and stale fail", () => {
    const raw = JSON.stringify({ id: "evt_1", type: "invoice.paid", data: { object: {} } });
    expect(verifyStripeSignature(raw, sign(raw), "whsec_fake_stripe", NOW)).toBe(true);
    expect(verifyStripeSignature(raw, sign(raw + "x"), "whsec_fake_stripe", NOW)).toBe(false);
    const staleTs = Math.floor(NOW.getTime() / 1000) - 3600;
    expect(verifyStripeSignature(raw, sign(raw, staleTs), "whsec_fake_stripe", NOW)).toBe(false);
    expect(verifyStripeSignature(raw, null, "whsec_fake_stripe", NOW)).toBe(false);
  });

  it("checkout + subscription.updated activate; replay deduped; forged 401", async () => {
    const { store, user } = await setup();
    const checkout = JSON.stringify({
      id: "evt_checkout_1", type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_fake_1", customer: "cus_fake_1", subscription: "sub_fake_1",
          client_reference_id: user.id, metadata: { user_id: user.id, plan: "pro" },
        },
      },
    });
    const forged = await handleStripeWebhook(store, config, checkout, sign(checkout + "x"), NOW);
    expect(isError(forged) && forged.status).toBe(401);

    await handleStripeWebhook(store, config, checkout, sign(checkout), NOW);
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("pro");

    const updated = JSON.stringify({
      id: "evt_sub_1", type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_fake_1", customer: "cus_fake_1", status: "active",
          cancel_at_period_end: true,
          current_period_end: Math.floor(plus(20 * day).getTime() / 1000),
          metadata: { user_id: user.id, plan: "pro" },
          items: { data: [{ id: "si_fake_1", price: { id: "price_fake_pro" } }] },
        },
      },
    });
    await handleStripeWebhook(store, config, updated, sign(updated), NOW);
    const ent = await entitlementFor(store, config, user, NOW);
    expect(ent.state).toBe("cancel-pending");
    const row = await store.getSubscriptionByProviderId("stripe", "sub_fake_1");
    expect(row?.metadata.stripeItemId).toBe("si_fake_1");

    const replay = await handleStripeWebhook(store, config, updated, sign(updated), NOW);
    expect(!isError(replay) && replay.duplicate).toBe(true);
  });

  it("invoice.payment_failed moves to past_due grace; invoice.paid recovers; deleted cancels", async () => {
    const { store, user } = await setup();
    await store.upsertSubscription({
      userId: user.id, provider: "stripe", providerCustomerId: "cus_fake_1",
      providerSubscriptionId: "sub_fake_2", plan: "creator", status: "active", interval: "monthly",
      currentPeriodEnd: plus(1 * day), cancelAtPeriodEnd: false,
      metadata: { stripeItemId: "si_fake_2" },
    }, NOW);
    const failed = JSON.stringify({
      id: "evt_inv_fail", type: "invoice.payment_failed",
      data: { object: { id: "in_fake_1", customer: "cus_fake_1", subscription: "sub_fake_2", lines: { data: [] } } },
    });
    await handleStripeWebhook(store, config, failed, sign(failed, Math.floor(plus(2 * day).getTime() / 1000)), plus(2 * day));
    expect((await entitlementFor(store, config, user, plus(2 * day))).state).toBe("grace");

    const paid = JSON.stringify({
      id: "evt_inv_paid", type: "invoice.paid",
      data: {
        object: {
          id: "in_fake_2", customer: "cus_fake_1", subscription: "sub_fake_2",
          amount_paid: config.plans.creator.priceUsdCents, currency: "usd",
          lines: { data: [{ price: { id: "price_fake_creator" }, period: { end: Math.floor(plus(32 * day).getTime() / 1000) } }] },
        },
      },
    });
    await handleStripeWebhook(store, config, paid, sign(paid, Math.floor(plus(2 * day).getTime() / 1000)), plus(2 * day));
    expect((await entitlementFor(store, config, user, plus(2 * day))).state).toBe("active");

    const deleted = JSON.stringify({
      id: "evt_sub_del", type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_fake_2", customer: "cus_fake_1", status: "canceled",
          cancel_at_period_end: false,
          current_period_end: Math.floor(plus(32 * day).getTime() / 1000),
          metadata: { user_id: user.id, plan: "creator" },
          items: { data: [{ id: "si_fake_2", price: { id: "price_fake_creator" } }] },
        },
      },
    });
    await handleStripeWebhook(store, config, deleted, sign(deleted, Math.floor(plus(3 * day).getTime() / 1000)), plus(3 * day));
    expect((await entitlementFor(store, config, user, plus(3 * day))).state).toBe("cancel-pending");
    expect((await entitlementFor(store, config, user, plus(33 * day))).planId).toBe("free");
  });

  it("unconfigured webhook fails closed 503", async () => {
    const { store } = await setup();
    const res = await handleStripeWebhook(store, unconfigured, "{}", "t=1,v1=x", NOW);
    expect(isError(res) && res.status).toBe(503);
  });
});

describe("cancel / change plan / admin", () => {
  it("Stripe cancel sets cancel_at_period_end and keeps paid time", async () => {
    const { store, user } = await setup();
    await store.upsertSubscription({
      userId: user.id, provider: "stripe", providerCustomerId: "cus_fake_1",
      providerSubscriptionId: "sub_fake_3", plan: "creator", status: "active", interval: "monthly",
      currentPeriodEnd: plus(15 * day), cancelAtPeriodEnd: false,
      metadata: { stripeItemId: "si_fake_3" },
    }, NOW);
    const { fn, calls } = mockFetch(() => ({ body: { id: "sub_fake_3", cancel_at_period_end: true } }));
    const res = await cancelSubscription(store, config, user, fn, NOW);
    expect(isError(res)).toBe(false);
    expect(new URLSearchParams(String(calls[0].init?.body)).get("cancel_at_period_end")).toBe("true");
    const ent = await entitlementFor(store, config, user, NOW);
    expect(ent.state).toBe("cancel-pending");
    expect(ent.planId).toBe("creator");
  });

  it("Stripe change-plan swaps price; Paystack change is honest 409", async () => {
    const { store, user } = await setup();
    await store.upsertSubscription({
      userId: user.id, provider: "stripe", providerCustomerId: "cus_fake_1",
      providerSubscriptionId: "sub_fake_4", plan: "creator", status: "active", interval: "monthly",
      currentPeriodEnd: plus(15 * day), cancelAtPeriodEnd: false,
      metadata: { stripeItemId: "si_fake_4" },
    }, NOW);
    const { fn, calls } = mockFetch(() => ({
      body: { id: "sub_fake_4", current_period_end: Math.floor(plus(15 * day).getTime() / 1000) },
    }));
    const res = await changePlan(store, config, user, "pro", fn, NOW);
    expect(isError(res)).toBe(false);
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("items[0][price]")).toBe("price_fake_pro");
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("pro");

    const { store: store2, user: user2 } = await setup();
    await grantCreator(store2, user2.id);
    const paystackChange = await changePlan(store2, config, user2, "pro", fetch, NOW);
    expect(isError(paystackChange) && paystackChange.status).toBe(409);
  });

  it("admin grant/revoke with reason is audit-logged; reason required", async () => {
    const { store, user, admin } = await setup();
    const noReason = await adminGrantPlan(store, admin, user.id, { plan: "pro", reason: "" }, NOW);
    expect(isError(noReason) && noReason.status).toBe(400);
    const granted = await adminGrantPlan(store, admin, user.id,
      { plan: "pro", days: 30, reason: "beta tester" }, NOW);
    expect(isError(granted)).toBe(false);
    const ent = await entitlementFor(store, config, user, NOW);
    expect(ent.planId).toBe("pro");
    expect(ent.source).toBe("admin");
    const revoked = await adminGrantPlan(store, admin, user.id,
      { plan: "free", reason: "beta ended" }, NOW);
    expect(isError(revoked)).toBe(false);
    expect((await entitlementFor(store, config, user, NOW)).planId).toBe("free");
    expect(store.adminActions.map((a) => a.action)).toEqual(["plan.grant", "plan.revoke"]);
  });

  it("admin summary estimates MRR from config prices, grants excluded", async () => {
    const { store, user, admin } = await setup();
    await grantCreator(store, user.id); // paystack creator
    await adminGrantPlan(store, admin, admin.id, { plan: "pro", reason: "owner" }, NOW);
    const summary = await adminBillingSummary(store, config, NOW);
    expect(summary.mrrEstimate.ngnKobo).toBe(config.plans.creator.priceNgnKobo);
    expect(summary.mrrEstimate.usdCents).toBe(0);
    expect(summary.subscribers.length).toBe(2);
  });
});

describe("template plan gating", () => {
  it("paid plans include every template; feature lines say so truthfully", () => {
    const plans = getPlans({});
    expect(plans.creator.quotas.templates).toEqual([...TEMPLATE_IDS]);
    expect(plans.pro.quotas.templates).toEqual([...TEMPLATE_IDS]);
    expect(plans.free.quotas.templates).toEqual(["faceless-story"]);
    expect(planFeatureLines(plans.creator)).toContain(`All ${TEMPLATE_IDS.length} templates`);
    expect(planFeatureLines(plans.free).join(" ")).toContain("all templates on paid plans");
  });

  it("pricing display: GB storage, inheritance lines, rounded monthly equivalents, prices unchanged", () => {
    const plans = getPlans({});
    // Prices unchanged: Creator ₦4,900/$7, ₦49,000/$70; Pro ₦12,900/$15, ₦129,000/$150.
    expect([plans.creator.priceNgnKobo, plans.creator.priceUsdCents,
      plans.creator.annualPriceNgnKobo, plans.creator.annualPriceUsdCents])
      .toEqual([490000, 700, 4900000, 7000]);
    expect([plans.pro.priceNgnKobo, plans.pro.priceUsdCents,
      plans.pro.annualPriceNgnKobo, plans.pro.annualPriceUsdCents])
      .toEqual([1290000, 1500, 12900000, 15000]);
    expect(formatStorage(plans.free.quotas.maxStorageBytes)).toBe("500 MB");
    expect(formatStorage(plans.creator.quotas.maxStorageBytes)).toBe("5 GB");
    expect(formatStorage(plans.pro.quotas.maxStorageBytes)).toBe("25 GB");
    expect(planFeatureLines(plans.creator)[0]).toBe("Everything in Free, plus:");
    expect(planFeatureLines(plans.creator).join(" ")).toContain("5 GB cloud media storage");
    expect(planFeatureLines(plans.pro)[0]).toBe("Everything in Creator, plus:");
    expect(planFeatureLines(plans.pro).join(" ")).toContain("25 GB cloud media storage");
    expect(formatNgn(monthlyEquivalentMinor(plans.creator.annualPriceNgnKobo, "NGN"))).toBe("₦4,100");
    expect(formatNgn(monthlyEquivalentMinor(plans.pro.annualPriceNgnKobo, "NGN"))).toBe("₦10,800");
    expect(formatUsd(monthlyEquivalentMinor(plans.creator.annualPriceUsdCents, "USD"))).toBe("$5.80");
    expect(formatUsd(monthlyEquivalentMinor(plans.pro.annualPriceUsdCents, "USD"))).toBe("$12.50");
  });
});
