import {
  canTransition, findConflicts, formatInTz, planBulk, validatePostInput,
  PLATFORM_LABEL, type ConflictMode, type ScheduledPost, type ScheduledPostInput,
} from "@/lib/schedule/logic";
import type { ScheduledPostRow, Store, User } from "./store";
import type { Mailer } from "./mailer";
import { isError, type ServiceError } from "./services";
import type { ServerConfig } from "./config";
import {
  authorizeRow, requireWrite, resolveScope, scopeEntitlement, type Scope,
} from "./workspaces";

export { isError };
const err = (status: number, error: string): ServiceError => ({ status, error });

/**
 * Scheduling planner services. Personal scope (workspaceId omitted) is
 * the original owner-only queue. Workspace scope (Slice 6) shares the
 * queue with the team: viewer read-only, editor CRUD, quotas/bulk gate
 * from the workspace owner's plan counted within the workspace.
 * Conflicts are checked within the same scope only. Item operations
 * resolve the row's scope and authorize against it; rows never move
 * between scopes.
 */

export function serializePost(row: ScheduledPostRow): ScheduledPost {
  return {
    id: row.id, projectId: row.projectId, localProjectId: row.localProjectId,
    projectTitle: row.projectTitle, platform: row.platform,
    scheduledAt: row.scheduledAt.toISOString(), timezone: row.timezone,
    status: row.status, title: row.title, caption: row.caption,
    hashtags: row.hashtags, notes: row.notes, postedUrl: row.postedUrl,
    workspaceId: row.workspaceId,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const strOrNull = (v: unknown, max: number) => {
  const s = str(v, max).trim();
  return s ? s : null;
};

const scopeWorkspaceId = (scope: Scope) =>
  scope.kind === "workspace" ? scope.workspace.id : null;

async function listScopePosts(store: Store, user: User, scope: Scope) {
  return scope.kind === "workspace"
    ? store.listWorkspaceScheduledPosts(scope.workspace.id)
    : store.listScheduledPosts(user.id);
}

async function countActiveScopePosts(store: Store, user: User, scope: Scope) {
  return scope.kind === "workspace"
    ? store.countActiveWorkspaceScheduledPosts(scope.workspace.id)
    : store.countActiveScheduledPosts(user.id);
}

export async function listScheduledPosts(
  store: Store, user: User, workspaceId?: unknown,
) {
  const scope = await resolveScope(store, user, workspaceId);
  if (isError(scope)) return scope;
  return (await listScopePosts(store, user, scope)).map(serializePost);
}

export async function getScheduledPost(store: Store, user: User, id: string) {
  const row = await store.getScheduledPostById(id);
  if (!row) return err(404, "Scheduled post not found.");
  const scope = await authorizeRow(store, user, row, false, "this scheduled post");
  if (isError(scope)) return err(404, "Scheduled post not found.");
  return serializePost(row);
}

export async function deleteScheduledPost(store: Store, user: User, id: string) {
  const row = await store.getScheduledPostById(id);
  if (!row) return err(404, "Scheduled post not found.");
  const scope = await authorizeRow(store, user, row, true, "deleting this scheduled post");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Scheduled post not found.");
  }
  const deleted = row.workspaceId
    ? await store.deleteWorkspaceScheduledPost(row.workspaceId, id)
    : await store.deleteScheduledPost(user.id, id);
  return deleted ? { ok: true as const } : err(404, "Scheduled post not found.");
}

/** Normalize + validate client input. Project link is only kept when the
 * cloud project is in the same scope (no cross-user/cross-workspace
 * references). */
export async function normalizeInput(
  store: Store, user: User, raw: unknown, now = new Date(),
  scope: Scope = { kind: "personal" },
): Promise<{ input: ScheduledPostInput; warnings: string[] } | ServiceError> {
  if (typeof raw !== "object" || raw === null) return err(400, "Invalid scheduled post.");
  const r = raw as Record<string, unknown>;
  const projectIdRaw = strOrNull(r.projectId, 64);
  let projectId: string | null = null;
  if (projectIdRaw) {
    projectId = scope.kind === "workspace"
      ? ((await store.getWorkspaceProject(scope.workspace.id, projectIdRaw)) ? projectIdRaw : null)
      : ((await store.getProject(user.id, projectIdRaw)) ? projectIdRaw : null);
  }
  const input: ScheduledPostInput = {
    projectId,
    localProjectId: strOrNull(r.localProjectId, 128),
    projectTitle: str(r.projectTitle, 200) || "Untitled short",
    platform: r.platform as ScheduledPostInput["platform"],
    scheduledAt: str(r.scheduledAt, 64),
    timezone: str(r.timezone, 64) || "UTC",
    status: (r.status as ScheduledPostInput["status"]) ?? "draft",
    title: str(r.title, 5000),
    caption: str(r.caption, 10000),
    hashtags: str(r.hashtags, 2000),
    notes: str(r.notes, 2000),
    postedUrl: strOrNull(r.postedUrl, 2048),
    workspaceId: scopeWorkspaceId(scope),
  };
  const v = validatePostInput(input, now);
  if (v.errors.length) return err(400, v.errors.join(" "));
  return { input, warnings: v.warnings };
}

function toRowInput(input: ScheduledPostInput, scope: Scope) {
  const { workspaceId: _ignored, ...rest } = input;
  void _ignored;
  return { ...rest, workspaceId: scopeWorkspaceId(scope), scheduledAt: new Date(input.scheduledAt) };
}

async function scheduledQuotaError(
  store: Store, config: ServerConfig, user: User, scope: Scope,
  adding: number, now: Date,
): Promise<ServiceError | null> {
  const { ent } = await scopeEntitlement(store, config, user, scope, now);
  const active = await countActiveScopePosts(store, user, scope);
  if (active + adding > ent.quotas.maxScheduledPosts) {
    return err(403, scope.kind === "workspace"
      ? `Workspace scheduled-post limit reached (${ent.quotas.maxScheduledPosts} active on the workspace owner's ${config.plans[ent.planId].name} plan). Mark posts posted/cancelled or the owner can upgrade at /pricing. Existing entries are never deleted.`
      : `Scheduled-post limit reached (${ent.quotas.maxScheduledPosts} active on the ${config.plans[ent.planId].name} plan). Mark posts posted/cancelled, upgrade at /pricing, or use the local queue signed out. Existing entries are never deleted.`);
  }
  return null;
}

export async function createScheduledPost(
  store: Store, config: ServerConfig, user: User, raw: unknown,
  force = false, now = new Date(), workspaceId?: unknown,
) {
  const scope = await resolveScope(store, user, workspaceId);
  if (isError(scope)) return scope;
  const writeErr = requireWrite(scope, "adding to this workspace schedule");
  if (writeErr) return writeErr;
  const norm = await normalizeInput(store, user, raw, now, scope);
  if (isError(norm)) return norm;
  if (["draft", "scheduled", "ready"].includes(norm.input.status)) {
    const quotaErr = await scheduledQuotaError(store, config, user, scope, 1, now);
    if (quotaErr) return quotaErr;
  }
  const existing = (await listScopePosts(store, user, scope)).map(serializePost);
  const conflicts = findConflicts(existing, { id: "", ...norm.input });
  if (conflicts.length && !force) {
    return {
      ...err(409, `Already scheduled: "${conflicts[0].projectTitle}" on ${PLATFORM_LABEL[norm.input.platform]} at the same time. Confirm to add it anyway.`),
      conflictId: conflicts[0].id,
    };
  }
  const row = await store.createScheduledPost(user.id, toRowInput(norm.input, scope), now);
  return { post: serializePost(row), warnings: norm.warnings };
}

export async function updateScheduledPost(
  store: Store, user: User, id: string, raw: unknown, force = false, now = new Date(),
) {
  const existingRow = await store.getScheduledPostById(id);
  if (!existingRow) return err(404, "Scheduled post not found.");
  const scope = await authorizeRow(store, user, existingRow, true, "editing this scheduled post");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Scheduled post not found.");
  }
  const norm = await normalizeInput(store, user, raw, now, scope);
  if (isError(norm)) return norm;
  if (!canTransition(existingRow.status, norm.input.status)) {
    return err(400, `Cannot move a ${existingRow.status} post to ${norm.input.status}.`);
  }
  const existing = (await listScopePosts(store, user, scope)).map(serializePost);
  const conflicts = findConflicts(existing, { id, ...norm.input });
  if (conflicts.length && !force) {
    return {
      ...err(409, `Already scheduled: "${conflicts[0].projectTitle}" on ${PLATFORM_LABEL[norm.input.platform]} at the same time. Confirm to save anyway.`),
      conflictId: conflicts[0].id,
    };
  }
  const { workspaceId: _ws, ...rowInput } = toRowInput(norm.input, scope);
  void _ws;
  const row = existingRow.workspaceId
    ? await store.updateWorkspaceScheduledPost(existingRow.workspaceId, id, rowInput, now)
    : await store.updateScheduledPost(user.id, id, rowInput, now);
  if (!row) return err(404, "Scheduled post not found.");
  return { post: serializePost(row), warnings: norm.warnings };
}

export async function duplicateScheduledPost(
  store: Store, config: ServerConfig, user: User, id: string, now = new Date(),
) {
  const src = await store.getScheduledPostById(id);
  if (!src) return err(404, "Scheduled post not found.");
  const scope = await authorizeRow(store, user, src, true, "duplicating this scheduled post");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Scheduled post not found.");
  }
  const quotaErr = await scheduledQuotaError(store, config, user, scope, 1, now);
  if (quotaErr) return quotaErr;
  const row = await store.createScheduledPost(user.id, {
    workspaceId: src.workspaceId,
    projectId: src.projectId, localProjectId: src.localProjectId,
    projectTitle: src.projectTitle, platform: src.platform,
    scheduledAt: src.scheduledAt, timezone: src.timezone, status: "draft",
    title: src.title, caption: src.caption, hashtags: src.hashtags,
    notes: src.notes, postedUrl: null,
  }, now);
  return { post: serializePost(row), warnings: [] as string[] };
}

export async function bulkCreateScheduledPosts(
  store: Store, config: ServerConfig, user: User, rawEntries: unknown,
  mode: ConflictMode, now = new Date(), workspaceId?: unknown,
) {
  if (!Array.isArray(rawEntries) || rawEntries.length === 0 || rawEntries.length > 100) {
    return err(400, "Send between 1 and 100 planned posts.");
  }
  const scope = await resolveScope(store, user, workspaceId);
  if (isError(scope)) return scope;
  const writeErr = requireWrite(scope, "bulk-queueing into this workspace schedule");
  if (writeErr) return writeErr;
  const { ent } = await scopeEntitlement(store, config, user, scope, now);
  if (!ent.quotas.bulkQueue) {
    return err(403, scope.kind === "workspace"
      ? `Bulk one-per-day queueing is a Creator/Pro feature (the workspace owner is on ${config.plans[ent.planId].name}). The owner can upgrade at /pricing, or add posts one by one.`
      : `Bulk one-per-day queueing is a Creator/Pro feature for cloud accounts (you are on ${config.plans[ent.planId].name}). Upgrade at /pricing, add posts one by one, or use the local queue signed out.`);
  }
  const inputs: ScheduledPostInput[] = [];
  for (const raw of rawEntries) {
    const norm = await normalizeInput(store, user, raw, now, scope);
    if (isError(norm)) return norm;
    inputs.push(norm.input);
  }
  const existing = (await listScopePosts(store, user, scope)).map(serializePost);
  const plan = planBulk(existing, inputs, mode);
  const activeAfter = (await countActiveScopePosts(store, user, scope))
    - plan.replaceIds.length + plan.create.length;
  if (activeAfter > ent.quotas.maxScheduledPosts) {
    return err(403, scope.kind === "workspace"
      ? `This bulk queue would exceed the workspace scheduled-post limit (${ent.quotas.maxScheduledPosts} active on the workspace owner's ${config.plans[ent.planId].name} plan). Queue fewer posts or the owner can upgrade at /pricing. Nothing was added.`
      : `This bulk queue would exceed your scheduled-post limit (${ent.quotas.maxScheduledPosts} active on the ${config.plans[ent.planId].name} plan). Queue fewer posts or upgrade at /pricing. Nothing was added.`);
  }
  for (const id of plan.replaceIds) {
    if (scope.kind === "workspace") {
      await store.deleteWorkspaceScheduledPost(scope.workspace.id, id);
    } else {
      await store.deleteScheduledPost(user.id, id);
    }
  }
  const created: ScheduledPost[] = [];
  for (const input of plan.create) {
    created.push(serializePost(
      await store.createScheduledPost(user.id, toRowInput(input, scope), now)));
  }
  return { created, replaced: plan.replaceIds.length, skipped: plan.skipped.length };
}

/**
 * Manual email reminder for one post (cloud users). There is no background
 * scheduler in this phase — this sends now, when the user taps it, and
 * fails closed when email is unconfigured. Never fakes a sent state.
 * Workspace posts: editor+ can send themselves a reminder; viewers are
 * read-only. The reminder always goes to the tapper's own email.
 */
export async function sendReminder(
  store: Store, mailer: Mailer | null, user: User, id: string,
) {
  if (!mailer) {
    return err(503, "Email reminders are not configured on this deployment (no email sender). The in-app due/overdue badges still work.");
  }
  const row = await store.getScheduledPostById(id);
  if (!row) return err(404, "Scheduled post not found.");
  const scope = await authorizeRow(store, user, row, true, "sending reminders for this workspace schedule");
  if (isError(scope)) {
    return scope.status === 403 ? scope : err(404, "Scheduled post not found.");
  }
  const post = serializePost(row);
  const subject = `Posting reminder: ${post.projectTitle} on ${PLATFORM_LABEL[post.platform]}`;
  const text = [
    `Planned: ${formatInTz(post.scheduledAt, post.timezone)} (${post.timezone})`,
    `Platform: ${PLATFORM_LABEL[post.platform]}`,
    `Title: ${post.title}`,
    "",
    post.caption,
    post.hashtags,
    "",
    "VidBuilder does not post this for you — upload the exported MP4 in the platform app or WoopSocial and paste the caption.",
  ].join("\n");
  try {
    await mailer.sendScheduleReminder(user.email, subject, text);
  } catch {
    return err(502, "The email provider rejected the reminder. Nothing was sent.");
  }
  return { ok: true as const, sentTo: user.email };
}
