"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, GraduationCap, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/editor/types";
import {
  applyOnboardingSignals,
  completeOnboarding,
  dismissOnboarding,
  freshOnboardingState,
  loadLocalOnboarding,
  mergeOnboardingStates,
  onboardingProgress,
  onboardingStatesEqual,
  parseOnboardingState,
  replayOnboarding,
  saveLocalOnboarding,
  shouldAutoShowOnboarding,
  startOnboarding,
  type OnboardingState,
} from "@/lib/onboarding/logic";

const STEPS = [
  {
    key: "scriptEdited",
    title: "Edit the script",
    hint: "Open the sample and replace its words with your own — each sentence becomes a scene. Writing your own script from blank counts too.",
  },
  {
    key: "mediaAdded",
    title: "Add a voice or visuals",
    hint: "Upload a voiceover in Audio, or add an image/video to a scene (upload or stock search).",
  },
  {
    key: "exported",
    title: "Export your first MP4",
    hint: "Use the Export panel. Rendering happens in your browser; the sample exports even before you add media.",
  },
] as const;

/**
 * Slice 9 first-run guide: sample project + 3-step checklist to first
 * export. Progress is detected from real editor actions (see
 * lib/onboarding/logic.ts), persisted in localStorage signed-out and
 * synced to the account (merged, never nagging after dismissal or
 * completion) when signed in. `openSignal` increments when a help /
 * empty-state entry point asks to (re)open it — explicit replay.
 */
export function OnboardingPanel({
  project,
  exported,
  hasProjects,
  loading,
  userId,
  openSignal,
  onOpenSample,
}: {
  project: Project | null;
  exported: boolean;
  hasProjects: boolean;
  loading: boolean;
  userId: string | null;
  openSignal: number;
  /** Open (or create) the sample project; returns its project id. */
  onOpenSample: (sampleProjectId: string | null) => Promise<string | null>;
}) {
  const [state, setState] = useState<OnboardingState>(() => freshOnboardingState(0));
  const [loaded, setLoaded] = useState(false);
  const [visible, setVisible] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [openingSample, setOpeningSample] = useState(false);
  const stateRef = useRef(state);
  const explicitRef = useRef(false);
  const decidedRef = useRef(false);
  const handledSignalRef = useRef(0);
  const syncedForRef = useRef<string | null>(null);

  const persist = useCallback(
    (next: OnboardingState, opts: { replay?: boolean } = {}) => {
      stateRef.current = next;
      setState(next);
      saveLocalOnboarding(window.localStorage, next);
      if (!userId) return;
      fetch("/api/onboarding", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: next, replay: opts.replay === true }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          const remote = parseOnboardingState((await res.json()).state);
          // Adopt the server merge (e.g. dismissed on another device)
          // without re-PUTting it.
          if (remote && !onboardingStatesEqual(remote, stateRef.current)) {
            stateRef.current = remote;
            setState(remote);
            saveLocalOnboarding(window.localStorage, remote);
            if (
              !explicitRef.current &&
              (remote.status === "dismissed" || remote.status === "completed")
            ) {
              setVisible(false);
            }
          }
          setSyncNote("");
        })
        .catch(() =>
          setSyncNote(
            "Account sync is unavailable right now — guide progress is saved in this browser and will merge on a later sign-in.",
          ),
        );
    },
    [userId],
  );

  // Load local state once (localStorage is browser-only).
  useEffect(() => {
    const local = loadLocalOnboarding(window.localStorage);
    if (local) {
      stateRef.current = local;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState(local);
    }
    setLoaded(true);
  }, []);

  // First-run decision, once local state and the project list are known:
  // auto-show only for genuine first runs / in-progress guides.
  useEffect(() => {
    if (!loaded || loading || decidedRef.current) return;
    decidedRef.current = true;
    if (shouldAutoShowOnboarding(stateRef.current, { hasProjects })) {
      setVisible(true);
    }
  }, [loaded, loading, hasProjects]);

  // On sign-in: merge this device's state with the account's, adopt the
  // merge locally, and push it back only if the account is behind.
  useEffect(() => {
    if (!loaded || !userId || syncedForRef.current === userId) return;
    syncedForRef.current = userId;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/onboarding");
        if (!res.ok) throw new Error(String(res.status));
        const remote = parseOnboardingState((await res.json()).state);
        if (cancelled) return;
        const merged = remote
          ? mergeOnboardingStates(stateRef.current, remote)
          : stateRef.current;
        if (!onboardingStatesEqual(merged, stateRef.current)) {
          stateRef.current = merged;
          setState(merged);
          saveLocalOnboarding(window.localStorage, merged);
        }
        if (
          !explicitRef.current &&
          (merged.status === "dismissed" || merged.status === "completed")
        ) {
          setVisible(false);
        } else if (merged.status === "in-progress") {
          // Resume a guide started on another device.
          setVisible(true);
        }
        if (!onboardingStatesEqual(merged, remote)) persist(merged);
        else setSyncNote("");
      } catch {
        if (!cancelled) {
          setSyncNote(
            "Account sync is unavailable right now — guide progress is saved in this browser and will merge on a later sign-in.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loaded, userId, persist]);

  // Explicit help / empty-state / ?onboarding=1 entry: replay the guide.
  useEffect(() => {
    if (!loaded || openSignal === 0 || handledSignalRef.current === openSignal) return;
    handledSignalRef.current = openSignal;
    explicitRef.current = true;
    decidedRef.current = true;
    setVisible(true);
    persist(replayOnboarding(stateRef.current), { replay: true });
  }, [loaded, openSignal, persist]);

  // Detect real progress (script edited, media added, export finished).
  useEffect(() => {
    if (!loaded) return;
    const next = applyOnboardingSignals(stateRef.current, { project, exported });
    if (next !== stateRef.current) persist(next);
  }, [loaded, project, exported, persist]);

  if (!loaded || !visible) return null;

  const progress = onboardingProgress(state.steps);
  const finished = state.steps.exported;

  const openSample = async () => {
    setOpeningSample(true);
    try {
      const id = await onOpenSample(stateRef.current.sampleProjectId);
      persist(startOnboarding(stateRef.current, id));
    } finally {
      setOpeningSample(false);
    }
  };

  const dismiss = () => {
    explicitRef.current = false;
    setVisible(false);
    persist(dismissOnboarding(stateRef.current));
  };

  const done = () => {
    explicitRef.current = false;
    setVisible(false);
    persist(completeOnboarding(stateRef.current));
  };

  return (
    <section
      aria-label="Getting started guide"
      className="vb-toast mb-4 space-y-3 rounded-lg border border-primary/40 bg-muted/30 p-4"
    >
      <div className="flex items-start gap-3">
        <GraduationCap className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">
            {finished
              ? "First export done — guide complete"
              : "Make your first short in 3 steps"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {finished
              ? "You have exported an MP4. Download the packaging text in the editor, then plan the post in the schedule planner — VidBuilder does not post it for you."
              : "Start from the sample project (clearly labelled, fully editable, yours to delete) or use your own project — steps tick off as you really do them. Dismiss this any time; it will not nag you again, and Help reopens it."}
          </p>
        </div>
        <button aria-label="Dismiss guide" onClick={dismiss}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={progress.done}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-label="Guide progress"
      >
        <div
          className="h-full bg-primary transition-all"
          style={{ width: `${(progress.done / progress.total) * 100}%` }}
        />
      </div>

      <ol className="space-y-2">
        {STEPS.map((step, i) => {
          const stepDone = state.steps[step.key];
          return (
            <li key={step.key} className="flex items-start gap-2 text-sm">
              {stepDone ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <span>
                <span className={stepDone ? "font-medium line-through opacity-70" : "font-medium"}>
                  {i + 1}. {step.title}
                </span>
                {!stepDone && (
                  <span className="block text-muted-foreground">{step.hint}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        {!finished && (
          <Button size="sm" onClick={openSample} disabled={openingSample}>
            {openingSample
              ? "Opening sample…"
              : state.sampleProjectId
                ? "Open the sample project"
                : "Start with the sample project"}
          </Button>
        )}
        {finished && (
          <>
            <Button size="sm" onClick={done}>
              Done
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/schedule">Plan the post</Link>
            </Button>
          </>
        )}
        {!finished && (
          <Button size="sm" variant="ghost" onClick={dismiss}>
            Skip guide
          </Button>
        )}
        <span className="text-xs text-muted-foreground">
          {progress.done}/{progress.total} done ·{" "}
          {userId
            ? "progress syncs to your account"
            : "progress saves in this browser; sign in to sync it to your account"}
        </span>
      </div>
      {syncNote && <p className="text-xs text-muted-foreground">{syncNote}</p>}
    </section>
  );
}
