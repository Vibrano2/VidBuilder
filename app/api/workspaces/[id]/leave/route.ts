import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError, leaveWorkspace } from "@/lib/server/workspaces";

type Ctx = { params: Promise<{ id: string }> };

/** Leave a workspace (editors/viewers). Owners transfer ownership first. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await leaveWorkspace(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
