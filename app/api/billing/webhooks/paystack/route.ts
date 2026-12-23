import { NextRequest, NextResponse } from "next/server";
import { cloud, jsonError } from "@/lib/server/http";
import { handlePaystackWebhook } from "@/lib/server/billing-webhooks";
import { isError } from "@/lib/server/billing";

/** Paystack webhook: HMAC-SHA512 signature over the raw body is the gate.
 * No session auth (provider-to-server), replay-deduped in the handler. */
export async function POST(req: NextRequest) {
  const c = cloud();
  if (!c) return jsonError(503, "Cloud accounts are not configured on this deployment yet.");
  const rawBody = await req.text();
  if (rawBody.length > 1024 * 1024) return jsonError(413, "Webhook body too large.");
  const result = await handlePaystackWebhook(
    c.store, c.config, rawBody, req.headers.get("x-paystack-signature"));
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
