import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { billingMe } from "@/lib/server/billing";
import { usageSummary } from "@/lib/server/services";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const [me, usage] = await Promise.all([
    billingMe(auth.store, auth.config, auth.user),
    usageSummary(auth.store, auth.config, auth.user),
  ]);
  return NextResponse.json({ ...me, usage });
}
