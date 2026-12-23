import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError, presignDownload } from "@/lib/server/services";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await presignDownload(auth.store, auth.config, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
