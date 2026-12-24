import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { changeMemberRole, isError, removeMember } from "@/lib/server/workspaces";

type Ctx = { params: Promise<{ id: string; userId: string }> };

/** Owner-only role change (editor/viewer; ownership moves by transfer). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id, userId } = await ctx.params;
  let body: { role?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await changeMemberRole(auth.store, auth.user, id, userId, body.role);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}

/** Owner-only member removal. Removed members immediately lose access
 * to workspace projects/media/schedule; their personal data is untouched. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id, userId } = await ctx.params;
  const result = await removeMember(auth.store, auth.user, id, userId);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
