import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { exchangeCode } from "@/lib/server/youtube";
import { isError } from "@/lib/server/services";
import { sha256 } from "@/lib/server/auth";
import { OAUTH_STATE_COOKIE } from "../connect/route";

export async function GET(req: NextRequest) {
  const back = (params: string) => NextResponse.redirect(new URL(`/schedule?${params}`, req.url));
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return back("youtube=error&message=Sign+in+first");
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expected = req.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!code || !state || !expected || sha256(state) !== expected) {
    return back("youtube=error&message=Authorization+state+mismatch.+Try+connecting+again.");
  }
  const result = await exchangeCode(auth.store, auth.config, auth.user, code);
  if (isError(result)) return back(`youtube=error&message=${encodeURIComponent(result.error)}`);
  const res = back("youtube=connected");
  res.headers.set("Set-Cookie", `${OAUTH_STATE_COOKIE}=; Path=/api/youtube; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res;
}
