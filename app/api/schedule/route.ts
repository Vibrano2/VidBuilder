import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { createScheduledPost, isError, listScheduledPosts } from "@/lib/server/schedule-services";

/** Personal queue by default; ?workspaceId= is the shared team queue. */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const result = await listScheduledPosts(
    auth.store, auth.user, req.nextUrl.searchParams.get("workspaceId") ?? undefined);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ posts: result });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { post?: unknown; force?: unknown; workspaceId?: unknown };
  try { body = (await readJson(req)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const result = await createScheduledPost(
    auth.store, auth.config, auth.user, body.post, body.force === true,
    new Date(), body.workspaceId);
  if (isError(result)) {
    return NextResponse.json(
      { error: result.error, conflictId: "conflictId" in result ? result.conflictId : undefined },
      { status: result.status },
    );
  }
  return NextResponse.json(result, { status: 201 });
}
