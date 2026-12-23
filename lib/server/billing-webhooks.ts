/**
 * Phase 5 webhook processing: Paystack (HMAC-SHA512) and Stripe (v1 HMAC
 * with timestamp tolerance). Signature is the gate; events are deduped via
 * payment_events (provider + event_id unique) so replays never reprocess.
 * Amounts are checked against config plan prices before activation.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isPaidPlanId, type PlanId, type SubscriptionStatus } from "@/lib/billing/plans";
import {
  paystackConfigured, stripeConfigured, type ServerConfig,
} from "./config";
import { BILLING_UNCONFIGURED, type ServiceError } from "./billing";
import type { Store, SubscriptionRow } from "./store";

const err = (status: number, error: string): ServiceError => ({ status, error });
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  (typeof v === "object" && v !== null && !Array.isArray(v) ? v as Obj : {});
const str = (v: unknown): string | null =>
  (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);
const dateOrNull = (v: unknown): Date | null => {
  if (typeof v === "number" && v > 0) return new Date(v * 1000);
  if (typeof v === "string" && v) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};
const plus30d = (now: Date) => new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

async function resolveUserId(
  store: Store, metadataUserId: string | null, email: string | null,
): Promise<string | null> {
  if (metadataUserId && await store.getUserById(metadataUserId)) return metadataUserId;
  if (email) {
    const user = await store.getUserByEmail(email.toLowerCase());
    if (user) return user.id;
  }
  return null;
}

// ============================ Paystack ============================

export function verifyPaystackSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature.trim().toLowerCase());
}

function paystackPlanFromCode(config: ServerConfig, code: string | null): PlanId | null {
  if (!code) return null;
  if (code === config.billing.paystack.planCreator) return "creator";
  if (code === config.billing.paystack.planPro) return "pro";
  return null;
}

/**
 * Process one Paystack webhook. Returns 200-shaped result for validly
 * signed events even when ignored (unknown user/amount mismatch), so
 * Paystack stops retrying; the event is still recorded for audit.
 */
export async function handlePaystackWebhook(
  store: Store, config: ServerConfig, rawBody: string,
  signature: string | null, now = new Date(),
): Promise<{ ok: true; duplicate?: boolean; ignored?: string } | ServiceError> {
  if (!paystackConfigured(config)) return err(503, BILLING_UNCONFIGURED);
  if (!verifyPaystackSignature(rawBody, signature, config.billing.paystack.secretKey!)) {
    return err(401, "Invalid webhook signature.");
  }
  let payload: Obj;
  try { payload = obj(JSON.parse(rawBody)); }
  catch { return err(400, "Invalid webhook body."); }
  const type = str(payload.event) ?? "unknown";
  const data = obj(payload.data);
  const reference = str(data.reference);
  const subCode = str(data.subscription_code)
    ?? str(obj(data.subscription).subscription_code);
  const eventId = `${type}:${str(data.id) ?? reference ?? subCode ?? sha256(rawBody).slice(0, 32)}`;

  const metadata = obj(data.metadata);
  const customer = obj(data.customer);
  const email = str(customer.email) ?? str(data.email);
  const userId = await resolveUserId(store, str(metadata.user_id), email);

  const planFromMeta = isPaidPlanId(metadata.plan) ? metadata.plan : null;
  const planObj = obj(data.plan);
  const plan = planFromMeta
    ?? paystackPlanFromCode(config, str(planObj.plan_code) ?? str(data.plan_code));

  const record = (meta: Record<string, unknown>) => store.recordPaymentEvent({
    userId, provider: "paystack", eventId, type,
    payloadHash: sha256(rawBody),
    metadata: { reference, subscriptionCode: subCode, plan, ...meta },
    processedAt: now,
  }, now);

  // Dedupe first: a replay must not re-apply state transitions.
  const existing = await store.findPaymentEvent("paystack", eventId);
  if (existing) return { ok: true, duplicate: true };

  const customerId = customer.id != null ? String(customer.id) : null;
  const nextPayment = dateOrNull(data.next_payment_date)
    ?? dateOrNull(obj(data.subscription).next_payment_date);

  const upsert = async (
    status: SubscriptionStatus,
    opts: { periodEnd?: Date | null; cancelAtPeriodEnd?: boolean; extraMeta?: Obj } = {},
  ) => {
    if (!userId || !plan) return false;
    const providerSubscriptionId = subCode ?? (reference ? `ref:${reference}` : null);
    if (!providerSubscriptionId) return false;
    const prev = await store.getSubscriptionByProviderId("paystack", providerSubscriptionId);
    await store.upsertSubscription({
      userId, provider: "paystack",
      providerCustomerId: customerId ?? prev?.providerCustomerId ?? null,
      providerSubscriptionId, plan, status,
      currentPeriodEnd: opts.periodEnd !== undefined
        ? opts.periodEnd : prev?.currentPeriodEnd ?? plus30d(now),
      cancelAtPeriodEnd: opts.cancelAtPeriodEnd ?? prev?.cancelAtPeriodEnd ?? false,
      metadata: { ...(prev?.metadata ?? {}), reference, ...(opts.extraMeta ?? {}) },
    }, now);
    if (customerId) {
      const user = await store.getUserById(userId);
      await store.upsertBillingCustomer(
        { userId, provider: "paystack", providerCustomerId: customerId, email: user?.email ?? email ?? "" }, now);
    }
    // Converge a callback-verified ref: row into the real subscription code.
    if (subCode && reference) {
      const refRow = await store.getSubscriptionByProviderId("paystack", `ref:${reference}`);
      if (refRow && refRow.userId === userId) {
        await store.upsertSubscription(
          { ...refRow, status: "expired", currentPeriodEnd: now }, now);
      }
    }
    return true;
  };

  let ignored: string | undefined;
  switch (type) {
    case "charge.success": {
      if (!userId || !plan) { ignored = "unlinked charge (unknown user or plan)"; break; }
      const expected = config.plans[plan].priceNgnKobo;
      if (Number(data.amount) !== expected || data.currency !== "NGN") {
        ignored = `amount mismatch: got ${String(data.amount)} ${String(data.currency)}, expected ${expected} NGN — not activated`;
        break;
      }
      await upsert("active", { periodEnd: nextPayment ?? plus30d(now), cancelAtPeriodEnd: false });
      break;
    }
    case "subscription.create": {
      const emailToken = str(data.email_token);
      const done = await upsert("active", {
        periodEnd: nextPayment ?? plus30d(now), cancelAtPeriodEnd: false,
        extraMeta: emailToken ? { emailToken } : {},
      });
      if (!done) ignored = "unlinked subscription.create";
      break;
    }
    case "subscription.disable":
    case "subscription.not_renew": {
      // Paid time remains until next_payment_date / existing period end.
      const done = await upsert("cancelled", {
        cancelAtPeriodEnd: true,
        ...(nextPayment ? { periodEnd: nextPayment } : {}),
      });
      if (!done) ignored = "unlinked subscription disable";
      break;
    }
    case "invoice.create":
    case "invoice.update": {
      const invoiceStatus = str(data.status);
      if (invoiceStatus === "success") {
        await upsert("active", { periodEnd: nextPayment ?? plus30d(now), cancelAtPeriodEnd: false });
      } else if (invoiceStatus === "failed") {
        await upsert("past_due", {});
      } else {
        ignored = `invoice status ${invoiceStatus ?? "unknown"} needs no action`;
      }
      break;
    }
    default:
      ignored = `unhandled event type ${type}`;
  }

  const { inserted } = await record(ignored ? { ignored } : {});
  if (!inserted) return { ok: true, duplicate: true };
  return { ok: true, ...(ignored ? { ignored } : {}) };
}

// ============================ Stripe ============================

export const STRIPE_TOLERANCE_SEC = 300;

export function verifyStripeSignature(
  rawBody: string, header: string | null, secret: string,
  now = new Date(), toleranceSec = STRIPE_TOLERANCE_SEC,
): boolean {
  if (!header) return false;
  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s?.trim());
    if (k === "t") timestamp = v ?? null;
    if (k === "v1" && v) signatures.push(v);
  }
  if (!timestamp || signatures.length === 0) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(now.getTime() / 1000 - ts) > toleranceSec) return false;
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`).digest("hex");
  return signatures.some((sig) => safeEqualHex(expected, sig.toLowerCase()));
}

function stripePlanFromPrice(config: ServerConfig, priceId: string | null): PlanId | null {
  if (!priceId) return null;
  if (priceId === config.billing.stripe.priceCreator) return "creator";
  if (priceId === config.billing.stripe.pricePro) return "pro";
  return null;
}

function mapStripeStatus(s: string | null): SubscriptionStatus {
  switch (s) {
    case "active": return "active";
    case "trialing": return "trialing";
    case "past_due": return "past_due";
    case "canceled": return "cancelled";
    case "unpaid": return "unpaid";
    case "incomplete":
    case "incomplete_expired": return "incomplete";
    default: return "incomplete";
  }
}

export async function handleStripeWebhook(
  store: Store, config: ServerConfig, rawBody: string,
  signatureHeader: string | null, now = new Date(),
): Promise<{ ok: true; duplicate?: boolean; ignored?: string } | ServiceError> {
  if (!stripeConfigured(config) || !config.billing.stripe.webhookSecret) {
    return err(503, BILLING_UNCONFIGURED);
  }
  if (!verifyStripeSignature(rawBody, signatureHeader, config.billing.stripe.webhookSecret, now)) {
    return err(401, "Invalid webhook signature.");
  }
  let payload: Obj;
  try { payload = obj(JSON.parse(rawBody)); }
  catch { return err(400, "Invalid webhook body."); }
  const eventId = str(payload.id) ?? `sha:${sha256(rawBody).slice(0, 32)}`;
  const type = str(payload.type) ?? "unknown";
  const object = obj(obj(payload.data).object);

  const existing = await store.findPaymentEvent("stripe", eventId);
  if (existing) return { ok: true, duplicate: true };

  const metadata = obj(object.metadata);
  const customerId = str(object.customer);
  const email = str(object.customer_email) ?? str(obj(object.customer_details).email);
  let userId = await resolveUserId(
    store, str(metadata.user_id) ?? str(object.client_reference_id), email);
  // Fall back to the billing-customer link / existing subscription owner.
  const subIdFromObject = type.startsWith("customer.subscription.")
    ? str(object.id) : str(object.subscription);
  if (!userId && subIdFromObject) {
    const prev = await store.getSubscriptionByProviderId("stripe", subIdFromObject);
    if (prev) userId = prev.userId;
  }

  const record = (meta: Record<string, unknown>) => store.recordPaymentEvent({
    userId, provider: "stripe", eventId, type,
    payloadHash: sha256(rawBody),
    metadata: { subscriptionId: subIdFromObject, customerId, ...meta },
    processedAt: now,
  }, now);

  const linkCustomer = async () => {
    if (userId && customerId) {
      const user = await store.getUserById(userId);
      await store.upsertBillingCustomer(
        { userId, provider: "stripe", providerCustomerId: customerId, email: user?.email ?? email ?? "" }, now);
    }
  };

  const upsertFromSubscriptionObject = async (
    subObject: Obj, statusOverride?: SubscriptionStatus,
  ): Promise<boolean> => {
    const providerSubscriptionId = str(subObject.id) ?? subIdFromObject;
    if (!userId || !providerSubscriptionId) return false;
    const items = obj(subObject.items);
    const firstItem = obj(Array.isArray(items.data) ? items.data[0] : null);
    const priceId = str(obj(firstItem.price).id);
    const plan = stripePlanFromPrice(config, priceId)
      ?? (isPaidPlanId(metadata.plan) ? metadata.plan : null)
      ?? (isPaidPlanId(obj(subObject.metadata).plan) ? obj(subObject.metadata).plan as PlanId : null);
    if (!plan) return false;
    const prev = await store.getSubscriptionByProviderId("stripe", providerSubscriptionId);
    const periodEnd = dateOrNull(subObject.current_period_end)
      ?? dateOrNull(firstItem.current_period_end)
      ?? prev?.currentPeriodEnd ?? plus30d(now);
    await store.upsertSubscription({
      userId, provider: "stripe",
      providerCustomerId: customerId ?? prev?.providerCustomerId ?? null,
      providerSubscriptionId, plan,
      status: statusOverride ?? mapStripeStatus(str(subObject.status)),
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: subObject.cancel_at_period_end === true,
      metadata: {
        ...(prev?.metadata ?? {}),
        ...(str(firstItem.id) ? { stripeItemId: str(firstItem.id) } : {}),
        ...(priceId ? { stripePriceId: priceId } : {}),
      },
    }, now);
    await linkCustomer();
    return true;
  };

  let ignored: string | undefined;
  switch (type) {
    case "checkout.session.completed": {
      if (!userId) { ignored = "unlinked checkout session"; break; }
      const plan = isPaidPlanId(metadata.plan) ? metadata.plan : null;
      const providerSubscriptionId = str(object.subscription);
      if (!plan || !providerSubscriptionId) {
        ignored = "checkout session without plan/subscription";
        break;
      }
      const prev = await store.getSubscriptionByProviderId("stripe", providerSubscriptionId);
      await store.upsertSubscription({
        userId, provider: "stripe", providerCustomerId: customerId,
        providerSubscriptionId, plan,
        status: prev?.status === "past_due" ? "past_due" : "active",
        currentPeriodEnd: prev?.currentPeriodEnd ?? plus30d(now),
        cancelAtPeriodEnd: prev?.cancelAtPeriodEnd ?? false,
        metadata: { ...(prev?.metadata ?? {}), checkoutSessionId: str(object.id) },
      }, now);
      await linkCustomer();
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated": {
      if (!(await upsertFromSubscriptionObject(object))) ignored = "unlinked subscription update";
      break;
    }
    case "customer.subscription.deleted": {
      const done = await upsertFromSubscriptionObject(object, "cancelled");
      if (!done) ignored = "unlinked subscription deletion";
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const providerSubscriptionId = str(object.subscription);
      if (!userId || !providerSubscriptionId) { ignored = "unlinked invoice"; break; }
      const prev = await store.getSubscriptionByProviderId("stripe", providerSubscriptionId);
      const lines = obj(object.lines);
      const firstLine = obj(Array.isArray(lines.data) ? lines.data[0] : null);
      const periodEnd = dateOrNull(obj(firstLine.period).end)
        ?? prev?.currentPeriodEnd ?? plus30d(now);
      const plan = (prev && isPaidPlanId(prev.plan) ? prev.plan : null)
        ?? stripePlanFromPrice(config, str(obj(firstLine.price).id))
        ?? (isPaidPlanId(metadata.plan) ? metadata.plan : null);
      if (!plan) { ignored = "invoice without resolvable plan"; break; }
      await store.upsertSubscription({
        userId, provider: "stripe",
        providerCustomerId: customerId ?? prev?.providerCustomerId ?? null,
        providerSubscriptionId, plan,
        status: type === "invoice.paid" ? "active" : "past_due",
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: prev?.cancelAtPeriodEnd ?? false,
        metadata: {
          ...(prev?.metadata ?? {}),
          lastInvoiceId: str(object.id),
          amountPaid: typeof object.amount_paid === "number" ? object.amount_paid : null,
          currency: str(object.currency),
        },
      }, now);
      await linkCustomer();
      break;
    }
    default:
      ignored = `unhandled event type ${type}`;
  }

  const { inserted } = await record(ignored ? { ignored } : {});
  if (!inserted) return { ok: true, duplicate: true };
  return { ok: true, ...(ignored ? { ignored } : {}) };
}

export type { SubscriptionRow };
