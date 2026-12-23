import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { createCloudProject, isError } from "@/lib/server/services";

const summary = (p: { id: string; title: string; template: string; createdAt: Date; updatedAt: Date }) => ({
  id: p.id, title: p.title, template: p.template,
  createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
});

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const projects = await auth.store.listProjects(auth.user.id);
  return NextResponse.json({ projects: projects.map(summary) });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { data?: unknown };
  try { body = (await readJson(req)) as typeof body; }
  catch { return jsonError(400, "Invalid or oversized request body."); }
  const result = await createCloudProject(auth.store, auth.config, auth.user, body.data);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ project: { ...summary(result), data: result.data } }, { status: 201 });
}
