import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError, listMembers } from "@/lib/server/workspaces";

type Ctx = { params: Promise<{ id: string }> };

/** Members are visible to every member (team directory). Pending
 * invites are owner-only (see ../invites). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await listMembers(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ members: result });
}
