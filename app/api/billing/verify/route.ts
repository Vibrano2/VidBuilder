import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, verifyPaystackTransaction } from "@/lib/server/billing";

/** Paystack callback verification (server-side re-verify; webhooks are
 * the authoritative path). */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { reference?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await verifyPaystackTransaction(auth.store, auth.config, auth.user, body.reference);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
