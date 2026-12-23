import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, presignUpload } from "@/lib/server/services";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: Record<string, unknown>;
  try { body = (await readJson(req, 16384)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await presignUpload(auth.store, auth.config, auth.user, body);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result, { status: 201 });
}
