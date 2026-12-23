import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { checkExportQuota } from "@/lib/server/services";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const resolution = req.nextUrl.searchParams.get("resolution") ?? "";
  return NextResponse.json(await checkExportQuota(auth.store, auth.config, auth.user, new Date(), resolution));
}
