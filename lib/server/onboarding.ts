import {
  freshOnboardingState,
  mergeOnboardingStates,
  onboardingStatesEqual,
  parseOnboardingState,
  type OnboardingState,
} from "@/lib/onboarding/logic";
import type { Store, User } from "./store";

/**
 * Slice 9: per-account onboarding state. Stored on the user row
 * (users.onboarding_state JSONB, migration 006), validated and merged
 * server-side so a stale client can never resurrect a dismissed or
 * completed guide or lose steps done on another device. The only way
 * back from a terminal status is an explicit replay from the signed-in
 * user (allowReopen), which the client sends only from the help entry.
 */

export type OnboardingError = { status: number; error: string };
export const isOnboardingError = (
  r: OnboardingState | OnboardingError,
): r is OnboardingError => "error" in r;

/** The account's stored state, or null if it has never synced one.
 *  A malformed stored value is treated as absent, never echoed back. */
export function storedOnboardingState(user: User): OnboardingState | null {
  return parseOnboardingState(user.onboardingState);
}

/**
 * Merge an incoming client state into the account's stored state and
 * persist the result. Returns the merged state (the client adopts it).
 * Writes only when the merge actually changes the stored value.
 */
export async function syncOnboardingState(
  store: Store,
  user: User,
  rawState: unknown,
  opts: { replay?: unknown } = {},
): Promise<OnboardingState | OnboardingError> {
  const incoming = parseOnboardingState(rawState);
  if (!incoming) {
    return { status: 400, error: "Onboarding state is invalid." };
  }
  const stored = storedOnboardingState(user);
  const merged = mergeOnboardingStates(stored ?? freshOnboardingState(0), incoming, {
    allowReopen: opts.replay === true,
  });
  if (!onboardingStatesEqual(stored, merged)) {
    await store.setOnboardingState(user.id, merged);
  }
  return merged;
}
