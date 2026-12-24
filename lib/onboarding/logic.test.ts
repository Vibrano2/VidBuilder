import { describe, expect, it } from "vitest";
import { normalizeProject } from "@/lib/editor/logic";
import { emptyProject, type Project } from "@/lib/editor/types";
import { validateProjectData } from "@/lib/server/validate";
import {
  ONBOARDING_STORAGE_KEY,
  SAMPLE_SCRIPT,
  applyOnboardingSignals,
  completeOnboarding,
  detectOnboardingSteps,
  dismissOnboarding,
  freshOnboardingState,
  isSampleProject,
  loadLocalOnboarding,
  mergeOnboardingStates,
  onboardingProgress,
  parseOnboardingState,
  parseStoredOnboarding,
  replayOnboarding,
  sampleProject,
  saveLocalOnboarding,
  serializeOnboardingState,
  shouldAutoShowOnboarding,
  startOnboarding,
  type OnboardingState,
} from "./logic";

const withScript = (script: string): Project => ({ ...emptyProject(), script });

describe("sample project", () => {
  it("is clearly a sample with scenes split from its script", () => {
    const sample = sampleProject(1000);
    expect(isSampleProject(sample)).toBe(true);
    expect(sample.title).toMatch(/sample/i);
    expect(sample.script).toBe(SAMPLE_SCRIPT);
    expect(sample.scenes.length).toBeGreaterThanOrEqual(3);
    expect(sample.scenes.map((s) => s.text).join(" ")).toContain("sample script");
    expect(sample.voiceover).toBeUndefined();
    expect(sample.scenes.every((s) => !s.media)).toBe(true);
    expect(sample.libraryMusicId).toBe("dawn-arpeggio");
    expect(sample.packaging.caption).toMatch(/sample/i);
  });

  it("passes cloud project validation and normalize is a no-op", () => {
    const sample = sampleProject(1000);
    const result = validateProjectData(JSON.parse(JSON.stringify(sample)));
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.title).toBe(sample.title);
      expect(result.data.scenes).toHaveLength(sample.scenes.length);
    }
    expect(normalizeProject(sample)).toEqual(sample);
  });

  it("each sample gets its own id", () => {
    expect(sampleProject().id).not.toBe(sampleProject().id);
  });
});

describe("checklist detection", () => {
  it("untouched sample completes no steps", () => {
    expect(detectOnboardingSteps({ project: sampleProject(), exported: false }))
      .toEqual({ scriptEdited: false, mediaAdded: false, exported: false });
  });

  it("editing the sample script, or writing from blank, completes step 1", () => {
    const edited = { ...sampleProject(), script: `${SAMPLE_SCRIPT} Mine now.` };
    expect(detectOnboardingSteps({ project: edited, exported: false }).scriptEdited).toBe(true);
    expect(detectOnboardingSteps({ project: withScript("My own hook."), exported: false }).scriptEdited).toBe(true);
    expect(detectOnboardingSteps({ project: withScript("   "), exported: false }).scriptEdited).toBe(false);
    expect(detectOnboardingSteps({ project: null, exported: false }).scriptEdited).toBe(false);
  });

  it("voiceover or any scene visual completes step 2; music alone does not", () => {
    const sample = sampleProject();
    expect(detectOnboardingSteps({ project: sample, exported: false }).mediaAdded).toBe(false);
    const withVoice: Project = {
      ...sample,
      voiceover: { mediaId: "v1", kind: "audio", name: "vo.mp3", mime: "audio/mpeg", size: 1, source: "upload" },
    };
    expect(detectOnboardingSteps({ project: withVoice, exported: false }).mediaAdded).toBe(true);
    const withVisual: Project = {
      ...sample,
      scenes: sample.scenes.map((s, i) =>
        i === 1
          ? { ...s, media: { mediaId: "m1", kind: "image" as const, name: "a.jpg", mime: "image/jpeg", size: 1, source: "upload" as const } }
          : s),
    };
    expect(detectOnboardingSteps({ project: withVisual, exported: false }).mediaAdded).toBe(true);
  });

  it("steps are monotonic and export completes the guide", () => {
    let state = startOnboarding(freshOnboardingState(0), "sample-1", 10);
    state = applyOnboardingSignals(state, { project: withScript("Mine."), exported: false }, 20);
    expect(state.steps.scriptEdited).toBe(true);
    expect(state.status).toBe("in-progress");
    // Switching back to the untouched sample never un-ticks a step.
    const again = applyOnboardingSignals(state, { project: sampleProject(), exported: false }, 30);
    expect(again).toBe(state);
    state = applyOnboardingSignals(state, { project: null, exported: true }, 40);
    expect(state.status).toBe("completed");
    expect(state.completedAt).toBe(40);
    expect(onboardingProgress(state.steps)).toEqual({ done: 2, total: 3, complete: false });
  });

  it("export after dismissal does not resurrect the guide", () => {
    const dismissed = dismissOnboarding(startOnboarding(freshOnboardingState(0), null, 1), 2);
    const after = applyOnboardingSignals(dismissed, { project: null, exported: true }, 3);
    expect(after.status).toBe("dismissed");
    expect(after.steps.exported).toBe(true);
    expect(shouldAutoShowOnboarding(after, { hasProjects: false })).toBe(false);
  });
});

describe("dismissal / completion persistence", () => {
  const memoryStorage = () => {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
  };

  it("dismissed state round-trips through local storage and stays hidden", () => {
    const storage = memoryStorage();
    const dismissed = dismissOnboarding(freshOnboardingState(0), 123);
    saveLocalOnboarding(storage, dismissed);
    expect(storage.map.has(ONBOARDING_STORAGE_KEY)).toBe(true);
    const loaded = loadLocalOnboarding(storage);
    expect(loaded).toEqual(dismissed);
    expect(shouldAutoShowOnboarding(loaded!, { hasProjects: false })).toBe(false);
  });

  it("completed state round-trips and stays hidden; replay reopens with steps kept", () => {
    const storage = memoryStorage();
    let state = applyOnboardingSignals(
      freshOnboardingState(0),
      { project: withScript("Mine."), exported: true },
      50,
    );
    state = completeOnboarding(state, 60);
    saveLocalOnboarding(storage, state);
    const loaded = loadLocalOnboarding(storage)!;
    expect(loaded.status).toBe("completed");
    expect(shouldAutoShowOnboarding(loaded, { hasProjects: false })).toBe(false);
    const replayed = replayOnboarding(loaded, 70);
    expect(replayed.status).toBe("in-progress");
    expect(replayed.steps).toEqual(loaded.steps);
    expect(shouldAutoShowOnboarding(replayed, { hasProjects: true })).toBe(true);
  });

  it("corrupt or foreign stored values are ignored, not guessed", () => {
    expect(parseStoredOnboarding(null)).toBeNull();
    expect(parseStoredOnboarding("not json")).toBeNull();
    expect(parseStoredOnboarding(JSON.stringify({ version: 2, status: "dismissed" }))).toBeNull();
    expect(parseOnboardingState({ version: 1, status: "bogus" })).toBeNull();
    expect(parseOnboardingState("dismissed")).toBeNull();
    const storage = memoryStorage();
    storage.setItem(ONBOARDING_STORAGE_KEY, "{broken");
    expect(loadLocalOnboarding(storage)).toBeNull();
  });

  it("parse drops unknown fields and defaults missing steps", () => {
    const parsed = parseOnboardingState({
      version: 1, status: "in-progress", steps: { exported: true },
      sampleProjectId: "x".repeat(200), evil: "field", updatedAt: 5,
    });
    expect(parsed).toEqual({
      version: 1, status: "in-progress",
      steps: { scriptEdited: false, mediaAdded: false, exported: true },
      sampleProjectId: null, startedAt: null, dismissedAt: null,
      completedAt: null, updatedAt: 5,
    });
    expect(parseStoredOnboarding(serializeOnboardingState(parsed!))).toEqual(parsed);
  });

  it("storage failures are swallowed (private mode still guides in-memory)", () => {
    const broken = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
    };
    expect(loadLocalOnboarding(broken)).toBeNull();
    expect(() => saveLocalOnboarding(broken, freshOnboardingState())).not.toThrow();
  });
});

describe("auto-show rules", () => {
  it("first run with no projects shows; existing users are not nagged", () => {
    const fresh = freshOnboardingState(0);
    expect(shouldAutoShowOnboarding(fresh, { hasProjects: false })).toBe(true);
    expect(shouldAutoShowOnboarding(fresh, { hasProjects: true })).toBe(false);
  });

  it("in-progress resumes even with projects; terminal states never show", () => {
    const inProgress = startOnboarding(freshOnboardingState(0), null, 1);
    expect(shouldAutoShowOnboarding(inProgress, { hasProjects: true })).toBe(true);
    expect(shouldAutoShowOnboarding(dismissOnboarding(inProgress, 2), { hasProjects: false })).toBe(false);
    expect(shouldAutoShowOnboarding(completeOnboarding(inProgress, 2), { hasProjects: false })).toBe(false);
  });
});

describe("local <-> account merge", () => {
  const state = (patch: Partial<OnboardingState>): OnboardingState => ({
    ...freshOnboardingState(0), ...patch,
    steps: { ...freshOnboardingState(0).steps, ...(patch.steps ?? {}) },
  });

  it("steps union and dismissal anywhere wins (sign-in never resurrects)", () => {
    const local = state({ status: "in-progress", steps: { scriptEdited: true, mediaAdded: false, exported: false }, updatedAt: 10 });
    const account = state({ status: "dismissed", dismissedAt: 5, steps: { scriptEdited: false, mediaAdded: true, exported: false }, updatedAt: 5 });
    const merged = mergeOnboardingStates(local, account);
    expect(merged.status).toBe("dismissed");
    expect(merged.dismissedAt).toBe(5);
    expect(merged.steps).toEqual({ scriptEdited: true, mediaAdded: true, exported: false });
    expect(mergeOnboardingStates(account, local)).toEqual(merged);
  });

  it("completion beats dismissal; exported anywhere completes an undismissed guide", () => {
    const dismissed = state({ status: "dismissed", dismissedAt: 5, updatedAt: 5 });
    const completed = state({ status: "completed", completedAt: 9, steps: { scriptEdited: true, mediaAdded: true, exported: true }, updatedAt: 9 });
    expect(mergeOnboardingStates(dismissed, completed).status).toBe("completed");
    const exportedLocal = state({ status: "in-progress", steps: { scriptEdited: false, mediaAdded: false, exported: true }, updatedAt: 3 });
    const merged = mergeOnboardingStates(exportedLocal, freshOnboardingState(0));
    expect(merged.status).toBe("completed");
    // …but a dismissed guide stays dismissed even if an export is recorded.
    expect(mergeOnboardingStates(exportedLocal, dismissed).status).toBe("dismissed");
  });

  it("explicit replay is the only reopen, and steps still union", () => {
    const stored = state({ status: "completed", completedAt: 9, steps: { scriptEdited: true, mediaAdded: true, exported: true }, updatedAt: 9 });
    const replay = replayOnboarding(state({ status: "completed", steps: stored.steps, updatedAt: 20 }), 20);
    expect(mergeOnboardingStates(stored, replay).status).toBe("completed");
    const reopened = mergeOnboardingStates(stored, replay, { allowReopen: true });
    expect(reopened.status).toBe("in-progress");
    expect(reopened.completedAt).toBeNull();
    expect(reopened.steps.exported).toBe(true);
  });

  it("keeps earliest start and the newer sample id", () => {
    const a = state({ status: "in-progress", startedAt: 100, sampleProjectId: "old", updatedAt: 100 });
    const b = state({ status: "in-progress", startedAt: 50, sampleProjectId: "new", updatedAt: 200 });
    const merged = mergeOnboardingStates(a, b);
    expect(merged.startedAt).toBe(50);
    expect(merged.sampleProjectId).toBe("new");
    expect(merged.updatedAt).toBe(200);
  });
});
