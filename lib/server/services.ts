import { randomUUID } from "node:crypto";
import type { ServerConfig } from "./config";
import { storageConfigured } from "./config";
import type { Store, User } from "./store";
import { validateProjectData } from "./validate";
import { ALLOWED_UPLOAD_TYPES, presignUrl, storageKeyFor } from "./storage";
import { entitlementFor, serializeEntitlement } from "./billing";

export type ServiceError = { status: number; error: string };
const err = (status: number, error: string): ServiceError => ({ status, error });
export const isError = (v: unknown): v is ServiceError =>
  typeof v === "object" && v !== null && "status" in v && "error" in v;

// ---- projects ----
export async function createCloudProject(store: Store, config: ServerConfig, user: User, data: unknown, now = new Date()) {
  const v = validateProjectData(data);
  if ("error" in v) return err(400, v.error);
  const ent = await entitlementFor(store, config, user, now);
  if ((await store.countProjects(user.id)) >= ent.quotas.maxProjects) {
    return err(403, `Cloud project limit reached (${ent.quotas.maxProjects} on the ${config.plans[ent.planId].name} plan). Delete a cloud project, upgrade at /pricing, or keep working locally — existing projects are never deleted.`);
  }
  return store.createProject(user.id, v.title, v.template, v.data, now);
}

export async function updateCloudProject(store: Store, user: User, id: string, data: unknown, now = new Date()) {
  const v = validateProjectData(data);
  if ("error" in v) return err(400, v.error);
  const p = await store.updateProject(user.id, id, v.title, v.template, v.data, now);
  return p ?? err(404, "Cloud project not found.");
}

export async function duplicateCloudProject(store: Store, config: ServerConfig, user: User, id: string, now = new Date()) {
  const src = await store.getProject(user.id, id);
  if (!src) return err(404, "Cloud project not found.");
  const ent = await entitlementFor(store, config, user, now);
  if ((await store.countProjects(user.id)) >= ent.quotas.maxProjects) {
    return err(403, `Cloud project limit reached (${ent.quotas.maxProjects} on the ${config.plans[ent.planId].name} plan). Upgrade at /pricing or delete a cloud project.`);
  }
  const data = structuredClone(src.data) as { title?: string };
  if (typeof data.title === "string") data.title = `${data.title} (copy)`.slice(0, 200);
  return store.createProject(user.id, `${src.title} (copy)`.slice(0, 200), src.template, data, now);
}

// ---- usage / exports ----
export const startOfUtcDay = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export async function usageSummary(store: Store, config: ServerConfig, user: User, now = new Date()) {
  const [projects, exportsToday, storageBytes, scheduledPosts, ent] = await Promise.all([
    store.countProjects(user.id),
    store.countExportsSince(user.id, startOfUtcDay(now)),
    store.storageUsedBytes(user.id),
    store.countActiveScheduledPosts(user.id),
    entitlementFor(store, config, user, now),
  ]);
  return {
    plan: serializeEntitlement(ent),
    planName: config.plans[ent.planId].name,
    projects, maxProjects: ent.quotas.maxProjects,
    exportsToday, maxExportsPerDay: ent.quotas.maxExportsPerDay,
    storageBytes, maxStorageBytes: ent.quotas.maxStorageBytes,
    scheduledPosts, maxScheduledPosts: ent.quotas.maxScheduledPosts,
    bulkQueue: ent.quotas.bulkQueue,
    export1080: ent.quotas.export1080,
    templates: ent.quotas.templates,
    storageConfigured: storageConfigured(config),
  };
}

/**
 * Export quota. Rendering happens in the browser, so completion is
 * client-reported: this is a soft quota for honest clients, documented as
 * such — it is not a security boundary against a modified client.
 */
export async function checkExportQuota(
  store: Store, config: ServerConfig, user: User, now = new Date(), resolution = "",
) {
  const [used, ent] = await Promise.all([
    store.countExportsSince(user.id, startOfUtcDay(now)),
    entitlementFor(store, config, user, now),
  ]);
  const wants1080 = /1080/.test(resolution);
  return {
    allowed: used < ent.quotas.maxExportsPerDay && (!wants1080 || ent.quotas.export1080),
    exportsToday: used,
    maxExportsPerDay: ent.quotas.maxExportsPerDay,
    planId: ent.planId,
    export1080: ent.quotas.export1080,
    reason: used >= ent.quotas.maxExportsPerDay
      ? "daily-limit"
      : wants1080 && !ent.quotas.export1080 ? "1080-requires-paid-plan" : null,
  };
}

export async function recordExport(
  store: Store, config: ServerConfig, user: User,
  projectId: string | null, resolution: string, now = new Date(),
) {
  const quota = await checkExportQuota(store, config, user, now, resolution);
  if (!quota.allowed) {
    return err(403, quota.reason === "1080-requires-paid-plan"
      ? "1080×1920 export is a Creator/Pro feature for signed-in users. Export at 720×1280, upgrade at /pricing, or sign out to export in local mode."
      : `Daily export limit reached (${quota.maxExportsPerDay}/day on the ${config.plans[quota.planId].name} plan). Upgrade at /pricing, try again tomorrow, or sign out to export in local mode.`);
  }
  // Only link to a project the user actually owns.
  const ownedProjectId = projectId && (await store.getProject(user.id, projectId)) ? projectId : null;
  return store.recordExport(user.id, ownedProjectId, "mp4", resolution.slice(0, 32), now);
}

// ---- media ----
export async function presignUpload(
  store: Store, config: ServerConfig, user: User,
  input: { mime?: unknown; sizeBytes?: unknown; projectId?: unknown; source?: unknown; licence?: unknown },
  now = new Date(),
) {
  if (!storageConfigured(config)) {
    return err(503, "Cloud media storage is not configured on this deployment. Media stays in your browser instead.");
  }
  const mime = typeof input.mime === "string" ? input.mime : "";
  const kind = ALLOWED_UPLOAD_TYPES[mime];
  if (!kind) return err(400, `File type ${mime || "(unknown)"} is not allowed for cloud upload.`);
  const sizeBytes = typeof input.sizeBytes === "number" ? Math.floor(input.sizeBytes) : 0;
  if (sizeBytes <= 0 || sizeBytes > config.quotas.maxUploadBytes) {
    return err(400, `File size must be between 1 byte and ${Math.round(config.quotas.maxUploadBytes / 1048576)} MB.`);
  }
  const [used, ent] = await Promise.all([
    store.storageUsedBytes(user.id),
    entitlementFor(store, config, user, now),
  ]);
  if (used + sizeBytes > ent.quotas.maxStorageBytes) {
    return err(403, `Cloud storage limit reached (${Math.round(ent.quotas.maxStorageBytes / 1048576)} MB on the ${config.plans[ent.planId].name} plan). Upgrade at /pricing — existing cloud media is never deleted. Media stays in your browser instead.`);
  }
  const source = input.source === "pexels" ? "pexels" : "upload";
  const licence = (typeof input.licence === "object" && input.licence !== null && !Array.isArray(input.licence))
    ? (input.licence as Record<string, unknown>) : {};
  const projectId = typeof input.projectId === "string" && (await store.getProject(user.id, input.projectId))
    ? input.projectId : null;
  const assetId = randomUUID();
  const key = storageKeyFor(user.id, assetId, mime);
  const asset = await store.createMediaAsset({
    ownerId: user.id, projectId, kind, source,
    storageKey: key, externalUrl: null, mime, sizeBytes, licence,
  }, now);
  const signed = presignUrl(config, "PUT", key, { now });
  if (!signed) return err(503, "Cloud media storage is not configured on this deployment.");
  return { assetId: asset.id, uploadUrl: signed.url, expiresInSec: signed.expiresInSec };
}

export async function presignDownload(store: Store, config: ServerConfig, user: User, assetId: string, now = new Date()) {
  if (!storageConfigured(config)) return err(503, "Cloud media storage is not configured on this deployment.");
  const asset = await store.getMediaAsset(user.id, assetId);
  if (!asset || !asset.storageKey) return err(404, "Media not found.");
  const signed = presignUrl(config, "GET", asset.storageKey, { now });
  if (!signed) return err(503, "Cloud media storage is not configured on this deployment.");
  return { downloadUrl: signed.url, expiresInSec: signed.expiresInSec, mime: asset.mime };
}
