import { normalizeProject, scenesFromScript } from "@/lib/editor/logic";
import { emptyProject, type Project } from "@/lib/editor/types";

/**
 * Slice 9 (onboarding): first-run guided flow to a first export.
 *
 * Pure state logic shared by the editor UI (localStorage when signed
 * out), the per-account API (users.onboarding_state JSONB, migration
 * 006) and the tests. Design rules:
 * - Progress is detected from real actions (script edited away from the
 *   sample text, a voiceover or scene visual added, an export finished)
 *   and is monotonic: once a step is done it stays done.
 * - Dismissal and completion are terminal for auto-showing: the guide
 *   never nags again. It can always be reopened explicitly (help /
 *   replay entry points), which is the only way back to in-progress.
 * - Local and account state merge by union, so signing in on a device
 *   where the guide was already dismissed/completed (or vice versa)
 *   never resurrects it, and steps done in either place count.
 */

export const ONBOARDING_STORAGE_KEY = "vidbuilder:onboarding:v1";

export const ONBOARDING_STATUSES = [
  "not-started",
  "in-progress",
  "dismissed",
  "completed",
] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export interface OnboardingSteps {
  /** Script written/edited (away from the untouched sample text). */
  scriptEdited: boolean;
  /** A voiceover or at least one scene visual added. */
  mediaAdded: boolean;
  /** An MP4 export finished in this browser/account. */
  exported: boolean;
}

export interface OnboardingState {
  version: 1;
  status: OnboardingStatus;
  steps: OnboardingSteps;
  /** Local project id of the sample, so reopening reuses it instead of
   *  creating duplicates. Meaningless on other devices; harmless there. */
  sampleProjectId: string | null;
  startedAt: number | null;
  dismissedAt: number | null;
  completedAt: number | null;
  updatedAt: number;
}

export function freshOnboardingState(now = Date.now()): OnboardingState {
  return {
    version: 1,
    status: "not-started",
    steps: { scriptEdited: false, mediaAdded: false, exported: false },
    sampleProjectId: null,
    startedAt: null,
    dismissedAt: null,
    completedAt: null,
    updatedAt: now,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/**
 * Validate/normalize untrusted onboarding JSON (localStorage, request
 * body, DB row). Returns null for anything that is not a recognizable
 * v1 state — callers treat null as "no state" rather than guessing.
 * Unknown extra fields are dropped; missing step flags default false.
 */
export function parseOnboardingState(raw: unknown): OnboardingState | null {
  if (!isObj(raw) || raw.version !== 1) return null;
  if (!(ONBOARDING_STATUSES as readonly string[]).includes(raw.status as string)) {
    return null;
  }
  const steps = isObj(raw.steps) ? raw.steps : {};
  return {
    version: 1,
    status: raw.status as OnboardingStatus,
    steps: {
      scriptEdited: steps.scriptEdited === true,
      mediaAdded: steps.mediaAdded === true,
      exported: steps.exported === true,
    },
    sampleProjectId:
      typeof raw.sampleProjectId === "string" && raw.sampleProjectId.length <= 128
        ? raw.sampleProjectId
        : null,
    startedAt: numOrNull(raw.startedAt),
    dismissedAt: numOrNull(raw.dismissedAt),
    completedAt: numOrNull(raw.completedAt),
    updatedAt: numOrNull(raw.updatedAt) ?? 0,
  };
}

export function serializeOnboardingState(state: OnboardingState): string {
  return JSON.stringify(state);
}

export function parseStoredOnboarding(text: string | null): OnboardingState | null {
  if (!text) return null;
  try {
    return parseOnboardingState(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Minimal storage seam so persistence logic is testable without a DOM. */
export interface OnboardingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadLocalOnboarding(
  storage: OnboardingStorage,
): OnboardingState | null {
  try {
    return parseStoredOnboarding(storage.getItem(ONBOARDING_STORAGE_KEY));
  } catch {
    return null; // storage unavailable (private mode etc.) — guide still works in-memory
  }
}

export function saveLocalOnboarding(
  storage: OnboardingStorage,
  state: OnboardingState,
): void {
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, serializeOnboardingState(state));
  } catch {
    /* best effort: in-memory state + account sync still apply */
  }
}

// ---- sample project ----

export const SAMPLE_PROJECT_TITLE = "Sample short — edit me";
/**
 * The sample script is VidBuilder's own instructional text: clearly a
 * sample, no factual claims, nothing presented as real content. Editing
 * it (any change) is what completes checklist step 1.
 */
export const SAMPLE_SCRIPT =
  "This is a sample script, here so you can see how VidBuilder works. " +
  "Each sentence becomes its own scene with captions. " +
  "Replace these words with your own story, fact, or product pitch. " +
  "Then add a voiceover or a visual, export the MP4, and your first short is ready to post.";

/** A ready-to-edit sample project: scenes split, captions on, built-in
 *  music at the -6.0 dB default. No voiceover/visual yet — adding one is
 *  checklist step 2, and the export works even without it. */
export function sampleProject(now = Date.now()): Project {
  const base = emptyProject();
  const project: Project = {
    ...base,
    title: SAMPLE_PROJECT_TITLE,
    script: SAMPLE_SCRIPT,
    scenes: scenesFromScript(SAMPLE_SCRIPT).map((scene, i) =>
      i === 0
        ? {
            ...scene,
            overlay: { text: "Sample — edit me", position: "lower-third", style: "banner" },
          }
        : scene,
    ),
    libraryMusicId: "dawn-arpeggio",
    packaging: {
      title: "Sample short (replace with your title)",
      caption: "This caption came with the VidBuilder sample project. Replace it with your own before posting.",
      hashtags: "#sample",
    },
    createdAt: now,
    updatedAt: now,
  };
  return normalizeProject(project);
}

export function isSampleProject(project: Project): boolean {
  return project.title === SAMPLE_PROJECT_TITLE && project.script === SAMPLE_SCRIPT;
}

// ---- checklist detection ----

export interface OnboardingSignals {
  /** The currently open project, if any. */
  project: Project | null;
  /** An export finished in this session (editor export success). */
  exported: boolean;
}

/**
 * Detect completed steps from real editor state. Script step: a
 * non-empty script that is not the untouched sample text (writing your
 * own from blank counts too). Media step: a voiceover or any scene
 * visual. Export step: the export-finished signal. Detection only ever
 * adds steps; applyOnboardingSignals keeps them monotonic.
 */
export function detectOnboardingSteps(signals: OnboardingSignals): OnboardingSteps {
  const p = signals.project;
  const script = p?.script.trim() ?? "";
  return {
    scriptEdited: script.length > 0 && script !== SAMPLE_SCRIPT,
    mediaAdded: Boolean(p && (p.voiceover || p.scenes.some((s) => s.media))),
    exported: signals.exported,
  };
}

export function onboardingProgress(steps: OnboardingSteps): {
  done: number;
  total: 3;
  complete: boolean;
} {
  const done = [steps.scriptEdited, steps.mediaAdded, steps.exported]
    .filter(Boolean).length;
  return { done, total: 3, complete: done === 3 };
}

/**
 * Fold freshly detected steps into the state. Steps are monotonic. When
 * the export step lands the guide is completed (that is its goal) —
 * unless the user already dismissed it, in which case dismissal stands
 * and nothing reappears.
 */
export function applyOnboardingSignals(
  state: OnboardingState,
  signals: OnboardingSignals,
  now = Date.now(),
): OnboardingState {
  const detected = detectOnboardingSteps(signals);
  const steps: OnboardingSteps = {
    scriptEdited: state.steps.scriptEdited || detected.scriptEdited,
    mediaAdded: state.steps.mediaAdded || detected.mediaAdded,
    exported: state.steps.exported || detected.exported,
  };
  const changed =
    steps.scriptEdited !== state.steps.scriptEdited ||
    steps.mediaAdded !== state.steps.mediaAdded ||
    steps.exported !== state.steps.exported;
  if (!changed) return state;
  const completesNow = steps.exported && state.status !== "dismissed";
  return {
    ...state,
    steps,
    status: completesNow ? "completed" : state.status,
    completedAt: completesNow ? (state.completedAt ?? now) : state.completedAt,
    startedAt: state.startedAt ?? now,
    updatedAt: now,
  };
}

// ---- transitions ----

export function startOnboarding(
  state: OnboardingState,
  sampleProjectId: string | null,
  now = Date.now(),
): OnboardingState {
  return {
    ...state,
    status: state.status === "completed" ? "completed" : "in-progress",
    sampleProjectId: sampleProjectId ?? state.sampleProjectId,
    startedAt: state.startedAt ?? now,
    dismissedAt: null,
    updatedAt: now,
  };
}

export function dismissOnboarding(
  state: OnboardingState,
  now = Date.now(),
): OnboardingState {
  if (state.status === "completed") return state;
  return { ...state, status: "dismissed", dismissedAt: now, updatedAt: now };
}

export function completeOnboarding(
  state: OnboardingState,
  now = Date.now(),
): OnboardingState {
  return {
    ...state,
    status: "completed",
    dismissedAt: null,
    completedAt: state.completedAt ?? now,
    updatedAt: now,
  };
}

/**
 * Explicit replay (help entry point): the only way back from dismissed/
 * completed. Steps are kept — replaying shows what is already done —
 * and the guide shows until dismissed/completed again.
 */
export function replayOnboarding(
  state: OnboardingState,
  now = Date.now(),
): OnboardingState {
  return {
    ...state,
    status: "in-progress",
    dismissedAt: null,
    completedAt: null,
    startedAt: state.startedAt ?? now,
    updatedAt: now,
  };
}

/**
 * Should the guide auto-show? First run only: never after dismissal or
 * completion, and not for someone who already has projects and never
 * started it (existing users are not nagged after an upgrade — the help
 * entry point is there if they want it). An in-progress guide resumes.
 */
export function shouldAutoShowOnboarding(
  state: OnboardingState,
  opts: { hasProjects: boolean },
): boolean {
  if (state.status === "dismissed" || state.status === "completed") return false;
  if (state.status === "in-progress") return true;
  return !opts.hasProjects;
}

// ---- merge (local <-> account sync) ----

const STATUS_RANK: Record<OnboardingStatus, number> = {
  "not-started": 0,
  "in-progress": 1,
  dismissed: 2,
  completed: 3,
};

/**
 * Merge two states (e.g. this device + the account, or a stale client
 * PUT + the stored row). Steps union; the more-terminal status wins so
 * dismissal/completion anywhere stops the guide everywhere; timestamps
 * keep the earliest start and the terminal event that matches the
 * winning status. `allowReopen` is only for an explicit replay action
 * by the signed-in user on this device: then an in-progress incoming
 * state may override a terminal stored one (steps still union).
 */
export function mergeOnboardingStates(
  a: OnboardingState,
  b: OnboardingState,
  opts: { allowReopen?: boolean } = {},
): OnboardingState {
  const steps: OnboardingSteps = {
    scriptEdited: a.steps.scriptEdited || b.steps.scriptEdited,
    mediaAdded: a.steps.mediaAdded || b.steps.mediaAdded,
    exported: a.steps.exported || b.steps.exported,
  };
  let status: OnboardingStatus =
    STATUS_RANK[a.status] >= STATUS_RANK[b.status] ? a.status : b.status;
  if (
    opts.allowReopen &&
    (a.status === "in-progress" || b.status === "in-progress") &&
    status !== "in-progress"
  ) {
    status = "in-progress";
  }
  // An export recorded anywhere completes a guide that was never dismissed.
  if (steps.exported && status !== "dismissed" && !opts.allowReopen) {
    status = "completed";
  }
  const earliest = (x: number | null, y: number | null) =>
    x === null ? y : y === null ? x : Math.min(x, y);
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  const older = newer === a ? b : a;
  return {
    version: 1,
    status,
    steps,
    sampleProjectId: newer.sampleProjectId ?? older.sampleProjectId,
    startedAt: earliest(a.startedAt, b.startedAt),
    dismissedAt: status === "dismissed" ? earliest(a.dismissedAt, b.dismissedAt) : null,
    completedAt: status === "completed" ? earliest(a.completedAt, b.completedAt) : null,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

/** Structural equality for sync decisions (avoid pointless PUTs). */
export function onboardingStatesEqual(
  a: OnboardingState | null,
  b: OnboardingState | null,
): boolean {
  if (a === null || b === null) return a === b;
  return serializeOnboardingState(a) === serializeOnboardingState(b);
}
