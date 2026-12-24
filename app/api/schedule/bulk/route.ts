import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { bulkCreateScheduledPosts, isError } from "@/lib/server/schedule-services";
import type { ConflictMode } from "@/lib/schedule/logic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { posts?: unknown; mode?: unknown; workspaceId?: unknown };
  try { body = (await readJson(req, 1024 * 1024)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const mode: ConflictMode = body.mode === "replace" || body.mode === "keep" ? body.mode : "skip";
  const result = await bulkCreateScheduledPosts(auth.store, auth.config, auth.user, body.posts, mode, new Date(), body.workspaceId);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result, { status: 201 });
}
