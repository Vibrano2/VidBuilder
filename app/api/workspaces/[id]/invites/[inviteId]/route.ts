import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError, revokeInvite } from "@/lib/server/workspaces";

type Ctx = { params: Promise<{ id: string; inviteId: string }> };

/** Owner-only: revoke a pending invite (its link stops working). */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id, inviteId } = await ctx.params;
  const result = await revokeInvite(auth.store, auth.user, id, inviteId);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
