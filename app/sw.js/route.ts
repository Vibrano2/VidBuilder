import { buildServiceWorkerSource } from "@/lib/pwa/service-worker";

// The service worker source is static per deploy; force-static keeps it
// a plain file-like response. no-cache (below) makes browsers check for
// a new worker on every navigation/update check, so deploys are seen.
export const dynamic = "force-static";

export function GET() {
  return new Response(buildServiceWorkerSource(), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
