import { describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { getConfig } from "./config";
import {
  bulkCreateScheduledPosts, createScheduledPost, isError, sendReminder,
  updateScheduledPost,
} from "./schedule-services";
import {
  buildAuthUrl, decryptToken, encryptToken, exchangeCode, uploadToYoutube,
  youtubeStatus,
} from "./youtube";
import type { Mailer } from "./mailer";

const NOW = new Date("2026-12-23T12:00:00Z");
const config = getConfig({ DATABASE_URL: "postgres://example" });
const entry = (over: Record<string, unknown> = {}) => ({
  projectId: null, localProjectId: "local-1", projectTitle: "Rabbit Story",
  platform: "tiktok", scheduledAt: "2026-12-24T18:00:00.000Z", timezone: "Europe/Berlin",
  status: "scheduled", title: "The rabbit", caption: "It chased him", hashtags: "#history",
  notes: "", postedUrl: null, ...over,
});

async function setup() {
  const store = new MemoryStore();
  const alice = await store.createUser("alice@example.com", "user");
  const bob = await store.createUser("bob@example.com", "user");
  return { store, alice, bob };
}

describe("schedule API services", () => {
  it("creates, detects duplicate conflicts, and allows force", async () => {
    const { store, alice } = await setup();
    const first = await createScheduledPost(store, config, alice, entry(), false, NOW);
    expect(isError(first)).toBe(false);
    const dup = await createScheduledPost(store, config, alice, entry(), false, NOW);
    expect(isError(dup) && dup.status).toBe(409);
    const forced = await createScheduledPost(store, config, alice, entry(), true, NOW);
    expect(isError(forced)).toBe(false);
    expect(await store.listScheduledPosts(alice.id)).toHaveLength(2);
  });

  it("owner-scoping: another user cannot read/update/delete (IDOR)", async () => {
    const { store, alice, bob } = await setup();
    const created = await createScheduledPost(store, config, alice, entry(), false, NOW);
    if (isError(created)) throw new Error("setup failed");
    expect(await store.getScheduledPost(bob.id, created.post.id)).toBeNull();
    const upd = await updateScheduledPost(store, bob, created.post.id, entry({ title: "hacked" }), true, NOW);
    expect(isError(upd) && upd.status).toBe(404);
    expect(await store.deleteScheduledPost(bob.id, created.post.id)).toBe(false);
    // Cross-user project reference is dropped, not linked.
    const aliceProject = await store.createProject(alice.id, "P", "faceless-story", {}, NOW);
    const bobs = await createScheduledPost(store, config, bob, entry({ projectId: aliceProject.id }), false, NOW);
    if (isError(bobs)) throw new Error("create failed");
    expect(bobs.post.projectId).toBeNull();
  });

  it("rejects invalid transitions and past scheduled times", async () => {
    const { store, alice } = await setup();
    const past = await createScheduledPost(store, config, alice, entry({ scheduledAt: "2026-12-23T11:00:00Z" }), false, NOW);
    expect(isError(past) && past.status).toBe(400);
    const created = await createScheduledPost(store, config, alice, entry({ status: "posted", postedUrl: "https://tiktok.com/@x/video/1" }), false, NOW);
    if (isError(created)) throw new Error("setup failed");
    const bad = await updateScheduledPost(store, alice, created.post.id, entry({ status: "scheduled" }), true, NOW);
    expect(isError(bad) && bad.status).toBe(400);
  });

  it("bulk create honours skip/replace modes", async () => {
    const { store, alice } = await setup();
    await createScheduledPost(store, config, alice, entry(), false, NOW);
    const entries = [entry(), entry({ localProjectId: "local-2", projectTitle: "Second", scheduledAt: "2026-12-25T18:00:00.000Z" })];
    const skipped = await bulkCreateScheduledPosts(store, config, alice, entries, "skip", NOW);
    if (isError(skipped)) throw new Error("bulk failed");
    expect(skipped.created).toHaveLength(1);
    expect(skipped.skipped).toBe(1);
    const replaced = await bulkCreateScheduledPosts(store, config, alice, [entry()], "replace", NOW);
    if (isError(replaced)) throw new Error("bulk failed");
    expect(replaced.replaced).toBe(1);
    expect(await store.listScheduledPosts(alice.id)).toHaveLength(2);
  });

  it("reminder fails closed without a mailer and sends with one", async () => {
    const { store, alice } = await setup();
    const created = await createScheduledPost(store, config, alice, entry(), false, NOW);
    if (isError(created)) throw new Error("setup failed");
    const noMailer = await sendReminder(store, null, alice, created.post.id);
    expect(isError(noMailer) && noMailer.status).toBe(503);
    const sent: { email: string; subject: string }[] = [];
    const mailer: Mailer = {
      async sendOtp() {},
      async sendScheduleReminder(email, subject) { sent.push({ email, subject }); },
      async sendWorkspaceInvite() {},
    };
    const ok = await sendReminder(store, mailer, alice, created.post.id);
    expect(isError(ok)).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0].email).toBe("alice@example.com");
  });
});

const ytConfig = () => getConfig({
  DATABASE_URL: "postgres://example.invalid/db",
  YOUTUBE_CLIENT_ID: "fake-client-id",
  YOUTUBE_CLIENT_SECRET: "fake-client-secret",
  YOUTUBE_REDIRECT_URI: "https://example.com/api/youtube/callback",
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
});

describe("youtube adapter", () => {
  it("fails closed when unconfigured", async () => {
    const { store, alice } = await setup();
    const config = getConfig({});
    expect(youtubeStatus(config).configured).toBe(false);
    expect(buildAuthUrl(config, "state")).toBeNull();
    const up = await uploadToYoutube(store, config, alice, {
      title: "T", description: "", tags: [], privacy: "private",
      mime: "video/mp4", bytes: new Uint8Array([1, 2, 3]),
    });
    expect(isError(up) && up.status).toBe(503);
  });

  it("builds an OAuth URL with state and upload scope, no secret", () => {
    const url = buildAuthUrl(ytConfig(), "state-123")!;
    expect(url).toContain("state=state-123");
    expect(decodeURIComponent(url)).toContain("youtube.upload");
    expect(url).not.toContain("fake-client-secret");
  });

  it("encrypts tokens at rest and round-trips", () => {
    const config = ytConfig();
    const enc = encryptToken(config, "ya29.fake-token")!;
    expect(enc).not.toContain("ya29");
    expect(decryptToken(config, enc)).toBe("ya29.fake-token");
    const wrong = getConfig({
      DATABASE_URL: "postgres://example.invalid/db",
      YOUTUBE_CLIENT_ID: "x", YOUTUBE_CLIENT_SECRET: "y",
      YOUTUBE_REDIRECT_URI: "https://example.com/cb",
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
    });
    expect(decryptToken(wrong, enc)).toBeNull();
  });

  it("exchanges code, stores only encrypted tokens, uploads resumable with publishAt", async () => {
    const { store, alice } = await setup();
    const config = ytConfig();
    const calls: { url: string; method?: string; body?: unknown }[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method, body: init?.body });
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "access-fake", refresh_token: "refresh-fake", expires_in: 3600 });
      }
      if (String(url).includes("channels")) {
        return Response.json({ items: [{ id: "chan-1", snippet: { title: "Absurdly Real" } }] });
      }
      if (String(url).includes("uploadType=resumable")) {
        return new Response(null, { status: 200, headers: { location: "https://upload.example/session" } });
      }
      if (String(url) === "https://upload.example/session") {
        return Response.json({ id: "vid-123" });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const connected = await exchangeCode(store, config, alice, "code-1", fakeFetch, NOW);
    expect(isError(connected)).toBe(false);
    const stored = await store.getYoutubeConnection(alice.id);
    expect(stored?.accessTokenEnc).not.toContain("access-fake");
    expect(stored?.refreshTokenEnc).not.toContain("refresh-fake");
    expect(stored?.channelTitle).toBe("Absurdly Real");

    const up = await uploadToYoutube(store, config, alice, {
      title: "The rabbit", description: "It chased him", tags: ["history"],
      privacy: "public", publishAt: "2026-12-24T18:00:00.000Z",
      mime: "video/mp4", bytes: new Uint8Array([1, 2, 3, 4]),
    }, fakeFetch, NOW);
    if (isError(up)) throw new Error(up.error);
    expect(up.url).toBe("https://www.youtube.com/shorts/vid-123");
    expect(up.scheduled).toBe(true);
    expect(up.privacy).toBe("private"); // publishAt forces private until then
    const initCall = calls.find((c) => c.url.includes("uploadType=resumable"));
    expect(String(initCall?.body)).toContain("2026-12-24T18:00:00.000Z");
  });

  it("maps upload refusal honestly", async () => {
    const { store, alice } = await setup();
    const config = ytConfig();
    await store.upsertYoutubeConnection({
      userId: alice.id, channelId: "c", channelTitle: "C",
      accessTokenEnc: encryptToken(config, "access-fake")!,
      refreshTokenEnc: null, tokenExpiresAt: new Date(NOW.getTime() + 3600e3),
    }, NOW);
    const fakeFetch = (async () => new Response("quota", { status: 403 })) as typeof fetch;
    const up = await uploadToYoutube(store, config, alice, {
      title: "T", description: "", tags: [], privacy: "private",
      mime: "video/mp4", bytes: new Uint8Array([1]),
    }, fakeFetch, NOW);
    expect(isError(up) && up.status).toBe(403);
    if (isError(up)) expect(up.error).toMatch(/quota|unverified/);
  });
});
