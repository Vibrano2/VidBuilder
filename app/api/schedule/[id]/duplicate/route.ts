import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { duplicateScheduledPost, isError } from "@/lib/server/schedule-services";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await duplicateScheduledPost(auth.store, auth.config, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result, { status: 201 });
}
