import { describe, expect, it } from "vitest";
import { getConfig, type ServerConfig } from "./config";
import { MemoryStore } from "./memory-store";
import type { Mailer } from "./mailer";
import { sha256 } from "./auth";
import { isError } from "./services";
import {
  createCloudProject, deleteCloudProject, duplicateCloudProject,
  getCloudProject, listCloudProjects, presignDownload, presignUpload,
  updateCloudProject,
} from "./services";
import {
  bulkCreateScheduledPosts, createScheduledPost, deleteScheduledPost,
  getScheduledPost, listScheduledPosts, sendReminder, updateScheduledPost,
} from "./schedule-services";
import {
  acceptInvite, changeMemberRole, createInvite, createWorkspace,
  getWorkspaceDetail, leaveWorkspace, listInvites, listMembers,
  listWorkspaces, previewInvite, removeMember, revokeInvite,
  transferOwnership, updateWorkspace,
} from "./workspaces";
import { emptyProject } from "@/lib/editor/types";

const NOW = new Date("2026-12-24T12:00:00Z");
const day = 24 * 60 * 60 * 1000;
const plus = (ms: number) => new Date(NOW.getTime() + ms);

// Payments closed: beta gate raises seat cap to Creator level (3).
const betaConfig = getConfig({ DATABASE_URL: "postgres://example/db" });
// Payments configured: plan gates apply as configured.
const billingConfig = getConfig({
  DATABASE_URL: "postgres://example/db",
  APP_URL: "https://vidbuilder.example",
  PAYSTACK_SECRET_KEY: "sk_test_fake",
  PAYSTACK_PLAN_CREATOR: "PLN_fake_creator",
  PAYSTACK_PLAN_PRO: "PLN_fake_pro",
});
const storageConfig = getConfig({
  DATABASE_URL: "postgres://example/db",
  STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
  STORAGE_BUCKET: "vidbuilder",
  STORAGE_ACCESS_KEY_ID: "AKIDEXAMPLE",
  STORAGE_SECRET_ACCESS_KEY: "secret-example",
});

function mockMailer() {
  const invites: { email: string; acceptUrl: string; role: string }[] = [];
  const mailer: Mailer = {
    async sendOtp() {},
    async sendScheduleReminder() {},
    async sendWorkspaceInvite(email, invite) {
      invites.push({ email, acceptUrl: invite.acceptUrl, role: invite.role });
    },
  };
  return { mailer, invites };
}

async function setup(config: ServerConfig = betaConfig) {
  const store = new MemoryStore();
  const owner = await store.createUser("owner@example.com", "user");
  const editor = await store.createUser("editor@example.com", "user");
  const viewer = await store.createUser("viewer@example.com", "user");
  const outsider = await store.createUser("outsider@example.com", "user");
  const ws = await createWorkspace(store, config, owner, "Team Channel", NOW);
  if (isError(ws)) throw new Error(ws.error);
  return { store, owner, editor, viewer, outsider, wsId: ws.id, config };
}

const tokenOf = (acceptUrl: string) =>
  new URL(acceptUrl).searchParams.get("token")!;

async function inviteAndAccept(
  s: Awaited<ReturnType<typeof setup>>,
  email: string, role: "editor" | "viewer",
  user: { id: string; email: string } & Record<string, unknown>,
) {
  const { mailer } = mockMailer();
  const inv = await createInvite(
    s.store, s.config, mailer, s.owner, s.wsId, email, role,
    "https://vidbuilder.example", NOW);
  if (isError(inv)) throw new Error(inv.error);
  const accepted = await acceptInvite(
    s.store, s.config, user as never, tokenOf(inv.acceptUrl), plus(1000));
  if (isError(accepted)) throw new Error(accepted.error);
  return accepted;
}

const projectData = (title = "Shared short") => ({ ...emptyProject(), title });
const postInput = (over: Record<string, unknown> = {}) => ({
  projectId: null, localProjectId: null, projectTitle: "Shared short",
  platform: "tiktok", scheduledAt: "2026-12-25T18:00:00.000Z",
  timezone: "Europe/Berlin", status: "scheduled",
  title: "Hook", caption: "Caption", hashtags: "#x", notes: "",
  postedUrl: null, ...over,
});

describe("workspace creation + listing", () => {
  it("creates with owner membership, brand kit empty, seat limit from beta gate", async () => {
    const s = await setup();
    const list = await listWorkspaces(s.store, s.config, s.owner, NOW);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: "Team Channel", role: "owner", memberCount: 1,
      seatLimit: 3, // Creator-level beta gate while payments are closed
      ownerEmail: "owner@example.com",
    });
    expect(list[0].brandKit).toEqual({
      logo: null, primaryColor: null, accentColor: null,
      defaultCaptionStyle: null, defaultTemplate: null,
    });
    // Non-members see nothing.
    expect(await listWorkspaces(s.store, s.config, s.outsider, NOW)).toHaveLength(0);
    const detail = await getWorkspaceDetail(s.store, s.config, s.outsider, s.wsId, NOW);
    expect(isError(detail) && detail.status).toBe(404);
  });

  it("rejects empty names and caps owned workspaces", async () => {
    const s = await setup();
    const bad = await createWorkspace(s.store, s.config, s.owner, "  ", NOW);
    expect(isError(bad) && bad.status).toBe(400);
    const capped = getConfig({
      DATABASE_URL: "postgres://example/db", WORKSPACE_MAX_OWNED_PER_USER: "1",
    });
    const over = await createWorkspace(s.store, capped, s.owner, "Second", NOW);
    expect(isError(over) && over.status).toBe(403);
  });
});

describe("invite lifecycle", () => {
  it("emails a hashed single-use link; accept joins with the invited role", async () => {
    const s = await setup();
    const { mailer, invites } = mockMailer();
    const inv = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "Editor@Example.com", "editor", "https://vidbuilder.example", NOW);
    expect(isError(inv)).toBe(false);
    if (isError(inv)) return;
    expect(inv.emailSent).toBe(true);
    expect(invites).toHaveLength(1);
    expect(invites[0].email).toBe("editor@example.com");
    const token = tokenOf(inv.acceptUrl);
    // Only the hash is stored.
    expect(s.store.workspaceInvites[0].tokenHash).toBe(sha256(token));
    expect(JSON.stringify(s.store.workspaceInvites[0])).not.toContain(token);

    const preview = await previewInvite(s.store, s.editor, token, NOW);
    expect(isError(preview)).toBe(false);
    if (!isError(preview)) {
      expect(preview).toMatchObject({
        workspaceName: "Team Channel", role: "editor",
        invitedEmail: "editor@example.com", emailMatches: true,
      });
    }
    const accepted = await acceptInvite(s.store, s.config, s.editor, token, plus(1000));
    expect(isError(accepted)).toBe(false);
    if (!isError(accepted)) expect(accepted.role).toBe("editor");
    const members = await listMembers(s.store, s.owner, s.wsId);
    expect(isError(members)).toBe(false);
    if (!isError(members)) {
      expect(members.map((m) => [m.email, m.role])).toEqual([
        ["owner@example.com", "owner"],
        ["editor@example.com", "editor"],
      ]);
    }
    // Single-use: replaying the token fails.
    const replay = await acceptInvite(s.store, s.config, s.editor, token, plus(2000));
    expect(isError(replay) && replay.status).toBe(410);
  });

  it("enforces email match on accept and preview flags mismatch", async () => {
    const s = await setup();
    const { mailer } = mockMailer();
    const inv = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "editor@example.com", "viewer", "https://vidbuilder.example", NOW);
    if (isError(inv)) throw new Error(inv.error);
    const token = tokenOf(inv.acceptUrl);
    const preview = await previewInvite(s.store, s.viewer, token, NOW);
    expect(!isError(preview) && preview.emailMatches).toBe(false);
    const wrong = await acceptInvite(s.store, s.config, s.viewer, token, NOW);
    expect(isError(wrong) && wrong.status).toBe(403);
    // Failed accept does not consume the invite.
    const right = await acceptInvite(s.store, s.config, s.editor, token, NOW);
    expect(isError(right)).toBe(false);
  });

  it("revoked and expired invites cannot be accepted; unknown token 404s", async () => {
    const s = await setup();
    const { mailer } = mockMailer();
    const inv = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "editor@example.com", "editor", "https://vidbuilder.example", NOW);
    if (isError(inv)) throw new Error(inv.error);
    const revoked = await revokeInvite(s.store, s.owner, s.wsId, inv.invite.id, NOW);
    expect(isError(revoked)).toBe(false);
    const afterRevoke = await acceptInvite(
      s.store, s.config, s.editor, tokenOf(inv.acceptUrl), NOW);
    expect(isError(afterRevoke) && afterRevoke.status).toBe(410);

    const inv2 = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "viewer@example.com", "viewer", "https://vidbuilder.example", NOW);
    if (isError(inv2)) throw new Error(inv2.error);
    const expired = await acceptInvite(
      s.store, s.config, s.viewer, tokenOf(inv2.acceptUrl), plus(8 * day));
    expect(isError(expired) && expired.status).toBe(410);

    const bogus = await acceptInvite(s.store, s.config, s.viewer, "x".repeat(43), NOW);
    expect(isError(bogus) && bogus.status).toBe(404);
  });

  it("only the owner invites/lists/revokes; duplicates and self-invite rejected", async () => {
    const s = await setup();
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    const { mailer } = mockMailer();
    const byEditor = await createInvite(
      s.store, s.config, mailer, s.editor, s.wsId,
      "viewer@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(byEditor) && byEditor.status).toBe(403);
    const byOutsider = await createInvite(
      s.store, s.config, mailer, s.outsider, s.wsId,
      "viewer@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(byOutsider) && byOutsider.status).toBe(404);
    const self = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "owner@example.com", "editor", "https://vidbuilder.example", NOW);
    expect(isError(self) && self.status).toBe(400);
    const member = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "editor@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(member) && member.status).toBe(409);
    const ownerRole = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "viewer@example.com", "owner", "https://vidbuilder.example", NOW);
    expect(isError(ownerRole) && ownerRole.status).toBe(400);

    const ok = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "viewer@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(ok)).toBe(false);
    const dup = await createInvite(
      s.store, s.config, mailer, s.owner, s.wsId,
      "viewer@example.com", "editor", "https://vidbuilder.example", NOW);
    expect(isError(dup) && dup.status).toBe(409);
    const listedByEditor = await listInvites(s.store, s.editor, s.wsId, NOW);
    expect(isError(listedByEditor) && listedByEditor.status).toBe(403);
    const listed = await listInvites(s.store, s.owner, s.wsId, NOW);
    expect(!isError(listed) && listed).toHaveLength(1);
    if (!isError(listed)) {
      expect(JSON.stringify(listed)).not.toContain("token");
    }
  });

  it("unconfigured email fails honestly but the copyable link still works", async () => {
    const s = await setup();
    const inv = await createInvite(
      s.store, s.config, null, s.owner, s.wsId,
      "editor@example.com", "editor", "https://vidbuilder.example", NOW);
    expect(isError(inv)).toBe(false);
    if (isError(inv)) return;
    expect(inv.emailSent).toBe(false);
    expect(inv.emailNote).toContain("not configured");
    const accepted = await acceptInvite(
      s.store, s.config, s.editor, tokenOf(inv.acceptUrl), NOW);
    expect(isError(accepted)).toBe(false);
  });

  it("provider rejection is reported, invite still usable", async () => {
    const s = await setup();
    const failing: Mailer = {
      async sendOtp() {}, async sendScheduleReminder() {},
      async sendWorkspaceInvite() { throw new Error("rejected"); },
    };
    const inv = await createInvite(
      s.store, s.config, failing, s.owner, s.wsId,
      "editor@example.com", "editor", "https://vidbuilder.example", NOW);
    expect(!isError(inv) && inv.emailSent).toBe(false);
    if (!isError(inv)) expect(inv.emailNote).toContain("rejected");
  });

  it("warns when the invitee is outside the invite-only beta allowlist", async () => {
    const beta = getConfig({
      DATABASE_URL: "postgres://example/db",
      BETA_ALLOWLIST: "owner@example.com",
    });
    const s = await setup(beta);
    const inv = await createInvite(
      s.store, beta, null, s.owner, s.wsId,
      "editor@example.com", "editor", "https://vidbuilder.example", NOW);
    expect(!isError(inv) && inv.betaWarning).toContain("BETA_ALLOWLIST");
  });
});

describe("seat limits", () => {
  it("beta gate: free owner gets Creator seats (3) while payments are closed", async () => {
    const s = await setup(betaConfig);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    await inviteAndAccept(s, "viewer@example.com", "viewer", s.viewer as never);
    const over = await createInvite(
      s.store, s.config, null, s.owner, s.wsId,
      "outsider@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(over) && over.status).toBe(403);
    if (isError(over)) expect(over.error).toContain("3 seats");
  });

  it("payments open: Free is personal-only (1 seat), Creator 3, Pro 10", async () => {
    const s = await setup(billingConfig);
    const detail = await getWorkspaceDetail(s.store, billingConfig, s.owner, s.wsId, NOW);
    expect(!isError(detail) && detail.seatLimit).toBe(1);
    const blocked = await createInvite(
      s.store, billingConfig, null, s.owner, s.wsId,
      "editor@example.com", "editor", "https://vidbuilder.example", NOW);
    expect(isError(blocked) && blocked.status).toBe(403);
    if (isError(blocked)) expect(blocked.error).toContain("Creator/Pro");

    // Admin grant Creator → 3 seats; Pro → 10.
    await s.store.upsertSubscription({
      userId: s.owner.id, provider: "admin", providerCustomerId: null,
      providerSubscriptionId: "admin-grant-1", plan: "creator",
      status: "active", interval: null, currentPeriodEnd: null,
      cancelAtPeriodEnd: false, metadata: {},
    }, NOW);
    const creator = await getWorkspaceDetail(s.store, billingConfig, s.owner, s.wsId, NOW);
    expect(!isError(creator) && creator.seatLimit).toBe(3);
    await s.store.upsertSubscription({
      userId: s.owner.id, provider: "admin", providerCustomerId: null,
      providerSubscriptionId: "admin-grant-1", plan: "pro",
      status: "active", interval: null, currentPeriodEnd: null,
      cancelAtPeriodEnd: false, metadata: {},
    }, NOW);
    const pro = await getWorkspaceDetail(s.store, billingConfig, s.owner, s.wsId, NOW);
    expect(!isError(pro) && pro.seatLimit).toBe(10);
  });

  it("pending invites hold seats; downgrade blocks accept but never removes members", async () => {
    const s = await setup(billingConfig);
    await s.store.upsertSubscription({
      userId: s.owner.id, provider: "admin", providerCustomerId: null,
      providerSubscriptionId: "admin-grant-1", plan: "creator",
      status: "active", interval: null, currentPeriodEnd: null,
      cancelAtPeriodEnd: false, metadata: {},
    }, NOW);
    const inv1 = await createInvite(
      s.store, billingConfig, null, s.owner, s.wsId,
      "editor@example.com", "editor", "https://vidbuilder.example", NOW);
    const inv2 = await createInvite(
      s.store, billingConfig, null, s.owner, s.wsId,
      "viewer@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(inv1)).toBe(false);
    expect(isError(inv2)).toBe(false);
    // Owner + 2 pending = 3 seats full.
    const over = await createInvite(
      s.store, billingConfig, null, s.owner, s.wsId,
      "outsider@example.com", "viewer", "https://vidbuilder.example", NOW);
    expect(isError(over) && over.status).toBe(403);
    if (isError(inv1) || isError(inv2)) return;
    // Editor accepts (2 members), then owner downgrades to Free.
    const ok = await acceptInvite(s.store, billingConfig, s.editor, tokenOf(inv1.acceptUrl), NOW);
    expect(isError(ok)).toBe(false);
    await s.store.upsertSubscription({
      userId: s.owner.id, provider: "admin", providerCustomerId: null,
      providerSubscriptionId: "admin-grant-1", plan: "free",
      status: "expired", interval: null, currentPeriodEnd: null,
      cancelAtPeriodEnd: false, metadata: {},
    }, NOW);
    // Existing member stays; pending accept now blocked by the seat cap.
    const members = await listMembers(s.store, s.owner, s.wsId);
    expect(!isError(members) && members).toHaveLength(2);
    const blocked = await acceptInvite(s.store, billingConfig, s.viewer, tokenOf(inv2.acceptUrl), NOW);
    expect(isError(blocked) && blocked.status).toBe(403);
  });

  it("seat limits are env-configurable", async () => {
    const cfg = getConfig({
      DATABASE_URL: "postgres://example/db",
      PAYSTACK_SECRET_KEY: "sk_test_fake",
      PAYSTACK_PLAN_CREATOR: "PLN_fake_creator",
      PAYSTACK_PLAN_PRO: "PLN_fake_pro",
      QUOTA_MAX_SEATS: "2", PLAN_CREATOR_MAX_SEATS: "5", PLAN_PRO_MAX_SEATS: "25",
    });
    expect(cfg.plans.free.quotas.maxWorkspaceSeats).toBe(2);
    expect(cfg.plans.creator.quotas.maxWorkspaceSeats).toBe(5);
    expect(cfg.plans.pro.quotas.maxWorkspaceSeats).toBe(25);
  });
});

describe("member management", () => {
  it("role change, remove, leave, and owner protections", async () => {
    const s = await setup();
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    await inviteAndAccept(s, "viewer@example.com", "viewer", s.viewer as never);

    // Editor cannot manage members.
    const byEditor = await changeMemberRole(s.store, s.editor, s.wsId, s.viewer.id, "editor");
    expect(isError(byEditor) && byEditor.status).toBe(403);
    // Owner promotes viewer, demotes back.
    expect(isError(await changeMemberRole(s.store, s.owner, s.wsId, s.viewer.id, "editor"))).toBe(false);
    expect((await s.store.getMembership(s.wsId, s.viewer.id))?.role).toBe("editor");
    // Owner role cannot be changed/removed; self-remove uses leave.
    expect(isError(await changeMemberRole(s.store, s.owner, s.wsId, s.owner.id, "editor"))).toBe(true);
    expect(isError(await removeMember(s.store, s.owner, s.wsId, s.owner.id))).toBe(true);
    // Owner cannot leave with members present.
    const ownerLeave = await leaveWorkspace(s.store, s.owner, s.wsId);
    expect(isError(ownerLeave) && ownerLeave.error).toContain("Transfer ownership");
    // Remove editor; they immediately lose access.
    expect(isError(await removeMember(s.store, s.owner, s.wsId, s.editor.id))).toBe(false);
    const gone = await getWorkspaceDetail(s.store, s.config, s.editor, s.wsId, NOW);
    expect(isError(gone) && gone.status).toBe(404);
    // Viewer (now editor) leaves.
    expect(isError(await leaveWorkspace(s.store, s.viewer, s.wsId))).toBe(false);
    // Sole owner leaving explains the limitation honestly.
    const sole = await leaveWorkspace(s.store, s.owner, s.wsId);
    expect(isError(sole) && sole.error).toContain("deletion is not available");
  });

  it("ownership transfer swaps roles and quota owner", async () => {
    const s = await setup(billingConfig);
    // Owner on Creator so the invite fits; editor stays Free.
    await s.store.upsertSubscription({
      userId: s.owner.id, provider: "admin", providerCustomerId: null,
      providerSubscriptionId: "admin-grant-1", plan: "creator",
      status: "active", interval: null, currentPeriodEnd: null,
      cancelAtPeriodEnd: false, metadata: {},
    }, NOW);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    const byEditor = await transferOwnership(s.store, billingConfig, s.editor, s.wsId, s.owner.id, NOW);
    expect(isError(byEditor) && byEditor.status).toBe(403);
    const toOutsider = await transferOwnership(s.store, billingConfig, s.owner, s.wsId, s.outsider.id, NOW);
    expect(isError(toOutsider) && toOutsider.status).toBe(404);
    const done = await transferOwnership(s.store, billingConfig, s.owner, s.wsId, s.editor.id, NOW);
    expect(isError(done)).toBe(false);
    if (!isError(done)) {
      expect(done.role).toBe("editor"); // previous owner
      expect(done.ownerEmail).toBe("editor@example.com");
      expect(done.seatLimit).toBe(1); // new owner is Free — governs now
    }
    expect((await s.store.getMembership(s.wsId, s.editor.id))?.role).toBe("owner");
    expect((await s.store.getMembership(s.wsId, s.owner.id))?.role).toBe("editor");
    expect((await s.store.getWorkspace(s.wsId))?.ownerId).toBe(s.editor.id);
    // Exactly one owner.
    const owners = s.store.workspaceMembers.filter(
      (m) => m.workspaceId === s.wsId && m.role === "owner");
    expect(owners).toHaveLength(1);
  });
});

describe("shared projects: roles + IDOR", () => {
  it("editor CRUD, viewer read-only, outsider 404 everywhere", async () => {
    const s = await setup();
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    await inviteAndAccept(s, "viewer@example.com", "viewer", s.viewer as never);

    const created = await createCloudProject(
      s.store, s.config, s.editor, projectData(), NOW, s.wsId);
    expect(isError(created)).toBe(false);
    if (isError(created)) return;
    expect(created.workspaceId).toBe(s.wsId);
    expect(created.ownerId).toBe(s.editor.id);

    // Viewer reads, cannot write.
    expect(isError(await getCloudProject(s.store, s.viewer, created.id))).toBe(false);
    const viewerList = await listCloudProjects(s.store, s.viewer, s.wsId);
    expect(!isError(viewerList) && viewerList).toHaveLength(1);
    const viewerCreate = await createCloudProject(
      s.store, s.config, s.viewer, projectData("Nope"), NOW, s.wsId);
    expect(isError(viewerCreate) && viewerCreate.status).toBe(403);
    const viewerUpdate = await updateCloudProject(
      s.store, s.viewer, created.id, projectData("Hacked"), NOW);
    expect(isError(viewerUpdate) && viewerUpdate.status).toBe(403);
    const viewerDelete = await deleteCloudProject(s.store, s.viewer, created.id);
    expect(isError(viewerDelete) && viewerDelete.status).toBe(403);
    const viewerDup = await duplicateCloudProject(s.store, s.config, s.viewer, created.id, NOW);
    expect(isError(viewerDup) && viewerDup.status).toBe(403);

    // Outsider: indistinguishable from nonexistent.
    for (const attempt of [
      await getCloudProject(s.store, s.outsider, created.id),
      await updateCloudProject(s.store, s.outsider, created.id, projectData(), NOW),
      await deleteCloudProject(s.store, s.outsider, created.id),
      await duplicateCloudProject(s.store, s.config, s.outsider, created.id, NOW),
      await listCloudProjects(s.store, s.outsider, s.wsId),
      await createCloudProject(s.store, s.config, s.outsider, projectData(), NOW, s.wsId),
    ]) {
      expect(isError(attempt) && attempt.status).toBe(404);
    }

    // Editor updates + duplicates (copy stays in workspace); owner deletes.
    const updated = await updateCloudProject(
      s.store, s.editor, created.id, projectData("Renamed"), NOW);
    expect(!isError(updated) && updated.title).toBe("Renamed");
    const copy = await duplicateCloudProject(s.store, s.config, s.owner, created.id, NOW);
    expect(!isError(copy) && copy.workspaceId).toBe(s.wsId);
    expect(isError(await deleteCloudProject(s.store, s.owner, created.id))).toBe(false);
  });

  it("cross-workspace IDOR: member of A cannot reach B's projects", async () => {
    const s = await setup();
    const other = await createWorkspace(s.store, s.config, s.outsider, "Other Team", NOW);
    if (isError(other)) throw new Error(other.error);
    const inB = await createCloudProject(
      s.store, s.config, s.outsider, projectData("B secret"), NOW, other.id);
    if (isError(inB)) throw new Error(inB.error);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    expect(isError(await getCloudProject(s.store, s.editor, inB.id))).toBe(true);
    const listB = await listCloudProjects(s.store, s.editor, other.id);
    expect(isError(listB) && listB.status).toBe(404);
    // Forged workspaceId on create does not grant access either.
    const forged = await createCloudProject(
      s.store, s.config, s.editor, projectData(), NOW, other.id);
    expect(isError(forged) && forged.status).toBe(404);
  });

  it("workspace project quota follows the owner's plan, counted in-workspace", async () => {
    const cfg = getConfig({
      DATABASE_URL: "postgres://example/db", QUOTA_MAX_PROJECTS: "1",
    });
    const s = await setup(cfg);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    const first = await createCloudProject(s.store, cfg, s.editor, projectData(), NOW, s.wsId);
    expect(isError(first)).toBe(false);
    const over = await createCloudProject(s.store, cfg, s.owner, projectData("Two"), NOW, s.wsId);
    expect(isError(over) && over.status).toBe(403);
    if (isError(over)) expect(over.error).toContain("workspace owner's");
    // Personal quotas are separate pools.
    const personal = await createCloudProject(s.store, cfg, s.editor, projectData("Mine"), NOW);
    expect(isError(personal)).toBe(false);
    const personalList = await listCloudProjects(s.store, s.editor);
    expect(!isError(personalList) && personalList).toHaveLength(1);
    if (!isError(personalList)) expect(personalList[0].workspaceId).toBeNull();
  });
});

describe("shared schedule + media: roles + IDOR", () => {
  it("editor CRUD, viewer read-only, outsider 404, conflicts scoped", async () => {
    const s = await setup();
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    await inviteAndAccept(s, "viewer@example.com", "viewer", s.viewer as never);

    const created = await createScheduledPost(
      s.store, s.config, s.editor, postInput(), false, NOW, s.wsId);
    expect(isError(created)).toBe(false);
    if (isError(created)) return;
    expect(created.post.workspaceId).toBe(s.wsId);

    expect(isError(await getScheduledPost(s.store, s.viewer, created.post.id))).toBe(false);
    const viewerCreate = await createScheduledPost(
      s.store, s.config, s.viewer, postInput({ scheduledAt: "2026-12-26T18:00:00.000Z" }),
      false, NOW, s.wsId);
    expect(isError(viewerCreate) && viewerCreate.status).toBe(403);
    const viewerUpdate = await updateScheduledPost(
      s.store, s.viewer, created.post.id, postInput({ title: "Hacked" }), true, NOW);
    expect(isError(viewerUpdate) && viewerUpdate.status).toBe(403);
    const viewerDelete = await deleteScheduledPost(s.store, s.viewer, created.post.id);
    expect(isError(viewerDelete) && viewerDelete.status).toBe(403);
    const { mailer } = mockMailer();
    const viewerRemind = await sendReminder(s.store, mailer, s.viewer, created.post.id);
    expect(isError(viewerRemind) && viewerRemind.status).toBe(403);
    const editorRemind = await sendReminder(s.store, mailer, s.editor, created.post.id);
    expect(isError(editorRemind)).toBe(false);

    for (const attempt of [
      await getScheduledPost(s.store, s.outsider, created.post.id),
      await deleteScheduledPost(s.store, s.outsider, created.post.id),
      await listScheduledPosts(s.store, s.outsider, s.wsId),
    ]) {
      expect(isError(attempt) && attempt.status).toBe(404);
    }

    // Same slot in personal scope does not conflict with the workspace.
    const personal = await createScheduledPost(
      s.store, s.config, s.editor, postInput(), false, NOW);
    expect(isError(personal)).toBe(false);
    // Same slot inside the workspace conflicts.
    const clash = await createScheduledPost(
      s.store, s.config, s.owner, postInput(), false, NOW, s.wsId);
    expect(isError(clash) && clash.status).toBe(409);
    // Bulk into workspace works for editor (beta gate), not viewer.
    const bulk = await bulkCreateScheduledPosts(
      s.store, s.config, s.editor,
      [postInput({ scheduledAt: "2026-12-27T18:00:00.000Z" })],
      "skip", NOW, s.wsId);
    expect(isError(bulk)).toBe(false);
    const viewerBulk = await bulkCreateScheduledPosts(
      s.store, s.config, s.viewer,
      [postInput({ scheduledAt: "2026-12-28T18:00:00.000Z" })],
      "skip", NOW, s.wsId);
    expect(isError(viewerBulk) && viewerBulk.status).toBe(403);
  });

  it("workspace media: editor uploads, viewer downloads, outsider 404", async () => {
    const s = await setup(storageConfig);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    await inviteAndAccept(s, "viewer@example.com", "viewer", s.viewer as never);
    const up = await presignUpload(s.store, storageConfig, s.editor, {
      mime: "image/png", sizeBytes: 2048, workspaceId: s.wsId,
      licence: { name: "logo.png" },
    }, NOW);
    expect(isError(up)).toBe(false);
    if (isError(up)) return;
    const asset = s.store.media.find((m) => m.id === up.assetId);
    expect(asset?.workspaceId).toBe(s.wsId);
    expect(isError(await presignDownload(s.store, storageConfig, s.viewer, up.assetId, NOW))).toBe(false);
    const outsiderDl = await presignDownload(s.store, storageConfig, s.outsider, up.assetId, NOW);
    expect(isError(outsiderDl) && outsiderDl.status).toBe(404);
    const viewerUp = await presignUpload(s.store, storageConfig, s.viewer, {
      mime: "image/png", sizeBytes: 10, workspaceId: s.wsId,
    }, NOW);
    expect(isError(viewerUp) && viewerUp.status).toBe(403);
    // Workspace storage does not count against personal usage.
    expect(await s.store.storageUsedBytes(s.editor.id)).toBe(0);
    expect(await s.store.workspaceStorageUsedBytes(s.wsId)).toBe(2048);
  });

  it("media/project links cannot cross scopes", async () => {
    const s = await setup(storageConfig);
    const personal = await createCloudProject(
      s.store, storageConfig, s.owner, projectData("Personal"), NOW);
    if (isError(personal)) throw new Error(personal.error);
    const up = await presignUpload(s.store, storageConfig, s.owner, {
      mime: "image/png", sizeBytes: 10, workspaceId: s.wsId,
      projectId: personal.id,
    }, NOW);
    expect(isError(up)).toBe(false);
    if (!isError(up)) {
      expect(s.store.media.find((m) => m.id === up.assetId)?.projectId).toBeNull();
    }
    // Schedule entry in workspace cannot link a personal project.
    const post = await createScheduledPost(
      s.store, storageConfig, s.owner,
      postInput({ projectId: personal.id }), false, NOW, s.wsId);
    expect(!isError(post) && post.post.projectId).toBeNull();
  });
});

describe("brand kit", () => {
  it("owner sets colours/defaults/logo; editors/viewers cannot", async () => {
    const s = await setup(storageConfig);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    const byEditor = await updateWorkspace(s.store, storageConfig, s.editor, s.wsId, {
      brand: { accentColor: "#22cc88" },
    }, NOW);
    expect(isError(byEditor) && byEditor.status).toBe(403);

    const bad = await updateWorkspace(s.store, storageConfig, s.owner, s.wsId, {
      brand: { accentColor: "green" },
    }, NOW);
    expect(isError(bad) && bad.status).toBe(400);
    const badTemplate = await updateWorkspace(s.store, storageConfig, s.owner, s.wsId, {
      brand: { defaultTemplate: "nope" },
    }, NOW);
    expect(isError(badTemplate) && badTemplate.status).toBe(400);

    // Logo must be a workspace image asset.
    const personalUp = await presignUpload(s.store, storageConfig, s.owner, {
      mime: "image/png", sizeBytes: 10, licence: { name: "mine.png" },
    }, NOW);
    if (isError(personalUp)) throw new Error(personalUp.error);
    const wrongScope = await updateWorkspace(s.store, storageConfig, s.owner, s.wsId, {
      brand: { logoAssetId: personalUp.assetId },
    }, NOW);
    expect(isError(wrongScope) && wrongScope.status).toBe(400);

    const wsUp = await presignUpload(s.store, storageConfig, s.owner, {
      mime: "image/png", sizeBytes: 99, workspaceId: s.wsId,
      licence: { name: "brand-logo.png" },
    }, NOW);
    if (isError(wsUp)) throw new Error(wsUp.error);
    const saved = await updateWorkspace(s.store, storageConfig, s.owner, s.wsId, {
      name: "Renamed Team",
      brand: {
        logoAssetId: wsUp.assetId,
        primaryColor: "#111111", accentColor: "#22CC88",
        defaultCaptionStyle: "karaoke", defaultTemplate: "news-flash",
      },
    }, NOW);
    expect(isError(saved)).toBe(false);
    if (!isError(saved)) {
      expect(saved.name).toBe("Renamed Team");
      expect(saved.brandKit).toEqual({
        logo: {
          assetId: wsUp.assetId, name: "brand-logo.png",
          mime: "image/png", sizeBytes: 99,
        },
        primaryColor: "#111111", accentColor: "#22cc88",
        defaultCaptionStyle: "karaoke", defaultTemplate: "news-flash",
      });
    }
    // Clearing works field by field.
    const cleared = await updateWorkspace(s.store, storageConfig, s.owner, s.wsId, {
      brand: { logoAssetId: null, accentColor: null },
    }, NOW);
    expect(!isError(cleared) && cleared.brandKit.logo).toBeNull();
    expect(!isError(cleared) && cleared.brandKit.accentColor).toBeNull();
    expect(!isError(cleared) && cleared.brandKit.primaryColor).toBe("#111111");
  });
});

describe("personal scope regression", () => {
  it("personal projects/schedule/media behave exactly as before workspaces", async () => {
    const s = await setup(storageConfig);
    await inviteAndAccept(s, "editor@example.com", "editor", s.editor as never);
    const mine = await createCloudProject(
      s.store, storageConfig, s.owner, projectData("Mine"), NOW);
    if (isError(mine)) throw new Error(mine.error);
    expect(mine.workspaceId).toBeNull();
    // Workspace co-member has no access to personal rows.
    expect(isError(await getCloudProject(s.store, s.editor, mine.id))).toBe(true);
    expect(isError(await updateCloudProject(s.store, s.editor, mine.id, projectData(), NOW))).toBe(true);
    expect(isError(await deleteCloudProject(s.store, s.editor, mine.id))).toBe(true);
    const list = await listCloudProjects(s.store, s.owner);
    expect(!isError(list) && list.map((p) => p.id)).toEqual([mine.id]);
    // Workspace list does not leak personal rows.
    const wsList = await listCloudProjects(s.store, s.owner, s.wsId);
    expect(!isError(wsList) && wsList).toHaveLength(0);

    const post = await createScheduledPost(
      s.store, storageConfig, s.owner, postInput(), false, NOW);
    expect(!isError(post) && post.post.workspaceId).toBeNull();
    const wsPosts = await listScheduledPosts(s.store, s.owner, s.wsId);
    expect(!isError(wsPosts) && wsPosts).toHaveLength(0);

    const up = await presignUpload(s.store, storageConfig, s.owner, {
      mime: "image/png", sizeBytes: 10,
    }, NOW);
    if (isError(up)) throw new Error(up.error);
    const dl = await presignDownload(s.store, storageConfig, s.editor, up.assetId, NOW);
    expect(isError(dl) && dl.status).toBe(404);
  });
});
