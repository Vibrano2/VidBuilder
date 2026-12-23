import { NextRequest, NextResponse } from "next/server";
import { cloud, jsonError } from "@/lib/server/http";
import { handleStripeWebhook } from "@/lib/server/billing-webhooks";
import { isError } from "@/lib/server/billing";

/** Stripe webhook: v1 HMAC signature + timestamp tolerance over the raw
 * body is the gate. No session auth, replay-deduped in the handler. */
export async function POST(req: NextRequest) {
  const c = cloud();
  if (!c) return jsonError(503, "Cloud accounts are not configured on this deployment yet.");
  const rawBody = await req.text();
  if (rawBody.length > 1024 * 1024) return jsonError(413, "Webhook body too large.");
  const result = await handleStripeWebhook(
    c.store, c.config, rawBody, req.headers.get("stripe-signature"));
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
