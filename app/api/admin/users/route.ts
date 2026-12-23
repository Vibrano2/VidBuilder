import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  if (auth.user.role !== "admin") return jsonError(403, "Admin access only.");
  const users = await auth.store.listUsersWithCounts();
  return NextResponse.json({
    users: users.map((u) => ({
      id: u.id, email: u.email, role: u.role, suspended: u.suspended,
      suspendReason: u.suspendReason, createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      projectCount: u.projectCount, exportCount: u.exportCount, storageBytes: u.storageBytes,
    })),
  });
}
