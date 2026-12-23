import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, serializePost, updateScheduledPost } from "@/lib/server/schedule-services";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const post = await auth.store.getScheduledPost(auth.user.id, id);
  if (!post) return jsonError(404, "Scheduled post not found.");
  return NextResponse.json({ post: serializePost(post) });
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
  const deleted = await auth.store.deleteScheduledPost(auth.user.id, id);
  if (!deleted) return jsonError(404, "Scheduled post not found.");
  return NextResponse.json({ ok: true });
}
