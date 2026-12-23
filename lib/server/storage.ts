import { createHash, createHmac } from "node:crypto";
import type { ServerConfig } from "./config";
import { storageConfigured } from "./config";

/**
 * S3-compatible presigned URLs (works with Cloudflare R2 / S3 / MinIO),
 * hand-rolled AWS SigV4 query signing — avoids the multi-MB AWS SDK for
 * two operations. Path-style addressing: {endpoint}/{bucket}/{key}.
 */
export interface Presigned { url: string; expiresInSec: number }

const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();
const sha256hex = (data: string) => createHash("sha256").update(data).digest("hex");

export function presignUrl(
  config: ServerConfig,
  method: "PUT" | "GET",
  key: string,
  opts: { expiresInSec?: number; contentType?: string; now?: Date } = {},
): Presigned | null {
  if (!storageConfigured(config)) return null;
  const { endpoint, bucket, accessKeyId, secretAccessKey, region } = config.storage;
  const expiresInSec = opts.expiresInSec ?? 900;
  const now = opts.now ?? new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = new URL(endpoint!).host;
  const canonicalUri = `/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  const credential = `${accessKeyId}/${dateStamp}/${region}/s3/aws4_request`;

  const params = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": credential,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresInSec),
    "X-Amz-SignedHeaders": "host",
  });
  const canonicalQuery = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const canonicalRequest = [method, canonicalUri, canonicalQuery, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const base = endpoint!.replace(/\/$/, "");
  return { url: `${base}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`, expiresInSec };
}

export const ALLOWED_UPLOAD_TYPES: Record<string, "image" | "video" | "audio"> = {
  "image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/gif": "image",
  "video/mp4": "video", "video/webm": "video", "video/quicktime": "video",
  "audio/mpeg": "audio", "audio/wav": "audio", "audio/x-wav": "audio",
  "audio/mp4": "audio", "audio/ogg": "audio", "audio/webm": "audio",
};

export function storageKeyFor(ownerId: string, assetId: string, mime: string): string {
  const ext = mime.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
  return `users/${ownerId}/${assetId}.${ext}`;
}
