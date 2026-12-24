import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import {
  adminAnalytics, analyticsCsv, analyticsCsvFilename, parseAnalyticsPeriod,
} from "@/lib/server/analytics";
import { isError } from "@/lib/server/services";

/**
 * GET /api/admin/analytics?period=7d|30d|90d|all[&format=csv]
 * Admin-only (ADMIN_EMAILS role via auth). Unconfigured database
 * fails closed 503 through requireUser, like every cloud route.
 * Aggregates only — no per-user rows, no third-party analytics.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const period = parseAnalyticsPeriod(req.nextUrl.searchParams.get("period"));
  if (!period) {
    return jsonError(400, "Period must be one of 7d, 30d, 90d, all.");
  }
  const format = req.nextUrl.searchParams.get("format");
  if (format !== null && format !== "csv" && format !== "json") {
    return jsonError(400, "Format must be json or csv.");
  }
  const report = await adminAnalytics(auth.store, auth.config, auth.user, period);
  if (isError(report)) return jsonError(report.status, report.error);
  if (format === "csv") {
    return new NextResponse(analyticsCsv(report), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          `attachment; filename="${analyticsCsvFilename(report)}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
}
