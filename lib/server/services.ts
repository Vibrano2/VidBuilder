import { randomUUID } from "node:crypto";
import type { ServerConfig } from "./config";
import { storageConfigured } from "./config";
import type { Store, User } from "./store";
import { validateProjectData } from "./validate";
import { isFullQualityResolution } from "@/lib/editor/logic";
import { ALLOWED_UPLOAD_TYPES, presignUrl, storageKeyFor } from "./storage";
import { entitlementFor, serializeEntitlement } from "./billing";
import {
  authorizeRow, requireWrite, resolveScope, scopeEntitlement, type Scope,
} from "./workspaces";

export type ServiceError = { status: number; error: string };
const err = (status: number, error: string): ServiceError => ({ status, error });
export const isError = (v: unknown): v is ServiceError =>
  typeof v === "object" && v !== null && "status" in v && "error" in v;

// ---- projects ----
// Personal scope (workspaceId null/omitted) is the original owner-only
// behaviour. Workspace scope is role-checked (viewer read-only, editor
// CRUD) and quota'd against the workspace owner's plan, counted within
// the workspace. Item operations resolve the row's scope first and
// authorize against it — a client-supplied workspaceId never grants
// access by itself, and rows cannot move between scopes.

const projectLimitError = (scope: Scope, max: number, planName: string) =>
  err(403, scope.kind === "workspace"
    ? `Workspace project limit reached (${max} on the workspace owner's ${planName} plan). Delete a workspace project or the owner can upgrade at /pricing — existing projects are never deleted.`
    : `Cloud project limit reached (${max} on the ${planName} plan). Delete a cloud project, upgrade at /pricing, or keep working locally — existing projects are never deleted.`);

export async function listCloudProjects(
  store: Store, user: User, workspaceId?: unknown,
) {
  const scope = await resolveScope(store, user, workspaceId);
  if (isError(scope)) return scope;
  return scope.kind === "workspace"
    ? store.listWorkspaceProjects(scope.workspace.id)
    : store.listProjects(user.id);
}

export async function getCloudProject(store: Store, user: User, id: string) {
  const row = await store.getProjectById(id);
  if (!row) return err(404, "Cloud project not found.");
  const scope = await authorizeRow(store, user, row, false, "this project");
  if (isError(scope)) return err(404, "Cloud project not found.");
  return row;
}

export async function createCloudProject(
  store: Store, config: ServerConfig, user: User, data: unknown,
  now = new Date(), workspaceId?: unknown,
) {
  const v = validateProjectData(data);
  if ("error" in v) return err(400, v.error);
  const scope = await resolveScope(store, user, workspaceId);
  if (isError(scope)) return scope;
  const writeErr = requireWrite(scope, "creating projects in this workspace");
  if (writeErr) return writeErr;
  const { ent } = await scopeEntitlement(store, config, user, scope, now);
  const count = scope.kind === "workspace"
    ? await store.countWorkspaceProjects(scope.workspace.id)
    : await store.countProjects(user.id);
  if (count >= ent.quotas.maxProjects) {
    return projectLimitError(scope, ent.quotas.maxProjects, config.plans[ent.planId].name);
  }
  return store.createProject(
    user.id, v.title, v.template, v.data, now,
    scope.kind === "workspace" ? scope.workspace.id : null);
}

export async function updateCloudProject(
  store: Store, user: User, id: string, data: unknown, now = new Date(),
) {
  const v = validateProjectData(data);
  if ("error" in v) return err(400, v.error);
  const row = await store.getProjectById(id);
  if (!row) return err(404, "Cloud project not found.");
  const scope = await authorizeRow(store, user, row, true, "editing this project");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Cloud project not found.");
  }
  const p = row.workspaceId
    ? await store.updateWorkspaceProject(row.workspaceId, id, v.title, v.template, v.data, now)
    : await store.updateProject(user.id, id, v.title, v.template, v.data, now);
  return p ?? err(404, "Cloud project not found.");
}

export async function deleteCloudProject(store: Store, user: User, id: string) {
  const row = await store.getProjectById(id);
  if (!row) return err(404, "Cloud project not found.");
  const scope = await authorizeRow(store, user, row, true, "deleting this project");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Cloud project not found.");
  }
  const deleted = row.workspaceId
    ? await store.deleteWorkspaceProject(row.workspaceId, id)
    : await store.deleteProject(user.id, id);
  return deleted ? { ok: true as const } : err(404, "Cloud project not found.");
}

export async function duplicateCloudProject(
  store: Store, config: ServerConfig, user: User, id: string, now = new Date(),
) {
  const src = await store.getProjectById(id);
  if (!src) return err(404, "Cloud project not found.");
  const scope = await authorizeRow(store, user, src, true, "duplicating this project");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Cloud project not found.");
  }
  const { ent } = await scopeEntitlement(store, config, user, scope, now);
  const count = src.workspaceId
    ? await store.countWorkspaceProjects(src.workspaceId)
    : await store.countProjects(user.id);
  if (count >= ent.quotas.maxProjects) {
    return projectLimitError(scope, ent.quotas.maxProjects, config.plans[ent.planId].name);
  }
  const data = structuredClone(src.data) as { title?: string };
  if (typeof data.title === "string") data.title = `${data.title} (copy)`.slice(0, 200);
  // The copy stays in the same scope as the original.
  return store.createProject(
    user.id, `${src.title} (copy)`.slice(0, 200), src.template, data, now, src.workspaceId);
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
    maxWorkspaceSeats: ent.quotas.maxWorkspaceSeats,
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
  // 1080 tier = short side >= 1080 at any aspect ratio (1080×1920,
  // 1080×1080, 1920×1080); 1280×720 stays the free 720 tier.
  const wants1080 = isFullQualityResolution(resolution);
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
      ? "1080-tier export (1080×1920, 1080×1080 or 1920×1080) is a Creator/Pro feature for signed-in users. Export at the 720 tier, upgrade at /pricing, or sign out to export in local mode."
      : `Daily export limit reached (${quota.maxExportsPerDay}/day on the ${config.plans[quota.planId].name} plan). Upgrade at /pricing, try again tomorrow, or sign out to export in local mode.`);
  }
  // Only link to a project the user can actually access (own personal
  // project, or a workspace project they are a member of). Exports and
  // their quota stay personal to the exporter either way.
  let ownedProjectId: string | null = null;
  if (projectId) {
    const row = await store.getProjectById(projectId);
    if (row && !isError(await authorizeRow(store, user, row, false))) {
      ownedProjectId = projectId;
    }
  }
  return store.recordExport(user.id, ownedProjectId, "mp4", resolution.slice(0, 32), now);
}

// ---- media ----
// Same scoping as projects: personal uploads count against the user's
// plan; workspace uploads (editor+) count against the workspace
// owner's plan, within the workspace, and any member can download them
// (viewer included — read access). Storage keys stay under the
// uploader's prefix; authorization is by row scope, not key shape.

export async function presignUpload(
  store: Store, config: ServerConfig, user: User,
  input: { mime?: unknown; sizeBytes?: unknown; projectId?: unknown; source?: unknown; licence?: unknown; workspaceId?: unknown },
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
  const scope = await resolveScope(store, user, input.workspaceId);
  if (isError(scope)) return scope;
  const writeErr = requireWrite(scope, "uploading media to this workspace");
  if (writeErr) return writeErr;
  const { ent } = await scopeEntitlement(store, config, user, scope, now);
  const used = scope.kind === "workspace"
    ? await store.workspaceStorageUsedBytes(scope.workspace.id)
    : await store.storageUsedBytes(user.id);
  if (used + sizeBytes > ent.quotas.maxStorageBytes) {
    return err(403, scope.kind === "workspace"
      ? `Workspace storage limit reached (${Math.round(ent.quotas.maxStorageBytes / 1048576)} MB on the workspace owner's ${config.plans[ent.planId].name} plan). The owner can upgrade at /pricing — existing cloud media is never deleted. Media stays in your browser instead.`
      : `Cloud storage limit reached (${Math.round(ent.quotas.maxStorageBytes / 1048576)} MB on the ${config.plans[ent.planId].name} plan). Upgrade at /pricing — existing cloud media is never deleted. Media stays in your browser instead.`);
  }
  const source = input.source === "pexels" ? "pexels" : "upload";
  const licence = (typeof input.licence === "object" && input.licence !== null && !Array.isArray(input.licence))
    ? (input.licence as Record<string, unknown>) : {};
  // Project link only within the same scope (no cross-scope references).
  let projectId: string | null = null;
  if (typeof input.projectId === "string") {
    projectId = scope.kind === "workspace"
      ? ((await store.getWorkspaceProject(scope.workspace.id, input.projectId)) ? input.projectId : null)
      : ((await store.getProject(user.id, input.projectId)) ? input.projectId : null);
  }
  const assetId = randomUUID();
  const key = storageKeyFor(user.id, assetId, mime);
  const asset = await store.createMediaAsset({
    ownerId: user.id,
    workspaceId: scope.kind === "workspace" ? scope.workspace.id : null,
    projectId, kind, source,
    storageKey: key, externalUrl: null, mime, sizeBytes, licence,
  }, now);
  const signed = presignUrl(config, "PUT", key, { now });
  if (!signed) return err(503, "Cloud media storage is not configured on this deployment.");
  return { assetId: asset.id, uploadUrl: signed.url, expiresInSec: signed.expiresInSec };
}

export async function presignDownload(store: Store, config: ServerConfig, user: User, assetId: string, now = new Date()) {
  if (!storageConfigured(config)) return err(503, "Cloud media storage is not configured on this deployment.");
  const asset = await store.getMediaAssetById(assetId);
  if (!asset || !asset.storageKey) return err(404, "Media not found.");
  const scope = await authorizeRow(store, user, asset, false, "this media");
  if (isError(scope)) return err(404, "Media not found.");
  const signed = presignUrl(config, "GET", asset.storageKey, { now });
  if (!signed) return err(503, "Cloud media storage is not configured on this deployment.");
  return { downloadUrl: signed.url, expiresInSec: signed.expiresInSec, mime: asset.mime };
}
