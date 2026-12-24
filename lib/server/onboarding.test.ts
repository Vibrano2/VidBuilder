import { describe, expect, it } from "vitest";
import {
  dismissOnboarding,
  freshOnboardingState,
  replayOnboarding,
  startOnboarding,
} from "@/lib/onboarding/logic";
import { MemoryStore } from "./memory-store";
import {
  isOnboardingError,
  storedOnboardingState,
  syncOnboardingState,
} from "./onboarding";

describe("per-account onboarding sync (Slice 9)", () => {
  it("stores on the user record and reads back", async () => {
    const store = new MemoryStore();
    const user = await store.createUser("a@example.com", "user");
    expect(storedOnboardingState(user)).toBeNull();
    const dismissed = dismissOnboarding(freshOnboardingState(0), 10);
    const result = await syncOnboardingState(store, user, dismissed);
    expect(isOnboardingError(result)).toBe(false);
    const reloaded = await store.getUserById(user.id);
    expect(storedOnboardingState(reloaded!)).toEqual(dismissed);
  });

  it("a stale in-progress client cannot resurrect a dismissed guide", async () => {
    const store = new MemoryStore();
    const user = await store.createUser("b@example.com", "user");
    await syncOnboardingState(store, user, dismissOnboarding(freshOnboardingState(0), 10));
    const stale = startOnboarding(freshOnboardingState(0), "sample-1", 5);
    const result = await syncOnboardingState(store, (await store.getUserById(user.id))!, stale);
    expect(isOnboardingError(result)).toBe(false);
    if (!isOnboardingError(result)) {
      expect(result.status).toBe("dismissed");
      expect(result.sampleProjectId).toBe("sample-1"); // merge still unions fields
    }
  });

  it("explicit replay reopens; without the flag it does not", async () => {
    const store = new MemoryStore();
    const user = await store.createUser("c@example.com", "user");
    const dismissed = dismissOnboarding(freshOnboardingState(0), 10);
    await syncOnboardingState(store, user, dismissed);
    const replay = replayOnboarding(dismissed, 20);
    const noFlag = await syncOnboardingState(store, (await store.getUserById(user.id))!, replay);
    expect(!isOnboardingError(noFlag) && noFlag.status).toBe("dismissed");
    const withFlag = await syncOnboardingState(
      store, (await store.getUserById(user.id))!, replay, { replay: true },
    );
    expect(!isOnboardingError(withFlag) && withFlag.status).toBe("in-progress");
    expect(storedOnboardingState((await store.getUserById(user.id))!)?.status)
      .toBe("in-progress");
  });

  it("rejects invalid state and never stores it", async () => {
    const store = new MemoryStore();
    const user = await store.createUser("d@example.com", "user");
    for (const bad of [null, "dismissed", { version: 2 }, { version: 1, status: "x" }]) {
      const result = await syncOnboardingState(store, user, bad);
      expect(isOnboardingError(result) && result.status).toBe(400);
    }
    expect(storedOnboardingState((await store.getUserById(user.id))!)).toBeNull();
  });

  it("accounts are isolated", async () => {
    const store = new MemoryStore();
    const a = await store.createUser("e@example.com", "user");
    const b = await store.createUser("f@example.com", "user");
    await syncOnboardingState(store, a, dismissOnboarding(freshOnboardingState(0), 1));
    expect(storedOnboardingState((await store.getUserById(b.id))!)).toBeNull();
  });
});
