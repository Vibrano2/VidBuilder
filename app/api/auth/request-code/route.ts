import { NextRequest, NextResponse } from "next/server";
import { cloud, clientIp, jsonError, readJson, UNCONFIGURED } from "@/lib/server/http";
import { getMailer } from "@/lib/server/mailer";
import { requestOtp } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  const c = cloud();
  if (!c) return jsonError(503, UNCONFIGURED);
  let body: { email?: unknown };
  try { body = (await readJson(req, 4096)) as typeof body; }
  catch { return jsonError(400, "Invalid request."); }
  try {
    const result = await requestOtp(c.store, c.config, getMailer(c.config), body.email, clientIp(req));
    if ("error" in result) return jsonError(result.status, result.error);
    return NextResponse.json({ ok: true, message: "If that email can sign in, a 6-digit code is on its way. It expires in 10 minutes." });
  } catch {
    return jsonError(502, "Could not send the sign-in code right now. Try again shortly.");
  }
}
