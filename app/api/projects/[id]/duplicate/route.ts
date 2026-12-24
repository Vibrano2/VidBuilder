import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { duplicateCloudProject, isError } from "@/lib/server/services";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await duplicateCloudProject(auth.store, auth.config, auth.user, id);
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({
    project: {
      id: result.id, title: result.title, template: result.template, workspaceId: result.workspaceId,
      createdAt: result.createdAt.toISOString(), updatedAt: result.updatedAt.toISOString(),
    },
  }, { status: 201 });
}
