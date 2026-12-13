import { describe, expect, it } from "vitest";
import { formatLondonInstant, formatLondonWindow, londonParts } from "@ringwalk/shared";

describe("Europe/London conversion", () => {
  it("labels a December instant as GMT", () => {
    const instant = new Date("2026-12-20T03:00:00.000Z");
    expect(londonParts(instant).zone).toBe("GMT");
    expect(formatLondonInstant(instant)).toBe("Sun 20 Dec, 3:00am GMT");
  });

  it("labels a July instant as BST, one hour ahead of UTC", () => {
    const instant = new Date("2026-07-18T02:00:00.000Z");
    expect(londonParts(instant).zone).toBe("BST");
    expect(londonParts(instant).hour).toBe("3");
    expect(formatLondonInstant(instant)).toBe("Sat 18 Jul, 3:00am BST");
  });

  it("collapses a zero-length window to a single London time", () => {
    const instant = new Date("2026-07-18T02:00:00.000Z");
    expect(formatLondonWindow(instant, instant).label).toBe("Sat 18 Jul, 3:00am BST");
  });
});
