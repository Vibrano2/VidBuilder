import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { adminBillingSummary } from "@/lib/server/billing";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  if (auth.user.role !== "admin") return jsonError(403, "Admin access only.");
  return NextResponse.json(await adminBillingSummary(auth.store, auth.config));
}
