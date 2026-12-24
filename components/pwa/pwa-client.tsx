"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Download, RefreshCw, Share, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  INSTALL_DISMISSED_KEY,
  isIosDevice,
  isStandaloneDisplay,
  shouldOfferInstall,
} from "@/lib/pwa/logic";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readDismissedAt(): number | null {
  try {
    const raw = window.localStorage.getItem(INSTALL_DISMISSED_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

const noopSubscribe = () => () => undefined;

function standaloneNow(): boolean {
  return isStandaloneDisplay({
    displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
    navigatorStandalone: (window.navigator as { standalone?: boolean }).standalone,
  });
}

/**
 * PWA shell UI (Slice 8), mounted once in the root layout:
 * - registers /sw.js in production only (never in dev, so HMR and the
 *   OTP/auth flows are untouched while developing);
 * - "Update available" prompt: a waiting worker only activates when the
 *   user accepts, then the page reloads once — no stale-shell trap and
 *   no surprise reload mid-edit;
 * - dismissible install offer (native prompt where available, manual
 *   Add-to-Home-Screen instructions on iOS), re-offered at most every
 *   14 days after dismissal and never when already installed;
 * - offline indicator while the connection is down.
 */
export function PwaClient() {
  const [online, setOnline] = useState(true);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosDismissed, setIosDismissed] = useState(false);
  // iOS has no beforeinstallprompt: eligibility is read from the browser
  // environment (false during SSR), dismissal is component state.
  const iosEligible = useSyncExternalStore(
    noopSubscribe,
    () =>
      isIosDevice(window.navigator.userAgent, window.navigator.maxTouchPoints) &&
      shouldOfferInstall({
        dismissedAt: readDismissedAt(),
        now: Date.now(),
        standalone: standaloneNow(),
        canPrompt: true,
      }),
    () => false,
  );
  const showIosHelp = iosEligible && !iosDismissed;
  const [updateReady, setUpdateReady] = useState(false);
  const waitingWorker = useRef<ServiceWorker | null>(null);
  const reloading = useRef(false);

  // Offline indicator.
  useEffect(() => {
    const sync = () => setOnline(window.navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  // Service worker registration + update detection (production only).
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in window.navigator)) return;
    if (!window.isSecureContext) return;

    let registration: ServiceWorkerRegistration | null = null;
    const onControllerChange = () => {
      if (reloading.current) return;
      reloading.current = true;
      window.location.reload();
    };
    const watchWorker = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        // Installed while an older worker still controls the page = update.
        if (worker.state === "installed" && window.navigator.serviceWorker.controller) {
          waitingWorker.current = worker;
          setUpdateReady(true);
        }
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        registration?.update().catch(() => undefined);
      }
    };

    window.navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        registration = reg;
        if (reg.waiting && window.navigator.serviceWorker.controller) {
          waitingWorker.current = reg.waiting;
          setUpdateReady(true);
        }
        reg.addEventListener("updatefound", () => watchWorker(reg.installing));
      })
      .catch(() => {
        // Registration failure (e.g. unsupported) must never break the app.
      });
    window.navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Install offer.
  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      if (
        shouldOfferInstall({
          dismissedAt: readDismissedAt(),
          now: Date.now(),
          standalone: standaloneNow(),
          canPrompt: true,
        })
      ) {
        setInstallEvent(event as BeforeInstallPromptEvent);
      }
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setIosDismissed(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismissInstall = useCallback(() => {
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
    } catch {
      // Storage unavailable (private mode): just hide for this session.
    }
    setInstallEvent(null);
    setIosDismissed(true);
  }, []);

  const acceptInstall = useCallback(async () => {
    if (!installEvent) return;
    const event = installEvent;
    setInstallEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "dismissed") dismissInstall();
    } catch {
      // Prompt unavailable after all; do not nag.
      dismissInstall();
    }
  }, [installEvent, dismissInstall]);

  const acceptUpdate = useCallback(() => {
    setUpdateReady(false);
    // controllerchange listener reloads once the new worker takes over.
    waitingWorker.current?.postMessage({ type: "SKIP_WAITING" });
  }, []);

  if (online && !installEvent && !showIosHelp && !updateReady) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4">
      {!online && (
        <p
          role="status"
          className="vb-toast pointer-events-auto flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm text-card-foreground shadow-lg"
        >
          <WifiOff className="h-4 w-4" aria-hidden />
          Offline — local projects and the schedule still work. Sign-in,
          cloud sync, AI and billing need a connection.
        </p>
      )}

      {updateReady && (
        <div className="vb-toast pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg">
          <RefreshCw className="h-5 w-5 shrink-0" aria-hidden />
          <p className="text-sm">
            A new version of VidBuilder is ready. Reload to update — your
            local projects stay on this device.
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" onClick={acceptUpdate}>
              Update
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Dismiss update notice"
              onClick={() => setUpdateReady(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {installEvent && (
        <div className="vb-toast pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg">
          <Download className="h-5 w-5 shrink-0" aria-hidden />
          <p className="text-sm">
            Install VidBuilder for quick access. The editor&apos;s local
            mode works offline; cloud features still need a connection.
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" onClick={acceptInstall}>
              Install
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Dismiss install offer"
              onClick={dismissInstall}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {showIosHelp && !installEvent && (
        <div className="vb-toast pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg">
          <Share className="h-5 w-5 shrink-0" aria-hidden />
          <p className="text-sm">
            Install VidBuilder: tap Share, then &ldquo;Add to Home
            Screen&rdquo;. Local projects then work offline; cloud
            features still need a connection.
          </p>
          <Button
            size="icon"
            variant="ghost"
            className="shrink-0"
            aria-label="Dismiss install instructions"
            onClick={dismissInstall}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
