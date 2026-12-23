import { NextResponse } from "next/server";
import { getConfig } from "@/lib/server/config";
import { publicPlans } from "@/lib/server/billing";

/** Public plan catalogue. Prices are final; paymentsOpen is false until
 * a payment provider is configured, so purchase CTAs stay disabled. */
export async function GET() {
  return NextResponse.json(publicPlans(getConfig()));
}
