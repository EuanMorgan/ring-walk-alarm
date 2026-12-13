import { distanceMinutes, INTER_BOUT_MINUTES } from "./timing.js";
import { evaluateWake } from "./trigger.js";
import type { BoutState, CardBout, FinishMethod, ProgressionSnapshot } from "./types.js";

export function initialBouts(bouts: CardBout[]): BoutState[] {
  return bouts.map((bout) => ({
    id: bout.id,
    role: bout.role,
    fighters: bout.fighters,
    scheduledRounds: bout.scheduledRounds,
    phase: "pending",
    currentRound: 0,
  }));
}

export function advanceRound(bouts: BoutState[]): BoutState[] {
  const next = bouts.map((bout) => ({ ...bout }));
  const active = next.find((bout) => bout.phase === "active");
  if (!active) {
    const pending = next.find((bout) => bout.phase === "pending");
    if (!pending) return next;
    pending.phase = "active";
    pending.currentRound = 1;
    return next;
  }
  if (active.currentRound < active.scheduledRounds) {
    active.currentRound += 1;
    return next;
  }
  active.phase = "finished";
  active.finishMethod = "distance";
  active.finishedInRound = active.scheduledRounds;
  return next;
}

/**
 * End the co-main early. Undercard bouts still pending are marked finished
 * so the estimate collapses to the main-event walk.
 */
export function finishCoMain(
  bouts: BoutState[],
  method: Extract<FinishMethod, "ko" | "tko">,
  round?: number,
): BoutState[] {
  const next = bouts.map((bout) => ({ ...bout }));
  const coMain = next.find((bout) => bout.role === "co-main");
  if (!coMain || coMain.phase === "finished") return next;

  for (const bout of next) {
    if (bout.role === "main" || bout.phase === "finished") continue;
    if (bout.role === "co-main") {
      const stoppage = round ?? (bout.phase === "active" ? Math.max(1, bout.currentRound) : Math.min(4, bout.scheduledRounds));
      bout.phase = "finished";
      bout.finishMethod = method;
      bout.finishedInRound = stoppage;
      bout.currentRound = stoppage;
      continue;
    }
    const stoppage = bout.phase === "active" ? Math.max(1, bout.currentRound) : 1;
    bout.phase = "finished";
    bout.finishMethod = method;
    bout.finishedInRound = stoppage;
    bout.currentRound = stoppage;
  }
  return next;
}

function remainingBlock(bout: BoutState): number {
  if (bout.phase === "finished") return 0;
  const roundsLeft = bout.phase === "pending"
    ? bout.scheduledRounds
    : Math.max(1, bout.scheduledRounds - bout.currentRound + 1);
  return distanceMinutes(roundsLeft) + INTER_BOUT_MINUTES;
}

function methodWord(method: FinishMethod): string {
  if (method === "ko") return "KO";
  if (method === "tko") return "TKO";
  return "distance";
}

function describe(input: {
  bouts: BoutState[];
  mainStarted: boolean;
  coMainFinished: boolean;
  coMain: BoutState | undefined;
  active: BoutState | undefined;
  minutes: number | null;
  wakeDue: boolean;
}): string {
  const { coMain, active, minutes, mainStarted, coMainFinished, wakeDue } = input;
  const main = input.bouts.find((bout) => bout.role === "main");
  if (main?.phase === "finished" && input.bouts.every((bout) => bout.phase === "finished")) {
    return "Card complete";
  }
  if (mainStarted && main && main.phase === "active") {
    return `Main event Rd ${main.currentRound}/${main.scheduledRounds}`;
  }
  if (coMainFinished && coMain && wakeDue) {
    if (coMain.finishMethod === "ko" || coMain.finishMethod === "tko") {
      const round = coMain.finishedInRound ?? coMain.currentRound;
      return `Co-main ended by ${methodWord(coMain.finishMethod)} Rd ${round} — triggering wake-up`;
    }
    return "Co-main went the distance — triggering wake-up";
  }
  const mins = minutes ?? 0;
  if (active?.role === "co-main") {
    return `Co-main Rd ${active.currentRound}/${active.scheduledRounds} — est. walk ~${mins}m`;
  }
  if (active?.role === "undercard") {
    return `Undercard Rd ${active.currentRound}/${active.scheduledRounds} — est. walk ~${mins}m`;
  }
  if (!input.bouts.some((bout) => bout.phase !== "pending")) {
    return `Not started — est. walk ~${mins}m`;
  }
  return `Between bouts — est. walk ~${mins}m`;
}

export function projectProgress(bouts: BoutState[]): ProgressionSnapshot {
  const mainIndex = bouts.findIndex((bout) => bout.role === "main");
  const main = mainIndex >= 0 ? bouts[mainIndex] : undefined;
  const coMain = bouts.find((bout) => bout.role === "co-main");
  const active = bouts.find((bout) => bout.phase === "active");
  const mainStarted = main?.phase === "active" || main?.phase === "finished";
  const coMainFinished = coMain?.phase === "finished";
  const inProgress = bouts.some((bout) => bout.phase !== "pending");
  let minutes: number | null = null;
  if (main && !mainStarted) {
    minutes = 0;
    for (let i = 0; i < mainIndex; i += 1) {
      const bout = bouts[i];
      if (bout) minutes += remainingBlock(bout);
    }
  }
  const fields = {
    inProgress,
    mainStarted: Boolean(mainStarted),
    coMainFinished: Boolean(coMainFinished),
    minutesUntilWalk: minutes,
  };
  const wakeDue = evaluateWake(fields);
  return {
    ...fields,
    coMainFinishMethod: coMainFinished ? coMain?.finishMethod ?? null : null,
    coMainFinishedInRound: coMainFinished ? coMain?.finishedInRound ?? null : null,
    activeRole: active?.role ?? null,
    activeFighters: active?.fighters ?? null,
    activeRound: active?.currentRound ?? null,
    activeScheduledRounds: active?.scheduledRounds ?? null,
    wakeDue,
    statusLine: describe({
      bouts,
      mainStarted: Boolean(mainStarted),
      coMainFinished: Boolean(coMainFinished),
      coMain,
      active,
      minutes,
      wakeDue,
    }),
  };
}
