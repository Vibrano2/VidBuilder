import { describe, expect, it } from "vitest";
import { getConfig } from "./config";
import { MemoryStore } from "./memory-store";
import { requestOtp, userFromSessionToken, verifyOtp, sha256 } from "./auth";
import type { Mailer } from "./mailer";
import {
  checkExportQuota, createCloudProject, duplicateCloudProject, isError,
  presignDownload, presignUpload, recordExport, updateCloudProject,
} from "./services";
import { validateProjectData } from "./validate";
import { presignUrl } from "./storage";
import { emptyProject } from "@/lib/editor/types";

const baseEnv = {
  DATABASE_URL: "postgres://x", RESEND_API_KEY: "test", EMAIL_FROM: "VidBuilder <login@example.com>",
};
const config = getConfig(baseEnv);
const storageConfig = getConfig({
  ...baseEnv,
  STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
  STORAGE_BUCKET: "vidbuilder",
  STORAGE_ACCESS_KEY_ID: "AKIDEXAMPLE",
  STORAGE_SECRET_ACCESS_KEY: "secret-example",
});

function mockMailer() {
  const sent: { email: string; code: string }[] = [];
  const mailer: Mailer = { async sendOtp(email, code) { sent.push({ email, code }); }, async sendScheduleReminder() {}, async sendWorkspaceInvite() {} };
  return { mailer, sent };
}
const t0 = new Date("2026-12-23T12:00:00Z");
const plus = (ms: number) => new Date(t0.getTime() + ms);

async function signIn(store: MemoryStore, email: string) {
  const { mailer, sent } = mockMailer();
  await requestOtp(store, config, mailer, email, "1.2.3.4", t0);
  const res = await verifyOtp(store, config, email, sent[0].code, plus(1000));
  if ("error" in res) throw new Error(res.error);
  return res;
}

describe("OTP lifecycle", () => {
  it("sends a hashed code, verifies, creates session; code is single-use", async () => {
    const store = new MemoryStore();
    const { mailer, sent } = mockMailer();
    expect(await requestOtp(store, config, mailer, "A@Example.com", "1.1.1.1", t0)).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].code).toMatch(/^\d{6}$/);
    expect(store.otps[0].codeHash).toBe(sha256(`a@example.com:${sent[0].code}`));
    expect(store.otps[0].codeHash).not.toContain(sent[0].code);

    const res = await verifyOtp(store, config, "a@example.com", sent[0].code, plus(5000));
    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.user.email).toBe("a@example.com");
      const viaSession = await userFromSessionToken(store, config, res.sessionToken, plus(6000));
      expect(viaSession?.id).toBe(res.user.id);
      expect(store.sessions[0].tokenHash).toBe(sha256(res.sessionToken));
    }
    const again = await verifyOtp(store, config, "a@example.com", sent[0].code, plus(7000));
    expect("error" in again && again.status).toBe(401);
  });

  it("rejects expired codes and caps attempts", async () => {
    const store = new MemoryStore();
    const { mailer, sent } = mockMailer();
    await requestOtp(store, config, mailer, "b@example.com", "1.1.1.1", t0);
    const expired = await verifyOtp(store, config, "b@example.com", sent[0].code, plus(11 * 60 * 1000));
    expect("error" in expired && expired.status).toBe(401);

    const store2 = new MemoryStore();
    const m2 = mockMailer();
    await requestOtp(store2, config, m2.mailer, "b@example.com", "1.1.1.1", t0);
    const wrong = m2.sent[0].code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await verifyOtp(store2, config, "b@example.com", wrong, plus(1000 + i));
    const locked = await verifyOtp(store2, config, "b@example.com", m2.sent[0].code, plus(2000));
    expect("error" in locked && locked.status).toBe(401);
  });

  it("enforces resend cooldown and hourly rate limits", async () => {
    const store = new MemoryStore();
    const { mailer } = mockMailer();
    await requestOtp(store, config, mailer, "c@example.com", "1.1.1.1", t0);
    const tooSoon = await requestOtp(store, config, mailer, "c@example.com", "1.1.1.1", plus(30_000));
    expect("error" in tooSoon && tooSoon.status).toBe(429);
    for (let i = 1; i < 5; i++) {
      await requestOtp(store, config, mailer, "c@example.com", "1.1.1.1", plus(i * 61_000));
    }
    const overHourly = await requestOtp(store, config, mailer, "c@example.com", "1.1.1.1", plus(5 * 61_000));
    expect("error" in overHourly && overHourly.status).toBe(429);
  });

  it("fails closed 503 when email is unconfigured, creating nothing", async () => {
    const store = new MemoryStore();
    const res = await requestOtp(store, config, null, "d@example.com", "1.1.1.1", t0);
    expect("error" in res && res.status).toBe(503);
    expect(store.otps).toHaveLength(0);
    expect(store.users).toHaveLength(0);
  });

  it("invite-only beta: generic response, no code for non-listed; listed works", async () => {
    const beta = getConfig({ ...baseEnv, BETA_ALLOWLIST: "invited@example.com" });
    const store = new MemoryStore();
    const { mailer, sent } = mockMailer();
    const outsider = await requestOtp(store, beta, mailer, "outsider@example.com", "1.1.1.1", t0);
    expect(outsider).toEqual({ ok: true }); // same shape as success — no enumeration
    expect(sent).toHaveLength(0);
    expect(store.otps).toHaveLength(0);
    const verify = await verifyOtp(store, beta, "outsider@example.com", "123456", t0);
    expect("error" in verify && verify.status).toBe(403);
    await requestOtp(store, beta, mailer, "invited@example.com", "1.1.1.1", t0);
    expect(sent).toHaveLength(1);
  });

  it("suspended users get no code and existing sessions stop working", async () => {
    const store = new MemoryStore();
    const { user, sessionToken } = await signIn(store, "e@example.com");
    await store.setSuspended(user.id, true, "abuse");
    expect(await userFromSessionToken(store, config, sessionToken, plus(10_000))).toBeNull();
    const { mailer, sent } = mockMailer();
    const res = await requestOtp(store, config, mailer, "e@example.com", "1.1.1.1", plus(120_000));
    expect(res).toEqual({ ok: true });
    expect(sent).toHaveLength(0);
  });

  it("admin emails get admin role", async () => {
    const adminCfg = getConfig({ ...baseEnv, ADMIN_EMAILS: "boss@example.com" });
    const store = new MemoryStore();
    const { mailer, sent } = mockMailer();
    await requestOtp(store, adminCfg, mailer, "boss@example.com", "1.1.1.1", t0);
    const res = await verifyOtp(store, adminCfg, "boss@example.com", sent[0].code, plus(1000));
    expect(!("error" in res) && res.user.role).toBe("admin");
  });
});

describe("cloud projects: owner-scoping, validation, quotas", () => {
  it("IDOR: another user cannot read/update/delete/duplicate", async () => {
    const store = new MemoryStore();
    const a = (await signIn(store, "a@example.com")).user;
    const b = (await signIn(store, "b@example.com")).user;
    const created = await createCloudProject(store, config, a, emptyProject(), t0);
    expect(isError(created)).toBe(false);
    if (isError(created)) return;
    expect(await store.getProject(b.id, created.id)).toBeNull();
    expect(isError(await updateCloudProject(store, b, created.id, emptyProject(), t0))).toBe(true);
    expect(await store.deleteProject(b.id, created.id)).toBe(false);
    expect(isError(await duplicateCloudProject(store, config, b, created.id, t0))).toBe(true);
    expect(await store.listProjects(b.id)).toHaveLength(0);
    const dup = await duplicateCloudProject(store, config, a, created.id, t0);
    expect(!isError(dup) && dup.title).toContain("(copy)");
  });

  it("validates project shape and size", () => {
    expect("error" in validateProjectData(null)).toBe(true);
    expect("error" in validateProjectData({ ...emptyProject(), scenes: [{ bad: true }] })).toBe(true);
    expect("error" in validateProjectData({ ...emptyProject(), script: "x".repeat(600_000) })).toBe(true);
    expect("error" in validateProjectData(emptyProject())).toBe(false);
  });

  it("enforces max projects quota", async () => {
    const store = new MemoryStore();
    const small = getConfig({ ...baseEnv, QUOTA_MAX_PROJECTS: "2" });
    const a = (await signIn(store, "a@example.com")).user;
    await createCloudProject(store, small, a, emptyProject(), t0);
    await createCloudProject(store, small, a, emptyProject(), t0);
    const third = await createCloudProject(store, small, a, emptyProject(), t0);
    expect(isError(third) && third.status).toBe(403);
  });
});

describe("usage quotas", () => {
  it("export quota check + record + daily reset", async () => {
    const store = new MemoryStore();
    const small = getConfig({ ...baseEnv, QUOTA_MAX_EXPORTS_PER_DAY: "2" });
    const a = (await signIn(store, "a@example.com")).user;
    expect((await checkExportQuota(store, small, a, t0)).allowed).toBe(true);
    await recordExport(store, small, a, null, "720x1280", t0);
    await recordExport(store, small, a, null, "720x1280", t0);
    expect((await checkExportQuota(store, small, a, t0)).allowed).toBe(false);
    const blocked = await recordExport(store, small, a, null, "720x1280", t0);
    expect(isError(blocked) && blocked.status).toBe(403);
    expect((await checkExportQuota(store, small, a, plus(24 * 3600 * 1000))).allowed).toBe(true);
  });

  it("export only links to owned projects", async () => {
    const store = new MemoryStore();
    const a = (await signIn(store, "a@example.com")).user;
    const b = (await signIn(store, "b@example.com")).user;
    const p = await createCloudProject(store, config, a, emptyProject(), t0);
    if (isError(p)) throw new Error("setup");
    const rec = await recordExport(store, config, b, p.id, "720x1280", t0);
    expect(!isError(rec) && rec.projectId).toBeNull();
  });
});

describe("cloud media presigning", () => {
  it("503 when storage unconfigured", async () => {
    const store = new MemoryStore();
    const a = (await signIn(store, "a@example.com")).user;
    const res = await presignUpload(store, config, a, { mime: "image/png", sizeBytes: 1000 }, t0);
    expect(isError(res) && res.status).toBe(503);
    expect(store.media).toHaveLength(0);
  });

  it("presigns owner-scoped upload, rejects bad type/size, enforces storage quota", async () => {
    const store = new MemoryStore();
    const a = (await signIn(store, "a@example.com")).user;
    const b = (await signIn(store, "b@example.com")).user;
    const ok = await presignUpload(store, storageConfig, a,
      { mime: "video/mp4", sizeBytes: 5_000_000, source: "pexels", licence: { author: "X", sourceUrl: "https://pexels.com/v/1" } }, t0);
    expect(isError(ok)).toBe(false);
    if (!isError(ok)) {
      expect(ok.uploadUrl).toContain(`users/${a.id}/`);
      expect(ok.uploadUrl).toContain("X-Amz-Signature=");
      expect(store.media[0].licence.author).toBe("X");
      const dl = await presignDownload(store, storageConfig, a, ok.assetId, t0);
      expect(!isError(dl) && dl.downloadUrl).toContain("X-Amz-Signature=");
      const idor = await presignDownload(store, storageConfig, b, ok.assetId, t0);
      expect(isError(idor) && idor.status).toBe(404);
    }
    expect(isError(await presignUpload(store, storageConfig, a, { mime: "application/x-msdownload", sizeBytes: 10 }, t0))).toBe(true);
    expect(isError(await presignUpload(store, storageConfig, a, { mime: "image/png", sizeBytes: 10 ** 12 }, t0))).toBe(true);
    const tiny = getConfig({ ...baseEnv, STORAGE_ENDPOINT: "https://acct.r2.cloudflarestorage.com", STORAGE_BUCKET: "b", STORAGE_ACCESS_KEY_ID: "k", STORAGE_SECRET_ACCESS_KEY: "s", QUOTA_MAX_STORAGE_MB: "1" });
    const over = await presignUpload(store, tiny, a, { mime: "image/png", sizeBytes: 2_000_000 }, t0);
    expect(isError(over) && over.status).toBe(403);
  });

  it("SigV4 presign is deterministic for fixed inputs", () => {
    const one = presignUrl(storageConfig, "GET", "users/u1/a.png", { now: t0, expiresInSec: 900 });
    const two = presignUrl(storageConfig, "GET", "users/u1/a.png", { now: t0, expiresInSec: 900 });
    expect(one?.url).toBe(two?.url);
    expect(one?.url).toContain("X-Amz-Credential=AKIDEXAMPLE%2F20261223%2Fauto%2Fs3%2Faws4_request");
    expect(presignUrl(config, "GET", "x")).toBeNull();
  });
});
