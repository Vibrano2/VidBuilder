import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { changePlan, isError } from "@/lib/server/billing";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { plan?: unknown; interval?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await changePlan(auth.store, auth.config, auth.user, body);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
