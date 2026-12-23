import { NextResponse } from "next/server";
import { getConfig } from "@/lib/server/config";
import { publicPlans } from "@/lib/server/billing";

/** Public plan catalogue. Prices are placeholders until the owner sets
 * final ones AND a provider is configured (pricingFinal flag). */
export async function GET() {
  return NextResponse.json(publicPlans(getConfig()));
}
