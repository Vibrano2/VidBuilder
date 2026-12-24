import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Offline",
  description:
    "You are offline. VidBuilder local projects stay on your device and the editor works offline once it has loaded before.",
  robots: { index: false, follow: false },
};

/**
 * Precached by the service worker and shown when a navigation fails
 * offline and no cached shell exists for it. Deliberately dependency-
 * light (no header/account probe) so it renders from cache as-is.
 */
export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <WifiOff className="h-12 w-12 text-muted-foreground" aria-hidden />
      <h1 className="font-heading mt-6 text-3xl">You&apos;re offline</h1>
      <p className="mt-3 max-w-md leading-7 text-muted-foreground">
        This page needs a connection, or hasn&apos;t been loaded on this
        device yet. Your local projects and schedule are safe in this
        browser — the editor and schedule work offline once they have
        loaded before. Sign-in, cloud sync, AI assist and billing need a
        connection.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href="/editor">Open the editor</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/schedule">Open the schedule</Link>
        </Button>
      </div>
    </main>
  );
}
