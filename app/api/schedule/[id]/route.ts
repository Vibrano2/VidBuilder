import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { deleteScheduledPost, getScheduledPost, isError, updateScheduledPost } from "@/lib/server/schedule-services";

type Ctx = { params: Promise<{ id: string }> };

/** Scope resolved from the row; workspace viewers are read-only. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await getScheduledPost(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ post: result });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  let body: { post?: unknown; force?: unknown };
  try { body = (await readJson(req)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const result = await updateScheduledPost(auth.store, auth.user, id, body.post, body.force === true);
  if (isError(result)) {
    return NextResponse.json(
      { error: result.error, conflictId: "conflictId" in result ? result.conflictId : undefined },
      { status: result.status },
    );
  }
  return NextResponse.json(result);
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await deleteScheduledPost(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
