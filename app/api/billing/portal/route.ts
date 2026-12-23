import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError, stripePortalUrl } from "@/lib/server/billing";

/** Stripe customer portal (payment method, invoices, cancel). */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const result = await stripePortalUrl(
    auth.store, auth.config, auth.user, fetch, req.nextUrl.origin);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
