import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { usageSummary } from "@/lib/server/services";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ usage: await usageSummary(auth.store, auth.config, auth.user) });
}
