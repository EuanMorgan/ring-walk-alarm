import { WAKE_LEAD_MINUTES } from "./timing.js";
import type { ProgressionSnapshot } from "./types.js";

export function evaluateWake(snapshot: Pick<
  ProgressionSnapshot,
  "inProgress" | "mainStarted" | "coMainFinished" | "minutesUntilWalk"
>): boolean {
  if (snapshot.mainStarted || !snapshot.inProgress) return false;
  if (snapshot.coMainFinished) return true;
  return snapshot.minutesUntilWalk !== null && snapshot.minutesUntilWalk <= WAKE_LEAD_MINUTES;
}

/** One alert per armed card. Already-fired cards stay quiet across ticks and restarts. */
export function shouldDispatchAlert(input: {
  armed: boolean;
  alreadyFired: boolean;
  snapshot: Pick<ProgressionSnapshot, "inProgress" | "mainStarted" | "coMainFinished" | "minutesUntilWalk" | "wakeDue">;
}): boolean {
  if (!input.armed || input.alreadyFired) return false;
  return input.snapshot.wakeDue || evaluateWake(input.snapshot);
}
