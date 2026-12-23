import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  await auth.store.deleteYoutubeConnection(auth.user.id);
  return NextResponse.json({ ok: true, connected: false });
}
