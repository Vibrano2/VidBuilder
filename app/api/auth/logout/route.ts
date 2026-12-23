import { NextRequest, NextResponse } from "next/server";
import { cloud } from "@/lib/server/http";
import { SESSION_COOKIE, logout, sessionCookie } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  const c = cloud();
  if (c) await logout(c.store, req.cookies.get(SESSION_COOKIE)?.value).catch(() => undefined);
  const res = NextResponse.json({ ok: true });
  res.headers.set("Set-Cookie", sessionCookie("", 0));
  return res;
}
