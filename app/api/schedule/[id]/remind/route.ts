import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError, sendReminder } from "@/lib/server/schedule-services";
import { getMailer } from "@/lib/server/mailer";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await sendReminder(auth.store, getMailer(auth.config), auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result);
}
