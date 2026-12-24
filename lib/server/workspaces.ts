/**
 * Team workspaces (Slice 6): membership, invites, brand kit, and the
 * scope/role authorization every shared resource goes through.
 *
 * Rules:
 * - Personal scope (workspaceId null) is the pre-workspace behaviour:
 *   owner-only, untouched by this module.
 * - Workspace scope: viewer = read-only, editor = CRUD on shared
 *   projects/media/schedule, owner = admin (members, invites, brand
 *   kit, name, ownership transfer) plus editor rights.
 * - Non-members get 404 for a workspace and its resources (no
 *   enumeration); members with an insufficient role get 403.
 * - Quotas for workspace resources are governed by the workspace
 *   OWNER's plan (projects/storage/scheduled posts/seats), counted
 *   within the workspace. Exports stay personal to whoever exports.
 * - Seats: Free 1 (personal only), Creator 3, Pro 10 by default
 *   (env-overridable). While no payment provider is configured the
 *   beta gate raises the seat cap to the Creator level (entitlementFor)
 *   because there is no way to upgrade yet. A later downgrade never
 *   removes members — it only blocks new invites/accepts over the cap.
 * - Invites: hashed single-use token, expiry, bound to one email;
 *   accepting requires signing in with that exact email. The invite
 *   link is emailed via the Resend seam when configured and is always
 *   returned once to the owner to copy/share manually.
 */
import { randomBytes } from "node:crypto";
import {
  isCaptionStyleId, isInvitableRole, isTemplateId, parseHexColor,
  roleAtLeast, type BrandKit, type WorkspaceRole,
} from "@/lib/workspaces/brand";
import { normalizeEmail, sha256 } from "./auth";
import { entitlementFor } from "./billing";
import { betaAllows, type ServerConfig } from "./config";
import type { Mailer } from "./mailer";
import type { Store, User, Workspace, WorkspaceInvite } from "./store";
import { isError, type ServiceError } from "./services";

export { isError, type ServiceError };
const err = (status: number, error: string): ServiceError => ({ status, error });

export const WORKSPACE_NOT_FOUND = "Workspace not found.";
const viewerReadOnly = (what: string) =>
  err(403, `You have viewer access to this workspace, so ${what} is read-only. Ask the workspace owner for editor access.`);

// ---- scope resolution ----

export type Scope =
  | { kind: "personal" }
  | { kind: "workspace"; workspace: Workspace; role: WorkspaceRole };

/** Resolve a client-supplied workspaceId (null/undefined/"" = personal).
 * Non-member or unknown workspace = 404, indistinguishable. */
export async function resolveScope(
  store: Store, user: User, workspaceId: unknown,
): Promise<Scope | ServiceError> {
  if (workspaceId === undefined || workspaceId === null || workspaceId === "") {
    return { kind: "personal" };
  }
  if (typeof workspaceId !== "string" || workspaceId.length > 64) {
    return err(404, WORKSPACE_NOT_FOUND);
  }
  const [workspace, membership] = await Promise.all([
    store.getWorkspace(workspaceId),
    store.getMembership(workspaceId, user.id),
  ]);
  if (!workspace || !membership) return err(404, WORKSPACE_NOT_FOUND);
  return { kind: "workspace", workspace, role: membership.role };
}

/** Authorize access to an existing row by its scope. `write` requires
 * editor+ in a workspace; personal rows require ownership. Returns the
 * scope, or 404 (not yours / not a member) / 403 (viewer writing). */
export async function authorizeRow(
  store: Store, user: User,
  row: { ownerId: string; workspaceId: string | null },
  write: boolean, what = "this",
): Promise<Scope | ServiceError> {
  if (!row.workspaceId) {
    return row.ownerId === user.id
      ? { kind: "personal" }
      : err(404, "Not found.");
  }
  const scope = await resolveScope(store, user, row.workspaceId);
  if (isError(scope) || scope.kind !== "workspace") return err(404, "Not found.");
  if (write && !roleAtLeast(scope.role, "editor")) return viewerReadOnly(what);
  return scope;
}

/** Require editor+ for creating in a scope (viewer cannot create). */
export function requireWrite(scope: Scope, what = "this workspace"): ServiceError | null {
  if (scope.kind === "workspace" && !roleAtLeast(scope.role, "editor")) {
    return viewerReadOnly(what);
  }
  return null;
}

/** The user whose plan governs a scope's quotas: the workspace owner,
 * or the user themselves in personal scope. */
export async function quotaOwner(
  store: Store, user: User, scope: Scope,
): Promise<User> {
  if (scope.kind === "personal") return user;
  return (await store.getUserById(scope.workspace.ownerId)) ?? user;
}

export async function scopeEntitlement(
  store: Store, config: ServerConfig, user: User, scope: Scope, now: Date,
) {
  const owner = await quotaOwner(store, user, scope);
  return { owner, ent: await entitlementFor(store, config, owner, now) };
}

// ---- serialization ----

export async function brandKitFor(store: Store, ws: Workspace): Promise<BrandKit> {
  let logo: BrandKit["logo"] = null;
  if (ws.brandLogoAssetId) {
    const asset = await store.getWorkspaceMediaAsset(ws.id, ws.brandLogoAssetId);
    if (asset && asset.kind === "image") {
      logo = {
        assetId: asset.id,
        // The storage key carries no original filename; licence metadata
        // may. Fall back to a plain label — never invent a filename.
        name: typeof asset.licence.name === "string" && asset.licence.name
          ? asset.licence.name : "Workspace logo",
        mime: asset.mime, sizeBytes: asset.sizeBytes,
      };
    }
  }
  return {
    logo,
    primaryColor: ws.brandPrimaryColor,
    accentColor: ws.brandAccentColor,
    defaultCaptionStyle: isCaptionStyleId(ws.defaultCaptionStyle)
      ? ws.defaultCaptionStyle : null,
    defaultTemplate: isTemplateId(ws.defaultTemplate) ? ws.defaultTemplate : null,
  };
}

export async function serializeWorkspace(
  store: Store, config: ServerConfig,
  summary: { workspace: Workspace; role: WorkspaceRole; memberCount: number },
  now = new Date(),
) {
  const { workspace: ws, role, memberCount } = summary;
  const owner = await store.getUserById(ws.ownerId);
  const ent = owner ? await entitlementFor(store, config, owner, now) : null;
  const [brandKit, projectCount, scheduledCount, storageBytes] = await Promise.all([
    brandKitFor(store, ws),
    store.countWorkspaceProjects(ws.id),
    store.countActiveWorkspaceScheduledPosts(ws.id),
    store.workspaceStorageUsedBytes(ws.id),
  ]);
  return {
    id: ws.id, name: ws.name, role, memberCount,
    ownerEmail: owner?.email ?? null,
    // Seat/quota numbers come from the owner's plan (beta gate included).
    seatLimit: ent?.quotas.maxWorkspaceSeats ?? 1,
    ownerPlanName: ent ? config.plans[ent.planId].name : null,
    projectCount, maxProjects: ent?.quotas.maxProjects ?? null,
    scheduledCount, maxScheduledPosts: ent?.quotas.maxScheduledPosts ?? null,
    storageBytes, maxStorageBytes: ent?.quotas.maxStorageBytes ?? null,
    brandKit,
    createdAt: ws.createdAt.toISOString(),
    updatedAt: ws.updatedAt.toISOString(),
  };
}

export const serializeMember = (m: {
  userId: string; email: string; role: WorkspaceRole; createdAt: Date;
}) => ({
  userId: m.userId, email: m.email, role: m.role,
  joinedAt: m.createdAt.toISOString(),
});

/** Pending invites as the owner sees them. Never includes the token. */
export const serializeInvite = (i: WorkspaceInvite) => ({
  id: i.id, email: i.email, role: i.role,
  expiresAt: i.expiresAt.toISOString(),
  createdAt: i.createdAt.toISOString(),
});

// ---- workspace CRUD ----

const cleanName = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const name = v.trim().slice(0, 80);
  return name ? name : null;
};

export async function listWorkspaces(
  store: Store, config: ServerConfig, user: User, now = new Date(),
) {
  const summaries = await store.listWorkspacesForUser(user.id);
  return Promise.all(summaries.map((s) => serializeWorkspace(store, config, s, now)));
}

export async function createWorkspace(
  store: Store, config: ServerConfig, user: User, nameRaw: unknown, now = new Date(),
) {
  const name = cleanName(nameRaw);
  if (!name) return err(400, "Give the workspace a name (up to 80 characters).");
  if ((await store.countOwnedWorkspaces(user.id)) >= config.workspaces.maxOwnedPerUser) {
    return err(403, `You already own ${config.workspaces.maxOwnedPerUser} workspaces, the limit on this deployment. You can still join workspaces other people invite you to.`);
  }
  const ws = await store.createWorkspace(user.id, name, now);
  return serializeWorkspace(store, config, { workspace: ws, role: "owner", memberCount: 1 }, now);
}

async function memberScope(
  store: Store, user: User, workspaceId: string, minRole: WorkspaceRole,
): Promise<{ workspace: Workspace; role: WorkspaceRole } | ServiceError> {
  const scope = await resolveScope(store, user, workspaceId);
  if (isError(scope) || scope.kind !== "workspace") return err(404, WORKSPACE_NOT_FOUND);
  if (!roleAtLeast(scope.role, minRole)) {
    return err(403, minRole === "owner"
      ? "Only the workspace owner can do that."
      : "You need editor access to this workspace to do that.");
  }
  return scope;
}

export async function getWorkspaceDetail(
  store: Store, config: ServerConfig, user: User, workspaceId: string, now = new Date(),
) {
  const scope = await memberScope(store, user, workspaceId, "viewer");
  if (isError(scope)) return scope;
  const members = await store.listMembers(workspaceId);
  return serializeWorkspace(store, config,
    { workspace: scope.workspace, role: scope.role, memberCount: members.length }, now);
}

export interface WorkspacePatch {
  name?: unknown;
  brand?: {
    logoAssetId?: unknown;
    primaryColor?: unknown;
    accentColor?: unknown;
    defaultCaptionStyle?: unknown;
    defaultTemplate?: unknown;
  };
}

/** Owner-only: rename + brand kit. The logo must be an image media
 * asset already scoped to this workspace (upload it while the workspace
 * is active), so every member can download it. */
export async function updateWorkspace(
  store: Store, config: ServerConfig, user: User,
  workspaceId: string, patch: WorkspacePatch, now = new Date(),
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  const update: Parameters<Store["updateWorkspace"]>[1] = {};
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    if (!name) return err(400, "Give the workspace a name (up to 80 characters).");
    update.name = name;
  }
  const brand = patch.brand;
  if (brand && typeof brand === "object") {
    if (brand.logoAssetId !== undefined) {
      if (brand.logoAssetId === null || brand.logoAssetId === "") {
        update.brandLogoAssetId = null;
      } else if (typeof brand.logoAssetId === "string") {
        const asset = await store.getWorkspaceMediaAsset(workspaceId, brand.logoAssetId);
        if (!asset || asset.kind !== "image") {
          return err(400, "That logo is not an image in this workspace. Upload the logo while this workspace is active, then set it here.");
        }
        update.brandLogoAssetId = asset.id;
      } else {
        return err(400, "Invalid logo reference.");
      }
    }
    for (const [field, column] of [
      ["primaryColor", "brandPrimaryColor"],
      ["accentColor", "brandAccentColor"],
    ] as const) {
      const parsed = parseHexColor(brand[field]);
      if (parsed === "invalid") return err(400, "Brand colours must be hex like #f59e0b.");
      if (parsed !== undefined) update[column] = parsed;
    }
    if (brand.defaultCaptionStyle !== undefined) {
      if (brand.defaultCaptionStyle === null || brand.defaultCaptionStyle === "") {
        update.defaultCaptionStyle = null;
      } else if (isCaptionStyleId(brand.defaultCaptionStyle)) {
        update.defaultCaptionStyle = brand.defaultCaptionStyle;
      } else {
        return err(400, "Unknown caption style.");
      }
    }
    if (brand.defaultTemplate !== undefined) {
      if (brand.defaultTemplate === null || brand.defaultTemplate === "") {
        update.defaultTemplate = null;
      } else if (isTemplateId(brand.defaultTemplate)) {
        update.defaultTemplate = brand.defaultTemplate;
      } else {
        return err(400, "Unknown template.");
      }
    }
  }
  const ws = await store.updateWorkspace(workspaceId, update, now);
  if (!ws) return err(404, WORKSPACE_NOT_FOUND);
  const members = await store.listMembers(workspaceId);
  return serializeWorkspace(store, config,
    { workspace: ws, role: scope.role, memberCount: members.length }, now);
}

// ---- members ----

export async function listMembers(store: Store, user: User, workspaceId: string) {
  const scope = await memberScope(store, user, workspaceId, "viewer");
  if (isError(scope)) return scope;
  return (await store.listMembers(workspaceId)).map(serializeMember);
}

export async function changeMemberRole(
  store: Store, user: User, workspaceId: string, targetUserId: string, roleRaw: unknown,
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  if (!isInvitableRole(roleRaw)) {
    return err(400, "Role must be editor or viewer. Ownership moves by transfer, not role change.");
  }
  const target = await store.getMembership(workspaceId, targetUserId);
  if (!target) return err(404, "That person is not a member of this workspace.");
  if (target.role === "owner") {
    return err(400, "The owner's role cannot be changed. Transfer ownership to another member instead.");
  }
  await store.setMemberRole(workspaceId, targetUserId, roleRaw);
  return { ok: true as const };
}

export async function removeMember(
  store: Store, user: User, workspaceId: string, targetUserId: string,
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  if (targetUserId === user.id) {
    return err(400, "Use Leave workspace to remove yourself.");
  }
  const target = await store.getMembership(workspaceId, targetUserId);
  if (!target) return err(404, "That person is not a member of this workspace.");
  if (target.role === "owner") return err(400, "The owner cannot be removed.");
  await store.removeMember(workspaceId, targetUserId);
  return { ok: true as const };
}

export async function leaveWorkspace(store: Store, user: User, workspaceId: string) {
  const scope = await memberScope(store, user, workspaceId, "viewer");
  if (isError(scope)) return scope;
  if (scope.role === "owner") {
    const members = await store.listMembers(workspaceId);
    return err(400, members.length > 1
      ? "You own this workspace. Transfer ownership to another member before leaving."
      : "You are the only member and owner of this workspace, so there is nobody to leave it to. Workspace deletion is not available yet — it stays yours, unused workspaces cost nothing.");
  }
  await store.removeMember(workspaceId, user.id);
  return { ok: true as const };
}

/** Owner → existing member. The previous owner stays on as editor, and
 * the new owner's plan governs quotas/seats from then on. */
export async function transferOwnership(
  store: Store, config: ServerConfig, user: User,
  workspaceId: string, targetUserId: unknown, now = new Date(),
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  if (typeof targetUserId !== "string" || targetUserId === user.id) {
    return err(400, "Pick another member to become the owner.");
  }
  const target = await store.getMembership(workspaceId, targetUserId);
  if (!target) return err(404, "That person is not a member of this workspace. Invite them first, then transfer.");
  const done = await store.transferWorkspaceOwnership(workspaceId, user.id, targetUserId, now);
  if (!done) return err(409, "Ownership could not be transferred. Reload and try again.");
  const ws = await store.getWorkspace(workspaceId);
  const members = await store.listMembers(workspaceId);
  return serializeWorkspace(store, config,
    { workspace: ws!, role: "editor", memberCount: members.length }, now);
}

// ---- invites ----

async function seatCheck(
  store: Store, config: ServerConfig, ws: Workspace, now: Date,
): Promise<ServiceError | null> {
  const owner = await store.getUserById(ws.ownerId);
  if (!owner) return err(404, WORKSPACE_NOT_FOUND);
  const ent = await entitlementFor(store, config, owner, now);
  const [members, pending] = await Promise.all([
    store.listMembers(ws.id),
    store.listPendingWorkspaceInvites(ws.id, now),
  ]);
  if (members.length + pending.length >= ent.quotas.maxWorkspaceSeats) {
    return err(403,
      `Seat limit reached: ${members.length} member${members.length === 1 ? "" : "s"}`
      + (pending.length ? ` + ${pending.length} pending invite${pending.length === 1 ? "" : "s"}` : "")
      + ` of ${ent.quotas.maxWorkspaceSeats} seats on the workspace owner's ${config.plans[ent.planId].name} plan.`
      + (ent.planId === "free"
        ? " Team seats are a Creator/Pro feature — upgrade at /pricing."
        : " Revoke a pending invite, remove a member, or upgrade at /pricing."));
  }
  return null;
}

export async function listInvites(
  store: Store, user: User, workspaceId: string, now = new Date(),
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  return (await store.listPendingWorkspaceInvites(workspaceId, now)).map(serializeInvite);
}

/**
 * Create an invite. The raw token is returned exactly once (in the
 * accept link) for the owner to copy; only its hash is stored. Email
 * is sent when the Resend seam is configured — when it is not, the
 * response says so honestly and the copyable link is the delivery path.
 * If email sending fails, the invite still exists and the link works;
 * the response reports emailSent: false rather than pretending.
 */
export async function createInvite(
  store: Store, config: ServerConfig, mailer: Mailer | null, user: User,
  workspaceId: string, emailRaw: unknown, roleRaw: unknown,
  appOrigin: string, now = new Date(),
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  const email = normalizeEmail(emailRaw);
  if (!email) return err(400, "Enter a valid email address to invite.");
  if (!isInvitableRole(roleRaw)) return err(400, "Invite role must be editor or viewer.");
  if (email === user.email) return err(400, "You are already the owner of this workspace.");
  const members = await store.listMembers(workspaceId);
  if (members.some((m) => m.email === email)) {
    return err(409, "That person is already a member of this workspace.");
  }
  const pending = await store.listPendingWorkspaceInvites(workspaceId, now);
  if (pending.some((i) => i.email === email)) {
    return err(409, "There is already a pending invite for that email. Revoke it first if you want to send a fresh one.");
  }
  const seatErr = await seatCheck(store, config, scope.workspace, now);
  if (seatErr) return seatErr;

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + config.workspaces.inviteTtlDays * 24 * 60 * 60 * 1000);
  const invite = await store.createWorkspaceInvite({
    workspaceId, email, role: roleRaw, tokenHash: sha256(token),
    invitedBy: user.id, expiresAt,
  }, now);
  const origin = (config.billing.appUrl || appOrigin || "").replace(/\/$/, "");
  const acceptUrl = `${origin}/workspaces/accept?token=${token}`;
  let emailSent = false;
  let emailNote: string | null = null;
  if (!mailer) {
    emailNote = "Email is not configured on this deployment, so no invite email was sent. Copy the invite link and share it yourself.";
  } else {
    try {
      await mailer.sendWorkspaceInvite(email, {
        workspaceName: scope.workspace.name, inviterEmail: user.email,
        role: roleRaw, acceptUrl, expiresAt,
      });
      emailSent = true;
    } catch {
      emailNote = "The email provider rejected the invite email, so nothing was sent. Copy the invite link and share it yourself.";
    }
  }
  // Invite-only beta: an invitee who is not on the allowlist cannot sign
  // in, so they cannot accept. Say so up front instead of letting the
  // link dead-end (the invite itself is still created).
  const betaWarning = betaAllows(config, email) ? null
    : "Heads up: this deployment is invite-only beta and that email is not on the allowlist, so they cannot sign in to accept until they are added to BETA_ALLOWLIST.";
  return { invite: serializeInvite(invite), acceptUrl, emailSent, emailNote, betaWarning };
}

export async function revokeInvite(
  store: Store, user: User, workspaceId: string, inviteId: string, now = new Date(),
) {
  const scope = await memberScope(store, user, workspaceId, "owner");
  if (isError(scope)) return scope;
  const done = await store.revokeWorkspaceInvite(workspaceId, inviteId, now);
  if (!done) return err(404, "That invite is no longer pending.");
  return { ok: true as const };
}

async function inviteByToken(store: Store, tokenRaw: unknown) {
  if (typeof tokenRaw !== "string" || tokenRaw.length < 20 || tokenRaw.length > 200) {
    return null;
  }
  return store.getWorkspaceInviteByTokenHash(sha256(tokenRaw));
}

const inviteStateError = (invite: WorkspaceInvite | null, now: Date): ServiceError | null => {
  if (!invite) return err(404, "This invite link is not valid. Ask the workspace owner for a fresh one.");
  if (invite.consumedAt) return err(410, "This invite has already been used. Ask the workspace owner for a fresh one if you still need access.");
  if (invite.revokedAt) return err(410, "This invite was revoked by the workspace owner.");
  if (invite.expiresAt <= now) return err(410, "This invite has expired. Ask the workspace owner for a fresh one.");
  return null;
};

/** Preview for the accept page. Requires sign-in (route enforces), so
 * the invited email is only shown to an authenticated holder of the
 * token link. */
export async function previewInvite(
  store: Store, user: User, tokenRaw: unknown, now = new Date(),
) {
  const invite = await inviteByToken(store, tokenRaw);
  const stateErr = inviteStateError(invite, now);
  if (stateErr) return stateErr;
  const ws = await store.getWorkspace(invite!.workspaceId);
  if (!ws) return err(404, WORKSPACE_NOT_FOUND);
  const membership = await store.getMembership(ws.id, user.id);
  return {
    workspaceName: ws.name,
    role: invite!.role,
    invitedEmail: invite!.email,
    expiresAt: invite!.expiresAt.toISOString(),
    emailMatches: invite!.email === user.email,
    alreadyMember: Boolean(membership),
  };
}

/** Accept: signed-in, email must match the invite, token single-use.
 * Seat cap is re-checked against the owner's current plan. */
export async function acceptInvite(
  store: Store, config: ServerConfig, user: User, tokenRaw: unknown, now = new Date(),
) {
  const invite = await inviteByToken(store, tokenRaw);
  const stateErr = inviteStateError(invite, now);
  if (stateErr) return stateErr;
  if (invite!.email !== user.email) {
    return err(403, `This invite was sent to ${invite!.email}. Sign in with that email address to accept it.`);
  }
  const ws = await store.getWorkspace(invite!.workspaceId);
  if (!ws) return err(404, WORKSPACE_NOT_FOUND);
  if (await store.getMembership(ws.id, user.id)) {
    return err(409, "You are already a member of this workspace.");
  }
  // Seat check counts members only here: this invite already holds its
  // seat in the pending count, so accepting must not double-count it.
  const owner = await store.getUserById(ws.ownerId);
  if (!owner) return err(404, WORKSPACE_NOT_FOUND);
  const ent = await entitlementFor(store, config, owner, now);
  const members = await store.listMembers(ws.id);
  if (members.length >= ent.quotas.maxWorkspaceSeats) {
    return err(403, `This workspace is full (${members.length} of ${ent.quotas.maxWorkspaceSeats} seats on the owner's ${config.plans[ent.planId].name} plan). The owner needs to free a seat or upgrade before you can join.`);
  }
  const consumed = await store.consumeWorkspaceInvite(invite!.id, user.id, now);
  if (!consumed) return err(410, "This invite is no longer valid. Ask the workspace owner for a fresh one.");
  await store.addMember(ws.id, user.id, invite!.role, now);
  return serializeWorkspace(store, config,
    { workspace: ws, role: invite!.role, memberCount: members.length + 1 }, now);
}
