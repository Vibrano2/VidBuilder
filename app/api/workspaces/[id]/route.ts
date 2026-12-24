import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { getWorkspaceDetail, isError, updateWorkspace } from "@/lib/server/workspaces";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await getWorkspaceDetail(auth.store, auth.config, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ workspace: result });
}

/** Owner-only: rename and/or brand kit (logo, colours, defaults). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  let body: { name?: unknown; brand?: Record<string, unknown> };
  try { body = (await readJson(req, 16384)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await updateWorkspace(auth.store, auth.config, auth.user, id, body);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ workspace: result });
}
