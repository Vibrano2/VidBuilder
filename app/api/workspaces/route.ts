import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { createWorkspace, isError, listWorkspaces } from "@/lib/server/workspaces";

/** Team workspaces the signed-in user belongs to (Slice 6). Cloud-only:
 * unconfigured deployments fail closed 503 via requireUser, local mode
 * is unchanged. */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({
    workspaces: await listWorkspaces(auth.store, auth.config, auth.user),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { name?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await createWorkspace(auth.store, auth.config, auth.user, body.name);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ workspace: result }, { status: 201 });
}
