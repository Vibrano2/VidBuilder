import type { MetadataRoute } from "next";
import { buildManifest } from "@/lib/pwa/logic";

/** Served at /manifest.webmanifest; shape lives in lib/pwa/logic.ts. */
export default function manifest(): MetadataRoute.Manifest {
  return buildManifest();
}
