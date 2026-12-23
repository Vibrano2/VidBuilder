import { NextRequest, NextResponse } from "next/server";
import { cloud } from "@/lib/server/http";
import { getConfig } from "@/lib/server/config";
import { youtubeStatus } from "@/lib/server/youtube";
import { SESSION_COOKIE, userFromSessionToken } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const status = youtubeStatus(getConfig());
  if (!status.configured) {
    return NextResponse.json({ configured: false, connected: false, reason: status.reason });
  }
  const c = cloud();
  if (!c) return NextResponse.json({ configured: false, connected: false, reason: status.reason });
  const user = await userFromSessionToken(c.store, c.config, req.cookies.get(SESSION_COOKIE)?.value).catch(() => null);
  if (!user) return NextResponse.json({ configured: true, connected: false, signedIn: false });
  const conn = await c.store.getYoutubeConnection(user.id);
  return NextResponse.json({
    configured: true,
    signedIn: true,
    connected: Boolean(conn),
    channelId: conn?.channelId ?? null,
    channelTitle: conn?.channelTitle ?? null,
  });
}
