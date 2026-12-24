import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJson, requireUser } from "@/lib/server/http";
import {
  isOnboardingError,
  storedOnboardingState,
  syncOnboardingState,
} from "@/lib/server/onboarding";

/**
 * Per-account onboarding (first-run guide) state. Signed-out progress
 * lives in localStorage only; this route is how it syncs to the account
 * on sign-in and follows the user across devices. Unconfigured cloud
 * fails closed with 503 (requireUser) and local mode is unaffected.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ state: storedOnboardingState(auth.user) });
}

export async function PUT(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let body: { state?: unknown; replay?: unknown };
  try {
    body = (await readJson(req, 16 * 1024)) as typeof body;
  } catch {
    return jsonError(400, "Invalid or oversized request body.");
  }
  const result = await syncOnboardingState(auth.store, auth.user, body.state, {
    replay: body.replay,
  });
  if (isOnboardingError(result)) return jsonError(result.status, result.error);
  return NextResponse.json({ state: result });
}
