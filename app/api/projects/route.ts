import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { createCloudProject, isError, listCloudProjects } from "@/lib/server/services";

const summary = (p: { id: string; title: string; template: string; workspaceId: string | null; createdAt: Date; updatedAt: Date }) => ({
  id: p.id, title: p.title, template: p.template, workspaceId: p.workspaceId,
  createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
});

/** Personal projects by default; ?workspaceId= lists that workspace's
 * shared projects (members only, viewer read-only enforced on writes). */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const result = await listCloudProjects(
    auth.store, auth.user, req.nextUrl.searchParams.get("workspaceId") ?? undefined);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ projects: result.map(summary) });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { data?: unknown; workspaceId?: unknown };
  try { body = (await readJson(req)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const result = await createCloudProject(
    auth.store, auth.config, auth.user, body.data, new Date(), body.workspaceId);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ project: { ...summary(result), data: result.data } }, { status: 201 });
}
