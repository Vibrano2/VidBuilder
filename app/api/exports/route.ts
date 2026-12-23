import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import { isError, recordExport } from "@/lib/server/services";

/** Client reports a completed in-browser export (soft quota — see services.ts). */
export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { projectId?: unknown; resolution?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await recordExport(
    auth.store, auth.config, auth.user,
    typeof body.projectId === "string" ? body.projectId : null,
    typeof body.resolution === "string" ? body.resolution : "",
  );
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ ok: true, exportId: result.id }, { status: 201 });
}
