import { NextRequest, NextResponse } from "next/server";
import { cloud } from "@/lib/server/http";
import { SESSION_COOKIE, userFromSessionToken } from "@/lib/server/auth";
import { billingConfigured, emailConfigured, paystackConfigured, storageConfigured, stripeConfigured } from "@/lib/server/config";

/** Session + deployment capability probe for the UI. Never errors:
 * unconfigured/signed-out is a normal state (local mode). */
export async function GET(req: NextRequest) {
  const c = cloud();
  if (!c) {
    return NextResponse.json({ user: null, cloudConfigured: false, emailConfigured: false, storageConfigured: false, inviteOnly: false, billingConfigured: false, paystackConfigured: false, stripeConfigured: false });
  }
  const user = await userFromSessionToken(c.store, c.config, req.cookies.get(SESSION_COOKIE)?.value).catch(() => null);
  return NextResponse.json({
    user: user ? { id: user.id, email: user.email, role: user.role } : null,
    cloudConfigured: true,
    emailConfigured: emailConfigured(c.config),
    storageConfigured: storageConfigured(c.config),
    inviteOnly: c.config.betaAllowlist.length > 0,
    billingConfigured: billingConfigured(c.config),
    paystackConfigured: paystackConfigured(c.config),
    stripeConfigured: stripeConfigured(c.config),
  });
}
