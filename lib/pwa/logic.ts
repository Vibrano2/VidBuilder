/**
 * Slice 8 (PWA) shared constants + pure decision logic.
 *
 * Single source of truth for the web app manifest (app/manifest.ts), the
 * service worker source (lib/pwa/service-worker.ts, served at /sw.js) and
 * the install-prompt UI (components/pwa/pwa-client.tsx). Everything here is
 * pure and unit-tested; `classifyRequest` is deliberately self-contained
 * (no closure over module state) because its source is embedded verbatim
 * into the service worker, so the tested logic is the shipped logic.
 */

/** Bump to invalidate every VidBuilder cache on the next SW update. */
export const SW_VERSION = "v1";

export const CACHE_PREFIX = "vidbuilder-";
export const SHELL_CACHE = `${CACHE_PREFIX}shell-${SW_VERSION}`;
export const STATIC_CACHE = `${CACHE_PREFIX}static-${SW_VERSION}`;
export const PAGES_CACHE = `${CACHE_PREFIX}pages-${SW_VERSION}`;
export const CURRENT_CACHES = [SHELL_CACHE, STATIC_CACHE, PAGES_CACHE];

/** Brand colours: dark background is oklch(0.1 0 0) in app/globals.css. */
export const THEME_COLOR = "#0a0a0a";
export const BACKGROUND_COLOR = "#0a0a0a";

export const APP_NAME = "VidBuilder";
export const APP_SHORT_NAME = "VidBuilder";
export const APP_DESCRIPTION =
  "Build short videos in your browser: script, scenes, voiceover, captions and MP4 export. Local projects work offline; cloud sync, AI assist and billing need a connection.";

/**
 * Pages whose HTML shell may be precached / cached for offline use.
 * Only static, signed-out-safe shells: the editor and schedule run in
 * local mode from IndexedDB, so they are genuinely useful offline.
 * Auth, billing, admin, workspace and pricing pages are NEVER cached
 * (account state / live prices must not go stale or leak between users
 * of a shared device).
 */
export const OFFLINE_PAGES = [
  "/",
  "/editor",
  "/schedule",
  "/offline",
  "/terms",
  "/privacy",
] as const;

/** Precached at SW install; hashed JS/CSS assets are discovered from these. */
export const PRECACHE_URLS = [
  "/",
  "/editor",
  "/schedule",
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
] as const;

export interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: "any" | "maskable";
}

export const MANIFEST_ICONS: ManifestIcon[] = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  {
    src: "/icons/icon-maskable-512.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
];

/** The web app manifest object (served by app/manifest.ts). */
export function buildManifest() {
  return {
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: APP_DESCRIPTION,
    id: "/",
    start_url: "/editor",
    scope: "/",
    display: "standalone" as const,
    orientation: "portrait" as const,
    theme_color: THEME_COLOR,
    background_color: BACKGROUND_COLOR,
    lang: "en",
    categories: ["productivity", "entertainment"],
    icons: MANIFEST_ICONS,
    shortcuts: [
      {
        name: "Open editor",
        short_name: "Editor",
        url: "/editor",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Posting schedule",
        short_name: "Schedule",
        url: "/schedule",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}

export type CacheStrategy =
  /** Never touch the cache: API, auth, billing, non-GET, cross-origin. */
  | "network-only"
  /** Immutable hashed/static assets: cache, falling back to network. */
  | "cache-first"
  /** Offline-capable page shells: fresh when online, cache when not. */
  | "network-first-cache"
  /** Other navigations: fresh only; offline falls back to /offline. */
  | "network-first-nocache";

/**
 * Decide how the service worker handles a request.
 *
 * SELF-CONTAINED BY DESIGN: this function's source is embedded into the
 * service worker (see service-worker.ts), so it must not reference any
 * module-level value. Keep the allowlist in sync with OFFLINE_PAGES —
 * a unit test asserts they match.
 */
export function classifyRequest(input: {
  url: string;
  method: string;
  mode: string;
  destination: string;
  origin: string;
}): CacheStrategy {
  if (input.method !== "GET") return "network-only";
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return "network-only";
  }
  // Cross-origin (stock photos, provider checkouts, fonts CDNs): untouched.
  if (parsed.origin !== input.origin) return "network-only";
  const path = parsed.pathname;
  // API (auth/OTP, billing, projects, AI proxies, webhooks), the SW
  // itself, and Next.js RSC payloads: never cached, never intercepted.
  if (path === "/api" || path.indexOf("/api/") === 0) return "network-only";
  if (path === "/sw.js") return "network-only";
  if (parsed.search.indexOf("_rsc=") !== -1) return "network-only";
  // Hashed build assets and our own icons: immutable enough for cache-first.
  if (path.indexOf("/_next/static/") === 0) return "cache-first";
  if (path.indexOf("/icons/") === 0) return "cache-first";
  if (path === "/manifest.webmanifest") return "network-first-cache";
  if (input.mode === "navigate") {
    const offlinePages = ["/", "/editor", "/schedule", "/offline", "/terms", "/privacy"];
    return offlinePages.indexOf(path) !== -1
      ? "network-first-cache"
      : "network-first-nocache";
  }
  // Anything else same-origin (e.g. favicon): let the browser handle it.
  return "network-only";
}

/** localStorage key recording when the install prompt was last dismissed. */
export const INSTALL_DISMISSED_KEY = "vidbuilder:pwa-install-dismissed-at";
/** Do not re-offer installation for this long after a dismissal. */
export const INSTALL_REPROMPT_MS = 14 * 24 * 60 * 60 * 1000;

export function shouldOfferInstall(input: {
  /** Epoch ms of last dismissal, or null if never dismissed. */
  dismissedAt: number | null;
  now: number;
  /** Already running as an installed app. */
  standalone: boolean;
  /** A native prompt is available, or we can show iOS instructions. */
  canPrompt: boolean;
}): boolean {
  if (input.standalone || !input.canPrompt) return false;
  if (input.dismissedAt === null) return true;
  if (!Number.isFinite(input.dismissedAt)) return true;
  return input.now - input.dismissedAt >= INSTALL_REPROMPT_MS;
}

/** iOS/iPadOS Safari has no beforeinstallprompt; show manual instructions. */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  // iPadOS 13+ reports a Macintosh UA; touch points give it away.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function isStandaloneDisplay(input: {
  displayModeStandalone: boolean;
  /** iOS Safari's non-standard navigator.standalone. */
  navigatorStandalone: boolean | undefined;
}): boolean {
  return input.displayModeStandalone || input.navigatorStandalone === true;
}
