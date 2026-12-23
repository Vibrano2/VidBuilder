import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { buildAuthUrl, youtubeStatus } from "@/lib/server/youtube";
import { sha256 } from "@/lib/server/auth";

export const OAUTH_STATE_COOKIE = "vb_yt_state";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) {
    // Send signed-out users to login, then back to the schedule page.
    if (auth.status === 401) {
      return NextResponse.redirect(new URL("/login?next=/schedule", req.url));
    }
    return auth;
  }
  const status = youtubeStatus(auth.config);
  if (!status.configured) return jsonError(503, status.reason!);
  const state = randomBytes(24).toString("base64url");
  const url = buildAuthUrl(auth.config, state);
  if (!url) return jsonError(503, status.reason!);
  const res = NextResponse.redirect(url);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.headers.set("Set-Cookie",
    `${OAUTH_STATE_COOKIE}=${sha256(state)}; Path=/api/youtube; HttpOnly; SameSite=Lax; Max-Age=600${secure}`);
  return res;
}
