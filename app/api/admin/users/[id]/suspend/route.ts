import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  if (auth.user.role !== "admin") return jsonError(403, "Admin access only.");
  const { id } = await ctx.params;
  if (id === auth.user.id) return jsonError(400, "You cannot suspend your own account.");
  let body: { suspended?: unknown; reason?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const target = await auth.store.getUserById(id);
  if (!target) return jsonError(404, "User not found.");
  const suspended = body.suspended === true;
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : null;
  if (suspended && !reason) return jsonError(400, "A reason is required to suspend an account.");
  await auth.store.setSuspended(id, suspended, reason);
  if (suspended) await auth.store.deleteUserSessions(id);
  return NextResponse.json({ ok: true, suspended });
}
