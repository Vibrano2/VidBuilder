import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { cancelSubscription, isError } from "@/lib/server/billing";

/** Cancel at period end — paid time is kept. */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const result = await cancelSubscription(auth.store, auth.config, auth.user);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
