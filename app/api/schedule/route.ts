import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { createScheduledPost, isError, serializePost } from "@/lib/server/schedule-services";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const posts = await auth.store.listScheduledPosts(auth.user.id);
  return NextResponse.json({ posts: posts.map(serializePost) });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { post?: unknown; force?: unknown };
  try { body = (await readJson(req)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const result = await createScheduledPost(auth.store, auth.config, auth.user, body.post, body.force === true);
  if (isError(result)) {
    return NextResponse.json(
      { error: result.error, conflictId: "conflictId" in result ? result.conflictId : undefined },
      { status: result.status },
    );
  }
  return NextResponse.json(result, { status: 201 });
}
