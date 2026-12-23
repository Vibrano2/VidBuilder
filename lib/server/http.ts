import { NextRequest, NextResponse } from "next/server";
import { getConfig, cloudConfigured, type ServerConfig } from "./config";
import { PgStore, getPool } from "./pg-store";
import type { Store, User } from "./store";
import { SESSION_COOKIE, userFromSessionToken } from "./auth";

export const jsonError = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

export const UNCONFIGURED =
  "Cloud accounts are not configured on this deployment yet. The local editor still works without an account.";

/** Returns config+store, or null when DATABASE_URL is unset (fail closed). */
export function cloud(): { config: ServerConfig; store: Store } | null {
  const config = getConfig();
  if (!cloudConfigured(config)) return null;
  return { config, store: new PgStore(getPool(config.databaseUrl!)) };
}

export function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    ""
  );
}

export async function requireUser(
  req: NextRequest,
): Promise<{ config: ServerConfig; store: Store; user: User } | NextResponse> {
  const c = cloud();
  if (!c) return jsonError(503, UNCONFIGURED);
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const user = await userFromSessionToken(c.store, c.config, token).catch(() => null);
  if (!user) return jsonError(401, "Sign in to use cloud features.");
  return { ...c, user };
}

export async function readJson(req: NextRequest, maxBytes = 600 * 1024): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("Request body too large.");
  return text ? JSON.parse(text) : {};
}
