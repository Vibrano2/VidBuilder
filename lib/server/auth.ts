import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { ServerConfig } from "./config";
import { betaAllows, isAdminEmail } from "./config";
import type { Mailer } from "./mailer";
import type { Store, User } from "./store";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_PER_EMAIL_HOUR = 5;
export const OTP_MAX_PER_IP_HOUR = 20;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "vb_session";

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export const normalizeEmail = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254 ? e : null;
};

export type AuthError = { status: number; error: string };
const err = (status: number, error: string): AuthError => ({ status, error });

/**
 * Request a sign-in code. Responses never reveal whether an account exists.
 * When the beta allowlist is set, non-listed emails receive the same generic
 * success response but no code is created or sent — the login page explains
 * the invite-only beta up front, so this is not a silent dead end, and it
 * leaks nothing about who is invited.
 */
export async function requestOtp(
  store: Store, config: ServerConfig, mailer: Mailer | null,
  emailRaw: unknown, ip: string, now = new Date(),
): Promise<{ ok: true } | AuthError> {
  const email = normalizeEmail(emailRaw);
  if (!email) return err(400, "Enter a valid email address.");
  if (!mailer) return err(503, "Email sign-in is not configured on this deployment yet. The local editor still works without an account.");

  const since = new Date(now.getTime() - 60 * 60 * 1000);
  const counts = await store.countOtpRequests(email, ip, since);
  if (counts.lastAt && now.getTime() - counts.lastAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    return err(429, "Please wait a minute before requesting another code.");
  }
  if (counts.byEmail >= OTP_MAX_PER_EMAIL_HOUR || counts.byIp >= OTP_MAX_PER_IP_HOUR) {
    return err(429, "Too many code requests. Try again in an hour.");
  }
  await store.recordOtpRequest(email, ip, now);

  if (!betaAllows(config, email)) return { ok: true }; // invite-only: generic response, no code
  const existing = await store.getUserByEmail(email);
  if (existing?.suspended) return { ok: true }; // generic response, no code

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await store.createOtp(email, sha256(`${email}:${code}`), "login", new Date(now.getTime() + OTP_TTL_MS), now);
  await mailer.sendOtp(email, code);
  return { ok: true };
}

export async function verifyOtp(
  store: Store, config: ServerConfig,
  emailRaw: unknown, codeRaw: unknown, now = new Date(),
): Promise<{ user: User; sessionToken: string } | AuthError> {
  const email = normalizeEmail(emailRaw);
  const code = typeof codeRaw === "string" ? codeRaw.trim() : "";
  if (!email || !/^\d{6}$/.test(code)) return err(400, "Enter the 6-digit code from your email.");
  if (!betaAllows(config, email)) return err(403, "VidBuilder accounts are invite-only during the beta.");

  const otp = await store.latestOtp(email, "login");
  const generic = err(401, "That code is invalid or has expired. Request a new one.");
  if (!otp || otp.consumedAt || otp.expiresAt <= now || otp.attempts >= OTP_MAX_ATTEMPTS) return generic;

  const expected = Buffer.from(otp.codeHash, "hex");
  const actual = Buffer.from(sha256(`${email}:${code}`), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    await store.incrementOtpAttempts(otp.id);
    return generic;
  }
  await store.consumeOtp(otp.id, now);

  let user = await store.getUserByEmail(email);
  if (!user) {
    user = await store.createUser(email, isAdminEmail(config, email) ? "admin" : "user");
  } else if (isAdminEmail(config, email) && user.role !== "admin") {
    user = { ...user, role: "admin" }; // ADMIN_EMAILS is the source of truth for admin access
  }
  if (user.suspended) return err(403, "This account has been suspended. Contact the VidBuilder team if you think this is a mistake.");

  const sessionToken = randomBytes(32).toString("base64url");
  await store.createSession(user.id, sha256(sessionToken), new Date(now.getTime() + SESSION_TTL_MS), now);
  await store.touchLogin(user.id, now);
  return { user, sessionToken };
}

export async function userFromSessionToken(
  store: Store, config: ServerConfig, token: string | undefined, now = new Date(),
): Promise<User | null> {
  if (!token) return null;
  const session = await store.getSessionByTokenHash(sha256(token));
  if (!session || session.expiresAt <= now) return null;
  const user = await store.getUserById(session.userId);
  if (!user || user.suspended) return null;
  return isAdminEmail(config, user.email) ? { ...user, role: "admin" } : user;
}

export async function logout(store: Store, token: string | undefined): Promise<void> {
  if (token) await store.deleteSessionByTokenHash(sha256(token));
}

export function sessionCookie(token: string, maxAgeSec: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}
