import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, transferOwnership } from "@/lib/server/workspaces";

type Ctx = { params: Promise<{ id: string }> };

/** Owner-only: transfer ownership to an existing member. The previous
 * owner stays on as editor; the new owner's plan governs quotas/seats. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  let body: { userId?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await transferOwnership(auth.store, auth.config, auth.user, id, body.userId);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ workspace: result });
}
