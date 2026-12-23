import { NextRequest, NextResponse } from "next/server";
import { cloud, jsonError, readJson, UNCONFIGURED } from "@/lib/server/http";
import { SESSION_TTL_MS, sessionCookie, verifyOtp } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  const c = cloud();
  if (!c) return jsonError(503, UNCONFIGURED);
  let body: { email?: unknown; code?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  const result = await verifyOtp(c.store, c.config, body.email, body.code).catch(() => null);
  if (!result) return jsonError(502, "Sign-in failed right now. Try again shortly.");
  if ("error" in result) return jsonError(result.status, result.error);
  const res = NextResponse.json({
    ok: true,
    user: { id: result.user.id, email: result.user.email, role: result.user.role },
  });
  res.headers.set("Set-Cookie", sessionCookie(result.sessionToken, SESSION_TTL_MS / 1000));
  return res;
}
