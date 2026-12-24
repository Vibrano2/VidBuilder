import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { createInvite, isError, listInvites } from "@/lib/server/workspaces";
import { getMailer } from "@/lib/server/mailer";

type Ctx = { params: Promise<{ id: string }> };

/** Owner-only: pending invites (emails/roles/expiry — never tokens). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await listInvites(auth.store, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ invites: result });
}

/** Owner-only: create an invite. The accept link (with the single-use
 * token) is returned once for copying; email is sent when configured
 * and the response honestly reports whether it was. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  let body: { email?: unknown; role?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await createInvite(
    auth.store, auth.config, getMailer(auth.config), auth.user,
    id, body.email, body.role, req.nextUrl.origin);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result, { status: 201 });
}
