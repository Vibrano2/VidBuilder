import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, updateCloudProject } from "@/lib/server/services";

type Ctx = { params: Promise<{ id: string }> };
const summary = (p: { id: string; title: string; template: string; createdAt: Date; updatedAt: Date }) => ({
  id: p.id, title: p.title, template: p.template,
  createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
});

export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const project = await auth.store.getProject(auth.user.id, id);
  if (!project) return jsonError(404, "Cloud project not found.");
  return NextResponse.json({ project: { ...summary(project), data: project.data } });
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
  const deleted = await auth.store.deleteProject(auth.user.id, id);
  if (!deleted) return jsonError(404, "Cloud project not found.");
  return NextResponse.json({ ok: true });
}
