import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { acceptInvite, isError, previewInvite } from "@/lib/server/workspaces";

/** Invite accept flow. Signed-in only: the invite is bound to one email
 * and accepting requires signing in with that exact address. */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const result = await previewInvite(
    auth.store, auth.user, req.nextUrl.searchParams.get("token"));
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ invite: result });
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { token?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await acceptInvite(auth.store, auth.config, auth.user, body.token);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ workspace: result });
}
