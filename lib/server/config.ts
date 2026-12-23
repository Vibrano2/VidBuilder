/** Server configuration from env. Everything is optional: unconfigured
 * features fail closed with honest 503s, local editor mode keeps working. */

import { getPlans, type PlanDef, type PlanId } from "@/lib/billing/plans";

function list(v: string | undefined): string[] {
  return (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}
function int(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export interface ServerConfig {
  databaseUrl?: string;
  resendApiKey?: string;
  emailFrom?: string;
  storage: {
    endpoint?: string;
    bucket?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    region: string;
  };
  adminEmails: string[];
  youtube: {
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    tokenEncryptionKey?: string;
  };
  /** Empty = open sign-up. Non-empty = invite-only beta. */
  betaAllowlist: string[];
  quotas: {
    maxProjects: number;
    maxExportsPerDay: number;
    maxStorageBytes: number;
    maxUploadBytes: number;
  };
  /** Phase 5 billing. All optional: unconfigured = honest 503s, Free plan
   * quotas keep working. Prices are placeholders until the owner sets
   * final ones (see lib/billing/plans.ts). */
  billing: {
    appUrl?: string;
    graceDays: number;
    paystack: {
      secretKey?: string;
      planCreator?: string;
      planPro?: string;
    };
    stripe: {
      secretKey?: string;
      webhookSecret?: string;
      priceCreator?: string;
      pricePro?: string;
    };
  };
  plans: Record<PlanId, PlanDef>;
}

export function getConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const quotas = {
    maxProjects: int(env.QUOTA_MAX_PROJECTS, 20),
    maxExportsPerDay: int(env.QUOTA_MAX_EXPORTS_PER_DAY, 10),
    maxStorageBytes: int(env.QUOTA_MAX_STORAGE_MB, 500) * 1024 * 1024,
    maxUploadBytes: int(env.QUOTA_MAX_UPLOAD_MB, 100) * 1024 * 1024,
  };
  return {
    databaseUrl: env.DATABASE_URL || undefined,
    resendApiKey: env.RESEND_API_KEY || undefined,
    emailFrom: env.EMAIL_FROM || undefined,
    storage: {
      endpoint: env.STORAGE_ENDPOINT || undefined,
      bucket: env.STORAGE_BUCKET || undefined,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID || undefined,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY || undefined,
      region: env.STORAGE_REGION || "auto",
    },
    adminEmails: list(env.ADMIN_EMAILS),
    youtube: {
      clientId: env.YOUTUBE_CLIENT_ID || undefined,
      clientSecret: env.YOUTUBE_CLIENT_SECRET || undefined,
      redirectUri: env.YOUTUBE_REDIRECT_URI || undefined,
      tokenEncryptionKey: env.TOKEN_ENCRYPTION_KEY || undefined,
    },
    betaAllowlist: list(env.BETA_ALLOWLIST),
    quotas,
    billing: {
      appUrl: env.APP_URL?.replace(/\/$/, "") || undefined,
      graceDays: int(env.BILLING_GRACE_DAYS, 7),
      paystack: {
        secretKey: env.PAYSTACK_SECRET_KEY || undefined,
        planCreator: env.PAYSTACK_PLAN_CREATOR || undefined,
        planPro: env.PAYSTACK_PLAN_PRO || undefined,
      },
      stripe: {
        secretKey: env.STRIPE_SECRET_KEY || undefined,
        webhookSecret: env.STRIPE_WEBHOOK_SECRET || undefined,
        priceCreator: env.STRIPE_PRICE_CREATOR || undefined,
        pricePro: env.STRIPE_PRICE_PRO || undefined,
      },
    },
    plans: getPlans(env, quotas),
  };
}

export const cloudConfigured = (c: ServerConfig) => Boolean(c.databaseUrl);
export const emailConfigured = (c: ServerConfig) => Boolean(c.resendApiKey && c.emailFrom);
export const storageConfigured = (c: ServerConfig) =>
  Boolean(c.storage.endpoint && c.storage.bucket && c.storage.accessKeyId && c.storage.secretAccessKey);

export function isAdminEmail(c: ServerConfig, email: string): boolean {
  return c.adminEmails.includes(email.toLowerCase());
}
export function betaAllows(c: ServerConfig, email: string): boolean {
  if (c.betaAllowlist.length === 0) return true;
  const e = email.toLowerCase();
  return c.betaAllowlist.includes(e) || isAdminEmail(c, e);
}

/** YouTube upload needs OAuth client + redirect + token encryption key.
 * Missing any piece = fail closed (adapter reports not configured). */
export const youtubeConfigured = (c: ServerConfig) =>
  Boolean(c.databaseUrl && c.youtube.clientId && c.youtube.clientSecret
    && c.youtube.redirectUri && c.youtube.tokenEncryptionKey);

/** Paystack checkout needs secret + both plan codes + DB (subscriptions are
 * stored). Missing any piece = fail closed 503. */
export const paystackConfigured = (c: ServerConfig) =>
  Boolean(c.databaseUrl && c.billing.paystack.secretKey
    && c.billing.paystack.planCreator && c.billing.paystack.planPro);
/** Stripe checkout needs secret + both price IDs + DB. The webhook secret
 * is checked separately on the webhook route. */
export const stripeConfigured = (c: ServerConfig) =>
  Boolean(c.databaseUrl && c.billing.stripe.secretKey
    && c.billing.stripe.priceCreator && c.billing.stripe.pricePro);
export const billingConfigured = (c: ServerConfig) =>
  paystackConfigured(c) || stripeConfigured(c);
