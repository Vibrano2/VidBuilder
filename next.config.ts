import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output for the cPanel/Passenger deploy (see README
  // "cPanel standalone deploy"): `next build` emits .next/standalone
  // with a self-contained server.js + traced node_modules, so the
  // deploy tree needs no `npm install` on the host. Dev and CI are
  // unaffected (dev ignores it; CI just builds).
  output: "standalone",
  // PWA (Slice 8): the service worker and manifest must never be served
  // stale from an HTTP cache, or deploys/updates would be invisible.
  // (app/sw.js/route.ts sets the same headers; this covers CDNs that
  // honour config headers over route headers.)
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default nextConfig;
