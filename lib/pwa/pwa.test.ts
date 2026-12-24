import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CURRENT_CACHES,
  INSTALL_REPROMPT_MS,
  MANIFEST_ICONS,
  OFFLINE_PAGES,
  PRECACHE_URLS,
  SW_VERSION,
  buildManifest,
  classifyRequest,
  isIosDevice,
  isStandaloneDisplay,
  shouldOfferInstall,
} from "./logic";
import { buildServiceWorkerSource } from "./service-worker";

const ORIGIN = "https://vidbuilder.example";
const classify = (url: string, over: Partial<Parameters<typeof classifyRequest>[0]> = {}) =>
  classifyRequest({
    url: url.startsWith("http") ? url : `${ORIGIN}${url}`,
    method: "GET",
    mode: "cors",
    destination: "",
    origin: ORIGIN,
    ...over,
  });
const navigate = (url: string) => classify(url, { mode: "navigate", destination: "document" });

describe("manifest", () => {
  const manifest = buildManifest();

  it("is installable-shaped: name, standalone, start_url, colours", () => {
    expect(manifest.name).toBe("VidBuilder");
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/editor");
    expect(manifest.scope).toBe("/");
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.description).toMatch(/offline/i);
  });

  it("ships 192 + 512 any icons and a 512 maskable icon", () => {
    expect(MANIFEST_ICONS).toContainEqual(
      expect.objectContaining({ sizes: "192x192", purpose: "any", type: "image/png" }),
    );
    expect(MANIFEST_ICONS).toContainEqual(
      expect.objectContaining({ sizes: "512x512", purpose: "any", type: "image/png" }),
    );
    expect(MANIFEST_ICONS).toContainEqual(
      expect.objectContaining({ sizes: "512x512", purpose: "maskable", type: "image/png" }),
    );
  });

  it("every manifest icon exists on disk as a PNG of the declared size", () => {
    for (const icon of MANIFEST_ICONS) {
      const file = path.join(process.cwd(), "public", icon.src);
      const bytes = readFileSync(file);
      // PNG signature + IHDR width/height.
      expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const [w, h] = icon.sizes.split("x").map(Number);
      expect(bytes.readUInt32BE(16)).toBe(w);
      expect(bytes.readUInt32BE(20)).toBe(h);
    }
    const apple = readFileSync(path.join(process.cwd(), "public/icons/apple-touch-icon.png"));
    expect(apple.readUInt32BE(16)).toBe(180);
    expect(apple.readUInt32BE(20)).toBe(180);
  });

  it("shortcuts point at real app routes", () => {
    expect(manifest.shortcuts.map((s) => s.url)).toEqual(["/editor", "/schedule"]);
  });
});

describe("classifyRequest (service worker cache rules)", () => {
  it("never caches API traffic: auth/OTP, billing, projects, AI, webhooks", () => {
    for (const url of [
      "/api/auth/me",
      "/api/auth/request-code",
      "/api/auth/verify",
      "/api/auth/logout",
      "/api/billing/me",
      "/api/billing/checkout",
      "/api/billing/webhooks/stripe",
      "/api/projects",
      "/api/ai/chat",
      "/api/admin/analytics",
      "/api",
    ]) {
      expect(classify(url), url).toBe("network-only");
    }
  });

  it("never intercepts non-GET, cross-origin, RSC payloads or the SW itself", () => {
    expect(classify("/editor", { method: "POST", mode: "navigate" })).toBe("network-only");
    expect(classify("https://images.pexels.com/photo.jpg", { destination: "image" })).toBe(
      "network-only",
    );
    expect(classify("https://checkout.stripe.com/pay", { mode: "navigate" })).toBe("network-only");
    expect(classify("/editor?_rsc=abc123")).toBe("network-only");
    expect(classify("/sw.js", { destination: "script" })).toBe("network-only");
    expect(classify("not a url")).toBe("network-only");
  });

  it("cache-first only for hashed build assets and own icons", () => {
    expect(classify("/_next/static/chunks/main-abc123.js", { destination: "script" })).toBe(
      "cache-first",
    );
    expect(classify("/_next/static/css/app-def456.css", { destination: "style" })).toBe(
      "cache-first",
    );
    expect(classify("/icons/icon-192.png", { destination: "image" })).toBe("cache-first");
  });

  it("network-first with cache only for offline-capable page shells", () => {
    for (const page of OFFLINE_PAGES) {
      expect(navigate(page), page).toBe("network-first-cache");
    }
    expect(classify("/manifest.webmanifest")).toBe("network-first-cache");
  });

  it("account/pricing navigations are network-first and never stored", () => {
    for (const page of ["/login", "/billing", "/admin", "/workspaces", "/pricing"]) {
      expect(navigate(page), page).toBe("network-first-nocache");
    }
  });

  it("precache list contains no API/auth/billing/admin URLs", () => {
    for (const url of PRECACHE_URLS) {
      expect(url).not.toMatch(/^\/api|login|billing|admin|workspaces|pricing/);
    }
    expect(PRECACHE_URLS).toContain("/editor");
    expect(PRECACHE_URLS).toContain("/offline");
    expect(PRECACHE_URLS).toContain("/manifest.webmanifest");
  });
});

describe("service worker source", () => {
  const source = buildServiceWorkerSource();

  it("embeds the tested classifier verbatim", () => {
    expect(source).toContain(classifyRequest.toString());
  });

  it("uses versioned caches and deletes older VidBuilder caches on activate", () => {
    for (const cache of CURRENT_CACHES) expect(source).toContain(cache);
    expect(CURRENT_CACHES.every((c) => c.endsWith(SW_VERSION))).toBe(true);
    expect(source).toContain("caches.delete");
    expect(source).toContain("clients.claim");
  });

  it("does not skipWaiting on install; only on the user's SKIP_WAITING message", () => {
    const installBlock = source.slice(
      source.indexOf('addEventListener("install"'),
      source.indexOf('addEventListener("activate"'),
    );
    expect(installBlock).not.toContain("self.skipWaiting");
    expect(source).toContain('"SKIP_WAITING"');
    expect(source).toContain("self.skipWaiting()");
  });

  it("precaches the shell and discovers hashed assets from its HTML", () => {
    for (const url of PRECACHE_URLS) expect(source).toContain(url);
    expect(source).toContain("/_next/static/");
    expect(source).toContain('"/offline"');
  });

  it("only stores successful same-origin responses", () => {
    expect(source).toContain('response.status === 200');
    expect(source).toContain('response.type !== "opaque"');
  });
});

describe("install prompt policy", () => {
  const now = 1_800_000_000_000;

  it("offers when never dismissed and not installed", () => {
    expect(shouldOfferInstall({ dismissedAt: null, now, standalone: false, canPrompt: true })).toBe(
      true,
    );
  });

  it("does not nag: dismissal suppresses the offer for 14 days", () => {
    expect(
      shouldOfferInstall({ dismissedAt: now - 1000, now, standalone: false, canPrompt: true }),
    ).toBe(false);
    expect(
      shouldOfferInstall({
        dismissedAt: now - INSTALL_REPROMPT_MS + 1,
        now,
        standalone: false,
        canPrompt: true,
      }),
    ).toBe(false);
    expect(
      shouldOfferInstall({
        dismissedAt: now - INSTALL_REPROMPT_MS,
        now,
        standalone: false,
        canPrompt: true,
      }),
    ).toBe(true);
  });

  it("never offers when already installed or no prompt path exists", () => {
    expect(shouldOfferInstall({ dismissedAt: null, now, standalone: true, canPrompt: true })).toBe(
      false,
    );
    expect(shouldOfferInstall({ dismissedAt: null, now, standalone: false, canPrompt: false })).toBe(
      false,
    );
  });

  it("detects iOS (incl. iPadOS desktop UA) for manual instructions", () => {
    expect(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isIosDevice("Mozilla/5.0 (Linux; Android 14)", 5)).toBe(false);
  });

  it("detects standalone display via media query or iOS navigator flag", () => {
    expect(isStandaloneDisplay({ displayModeStandalone: true, navigatorStandalone: undefined })).toBe(true);
    expect(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: true })).toBe(true);
    expect(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: undefined })).toBe(false);
  });
});
