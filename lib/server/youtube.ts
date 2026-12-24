import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { ServerConfig } from "./config";
import { youtubeConfigured } from "./config";
import type { Store, User } from "./store";
import type { ServiceError } from "./services";

/** Optional YouTube direct upload (Phase 4). Fail-closed: needs Google
 * OAuth client + redirect URI + TOKEN_ENCRYPTION_KEY + database. Tokens are
 * AES-256-GCM encrypted at rest and never logged. Caveat (check at setup):
 * Google may restrict uploads from unverified API projects to private
 * videos, and uploads consume YouTube Data API quota units — a scheduled
 * publishAt only takes effect after a real upload succeeds. */

const err = (status: number, error: string): ServiceError => ({ status, error });
export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
export const YOUTUBE_MAX_UPLOAD_BYTES = 128 * 1024 * 1024;

export function youtubeStatus(config: ServerConfig) {
  return {
    configured: youtubeConfigured(config),
    reason: youtubeConfigured(config)
      ? null
      : "YouTube upload is not configured on this deployment (needs Google OAuth client, redirect URI, token encryption key, and the cloud database). Scheduling planner, packs, and WoopSocial handoff work without it.",
  };
}

// ---- token encryption (AES-256-GCM, key = 32 bytes base64 or hex) ----
function encryptionKey(config: ServerConfig): Buffer | null {
  const raw = config.youtube.tokenEncryptionKey;
  if (!raw) return null;
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

export function encryptToken(config: ServerConfig, plaintext: string): string | null {
  const key = encryptionKey(config);
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptToken(config: ServerConfig, stored: string): string | null {
  const key = encryptionKey(config);
  if (!key) return null;
  const [v, iv, tag, data] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch { return null; }
}

// ---- OAuth ----
export function buildAuthUrl(config: ServerConfig, state: string): string | null {
  if (!youtubeConfigured(config)) return null;
  const params = new URLSearchParams({
    client_id: config.youtube.clientId!,
    redirect_uri: config.youtube.redirectUri!,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type FetchFn = typeof fetch;

async function tokenRequest(config: ServerConfig, body: Record<string, string>, fetchFn: FetchFn) {
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.youtube.clientId!,
      client_secret: config.youtube.clientSecret!,
      ...body,
    }).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof data.access_token !== "string") {
    return err(res.status === 400 || res.status === 401 ? 400 : 502,
      "Google rejected the YouTube authorization. Reconnect your channel and try again.");
  }
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : null,
    expiresInSec: typeof data.expires_in === "number" ? data.expires_in : 3600,
  };
}

export async function exchangeCode(
  store: Store, config: ServerConfig, user: User, code: string,
  fetchFn: FetchFn = fetch, now = new Date(),
) {
  if (!youtubeConfigured(config)) return err(503, youtubeStatus(config).reason!);
  const tokens = await tokenRequest(config, {
    code, grant_type: "authorization_code", redirect_uri: config.youtube.redirectUri!,
  }, fetchFn);
  if ("status" in tokens) return tokens;
  const accessEnc = encryptToken(config, tokens.accessToken);
  const refreshEnc = tokens.refreshToken ? encryptToken(config, tokens.refreshToken) : null;
  if (!accessEnc || (tokens.refreshToken && !refreshEnc)) {
    return err(503, "Token encryption key is invalid (needs 32 bytes, base64 or hex). Nothing was stored.");
  }
  // Best-effort channel identity; connection still saves without it.
  let channelId: string | null = null;
  let channelTitle: string | null = null;
  try {
    const res = await fetchFn("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { items?: { id?: string; snippet?: { title?: string } }[] };
      channelId = data.items?.[0]?.id ?? null;
      channelTitle = data.items?.[0]?.snippet?.title ?? null;
    }
  } catch { /* identity is optional */ }
  const existing = await store.getYoutubeConnection(user.id);
  const conn = await store.upsertYoutubeConnection({
    userId: user.id, channelId, channelTitle,
    accessTokenEnc: accessEnc,
    refreshTokenEnc: refreshEnc ?? existing?.refreshTokenEnc ?? null,
    tokenExpiresAt: new Date(now.getTime() + tokens.expiresInSec * 1000),
  }, now);
  return { connected: true as const, channelId: conn.channelId, channelTitle: conn.channelTitle };
}

async function freshAccessToken(
  store: Store, config: ServerConfig, user: User, fetchFn: FetchFn, now: Date,
): Promise<string | ServiceError> {
  const conn = await store.getYoutubeConnection(user.id);
  if (!conn) return err(400, "No YouTube channel connected. Connect your channel first.");
  if (conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() > now.getTime() + 60e3) {
    const token = decryptToken(config, conn.accessTokenEnc);
    if (token) return token;
    return err(503, "Stored YouTube token could not be decrypted (encryption key changed?). Disconnect and reconnect.");
  }
  const refresh = conn.refreshTokenEnc ? decryptToken(config, conn.refreshTokenEnc) : null;
  if (!refresh) return err(400, "YouTube connection expired and cannot refresh. Reconnect your channel.");
  const tokens = await tokenRequest(config, { grant_type: "refresh_token", refresh_token: refresh }, fetchFn);
  if ("status" in tokens) return tokens;
  const accessEnc = encryptToken(config, tokens.accessToken);
  if (!accessEnc) return err(503, "Token encryption key is invalid. Nothing was stored.");
  await store.upsertYoutubeConnection({
    ...conn, accessTokenEnc: accessEnc,
    tokenExpiresAt: new Date(now.getTime() + tokens.expiresInSec * 1000),
  }, now);
  return tokens.accessToken;
}

export interface YoutubeUploadInput {
  title: string;
  description: string;
  tags: string[];
  privacy: "private" | "unlisted" | "public";
  /** ISO instant; only honoured by YouTube when privacy is private. */
  publishAt?: string | null;
  mime: string;
  bytes: Uint8Array;
}

/** Resumable upload: initiate session, then PUT the file bytes. */
export async function uploadToYoutube(
  store: Store, config: ServerConfig, user: User, input: YoutubeUploadInput,
  fetchFn: FetchFn = fetch, now = new Date(),
) {
  if (!youtubeConfigured(config)) return err(503, youtubeStatus(config).reason!);
  if (!input.title.trim() || input.title.length > 100) return err(400, "YouTube title is required (100 characters max).");
  if (input.bytes.length === 0) return err(400, "Choose the exported MP4 file to upload.");
  if (input.bytes.length > YOUTUBE_MAX_UPLOAD_BYTES) {
    return err(400, `File is over ${YOUTUBE_MAX_UPLOAD_BYTES / 1048576} MB — export at the 720 tier or upload manually in YouTube Studio.`);
  }
  if (input.publishAt && new Date(input.publishAt).getTime() <= now.getTime()) {
    return err(400, "Scheduled publish time must be in the future.");
  }
  const token = await freshAccessToken(store, config, user, fetchFn, now);
  if (typeof token !== "string") return token;

  const scheduled = Boolean(input.publishAt);
  const metadata = {
    snippet: {
      title: input.title.slice(0, 100),
      description: input.description.slice(0, 5000),
      tags: input.tags.slice(0, 30),
      categoryId: "22",
    },
    status: {
      // publishAt requires private until the scheduled moment.
      privacyStatus: scheduled ? "private" : input.privacy,
      ...(scheduled ? { publishAt: new Date(input.publishAt!).toISOString() } : {}),
      selfDeclaredMadeForKids: false,
    },
  };
  const init = await fetchFn(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Upload-Content-Type": input.mime || "video/mp4",
        "X-Upload-Content-Length": String(input.bytes.length),
      },
      body: JSON.stringify(metadata),
    },
  );
  const sessionUrl = init.headers.get("location");
  if (!init.ok || !sessionUrl) {
    return err(init.status === 401 || init.status === 403 ? 403 : 502,
      init.status === 403
        ? "YouTube refused the upload (quota, permissions, or unverified-app restriction). Check your Google Cloud project and channel, or upload manually in YouTube Studio."
        : "Could not start the YouTube upload. Try again, or upload manually in YouTube Studio.");
  }
  const put = await fetchFn(sessionUrl, {
    method: "PUT",
    headers: {
      "Content-Type": input.mime || "video/mp4",
      "Content-Length": String(input.bytes.length),
      "Content-Range": `bytes 0-${input.bytes.length - 1}/${input.bytes.length}`,
    },
    body: input.bytes as BodyInit,
  });
  const data = (await put.json().catch(() => ({}))) as { id?: string };
  if (!put.ok || !data.id) {
    return err(502, "YouTube upload did not complete. The video was not published — retry or upload manually in YouTube Studio.");
  }
  return {
    videoId: data.id,
    url: `https://www.youtube.com/shorts/${data.id}`,
    scheduled,
    privacy: metadata.status.privacyStatus,
  };
}
