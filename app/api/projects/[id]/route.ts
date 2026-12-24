import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { deleteCloudProject, getCloudProject, isError, updateCloudProject } from "@/lib/server/services";

type Ctx = { params: Promise<{ id: string }> };
const summary = (p: { id: string; title: string; template: string; workspaceId: string | null; createdAt: Date; updatedAt: Date }) => ({
  id: p.id, title: p.title, template: p.template, workspaceId: p.workspaceId,
  createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
});

/** Scope is resolved from the row and authorized server-side: personal
 * owner, or workspace member (viewer read-only on PUT/DELETE). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await getCloudProject(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ project: { ...summary(result), data: result.data } });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  let body: { data?: unknown };
  try { body = (await readJson(req)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const result = await updateCloudProject(auth.store, auth.user, id, body.data);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ project: summary(result) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await deleteCloudProject(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
