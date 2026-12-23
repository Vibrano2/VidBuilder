import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { adminGrantPlan, isError } from "@/lib/server/billing";

/** Admin plan grant/revoke with required reason (audit-logged). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  if (auth.user.role !== "admin") return jsonError(403, "Admin access only.");
  const { id } = await ctx.params;
  let body: { plan?: unknown; days?: unknown; reason?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await adminGrantPlan(auth.store, auth.user, id, body);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
