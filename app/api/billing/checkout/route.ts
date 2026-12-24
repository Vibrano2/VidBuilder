import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, startCheckout } from "@/lib/server/billing";

/** Hosted checkout (Paystack/Stripe). Amount + plan code/price are set
 * server-side from config; the client only picks provider + plan +
 * interval (monthly/annual). Client-sent amounts are ignored. */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { provider?: unknown; plan?: unknown; interval?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await startCheckout(
    auth.store, auth.config, auth.user, body, fetch, new Date(), req.nextUrl.origin);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
