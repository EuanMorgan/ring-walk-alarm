import { describe, expect, it } from "vitest";
import {
  SIMULATOR_CARD,
  advanceRound,
  finishCoMain,
  initialBouts,
  projectProgress,
  shouldDispatchAlert,
  type BoutState,
} from "@ringwalk/shared";

function coMainAt(round: number): BoutState[] {
  return [
    {
      id: "under",
      role: "undercard",
      fighters: "Sam Keel vs Mo Harris",
      scheduledRounds: 4,
      phase: "finished",
      currentRound: 4,
      finishMethod: "distance",
      finishedInRound: 4,
    },
    {
      id: "comain",
      role: "co-main",
      fighters: "Rae Quinn vs Luis Ortega",
      scheduledRounds: 12,
      phase: "active",
      currentRound: round,
    },
    {
      id: "main",
      role: "main",
      fighters: "Alex North vs Jordan South",
      scheduledRounds: 12,
      phase: "pending",
      currentRound: 0,
    },
  ];
}

describe("bout progression", () => {
  it("estimates a full undercard before anything starts, and does not wake", () => {
    const snapshot = projectProgress(initialBouts(SIMULATOR_CARD.bouts));
    expect(snapshot.statusLine).toBe("Not started — est. walk ~72m");
    expect(snapshot.minutesUntilWalk).toBe(72);
    expect(snapshot.wakeDue).toBe(false);
  });

  it("shows co-main round 9 of 12 as about 20 minutes to the walk", () => {
    const snapshot = projectProgress(coMainAt(9));
    expect(snapshot.statusLine).toBe("Co-main Rd 9/12 — est. walk ~20m");
    expect(snapshot.minutesUntilWalk).toBe(20);
    expect(snapshot.wakeDue).toBe(false);
  });

  it("crosses the 15-minute line at co-main round 11", () => {
    const round10 = projectProgress(coMainAt(10));
    const round11 = projectProgress(coMainAt(11));
    expect(round10.minutesUntilWalk).toBe(16);
    expect(round10.wakeDue).toBe(false);
    expect(round11.minutesUntilWalk).toBe(12);
    expect(round11.wakeDue).toBe(true);
    expect(round11.statusLine).toBe("Co-main Rd 11/12 — est. walk ~12m");
  });

  it("pulls the walk forward when an undercard ends in round 1", () => {
    const early = initialBouts(SIMULATOR_CARD.bouts).map((bout) => (
      bout.role === "undercard"
        ? { ...bout, phase: "finished" as const, currentRound: 1, finishMethod: "ko" as const, finishedInRound: 1 }
        : bout
    ));
    expect(projectProgress(early).minutesUntilWalk).toBe(52);
    expect(projectProgress(early).statusLine).toBe("Between bouts — est. walk ~52m");
    expect(projectProgress(early).wakeDue).toBe(false);
  });

  it("triggers as soon as the co-main ends by KO or TKO", () => {
    const ko = projectProgress(finishCoMain(initialBouts(SIMULATOR_CARD.bouts), "ko"));
    expect(ko.statusLine).toBe("Co-main ended by KO Rd 4 — triggering wake-up");
    expect(ko.wakeDue).toBe(true);
    expect(ko.minutesUntilWalk).toBe(0);

    const tko = projectProgress(finishCoMain(initialBouts(SIMULATOR_CARD.bouts), "tko", 7));
    expect(tko.statusLine).toBe("Co-main ended by TKO Rd 7 — triggering wake-up");
    expect(tko.wakeDue).toBe(true);
  });

  it("does not wake once the main event has started", () => {
    const walking = advanceRound(finishCoMain(initialBouts(SIMULATOR_CARD.bouts), "ko"));
    const snapshot = projectProgress(walking);
    expect(snapshot.mainStarted).toBe(true);
    expect(snapshot.wakeDue).toBe(false);
    expect(snapshot.statusLine).toBe("Main event Rd 1/12");
  });
});

describe("15-minute trigger", () => {
  it("fires once on a distance fight, at the first round inside 15 minutes", () => {
    let bouts = initialBouts(SIMULATOR_CARD.bouts);
    let fired = false;
    let sends = 0;
    let sentLine = "";
    for (let step = 0; step < 40; step += 1) {
      bouts = advanceRound(bouts);
      const snapshot = projectProgress(bouts);
      if (shouldDispatchAlert({ armed: true, alreadyFired: fired, snapshot })) {
        sends += 1;
        sentLine = snapshot.statusLine;
        fired = true;
      }
    }
    expect(sends).toBe(1);
    expect(sentLine).toBe("Co-main Rd 11/12 — est. walk ~12m");
    expect(projectProgress(bouts).statusLine).toBe("Card complete");
  });

  it("does not dispatch again after the alert has already been fired", () => {
    const snapshot = projectProgress(finishCoMain(initialBouts(SIMULATOR_CARD.bouts), "ko"));
    expect(shouldDispatchAlert({ armed: true, alreadyFired: false, snapshot })).toBe(true);
    expect(shouldDispatchAlert({ armed: true, alreadyFired: true, snapshot })).toBe(false);
    expect(shouldDispatchAlert({ armed: false, alreadyFired: false, snapshot })).toBe(false);
  });

  it("says the co-main went the distance when the final bell is the trigger", () => {
    let bouts = initialBouts(SIMULATOR_CARD.bouts);
    let line = "";
    for (let step = 0; step < 40; step += 1) {
      bouts = advanceRound(bouts);
      const snapshot = projectProgress(bouts);
      if (snapshot.coMainFinished && !snapshot.mainStarted) line = snapshot.statusLine;
    }
    expect(line).toBe("Co-main went the distance — triggering wake-up");
  });
});
