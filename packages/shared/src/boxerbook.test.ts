import { describe, expect, it } from "vitest";
import fixture from "../fixtures/schedule.json" with { type: "json" };
import { compareCards, fetchBoxerbookSchedule, isCurrentCard, parseSchedule, type FightCard } from "@ringwalk/shared";

const attribution = {
  source: "Boxerbook",
  license: "Boxerbook data terms",
  url: "https://boxerbook.com/schedule",
};

describe("Boxerbook schedule parsing", () => {
  const parsed = parseSchedule(fixture);

  it("reads the Haney card into fight order with UK broadcasters only", () => {
    expect(parsed.ok).toBe(true);
    expect(parsed.attribution).toMatchObject({ source: "Boxerbook", url: "https://boxerbook.com/schedule" });
    const haney = parsed.cards.find((card) => card.id === "bb:21043");
    expect(haney).toBeDefined();
    if (!haney) return;
    expect(haney.source).toBe("boxerbook");
    expect(haney.eventTitle).toBe("Top Rank · San Francisco");
    expect(haney.mainEvent).toBe("Devin Haney vs Liam Paro");
    expect(haney.titleText).toBe("WBO welterweight title");
    expect(haney.bouts.map((bout) => `${bout.role}:${bout.fighters}:${bout.scheduledRounds}`)).toEqual([
      "undercard:Jordan Roach vs Guillermo Gutierrez:8",
      "co-main:Abel Ramos vs Brian Norman Jr.:10",
      "main:Devin Haney vs Liam Paro:12",
    ]);
    expect(haney.ukBroadcasters.map((row) => `${row.platform}/${row.region}`)).toEqual([
      "DAZN/UK",
      "Sky Sports/UK",
    ]);
    expect(haney.ringWalk?.label).toBe("Sun 20 Dec, 3:16–4:20am GMT");
    expect(haney.ringWalk?.zone).toBe("GMT");
    expect(haney.ringWalk?.earliestUtc).toBe("2026-12-20T03:16:00.000Z");
    expect(haney.ringWalk?.latestUtc).toBe("2026-12-20T04:20:00.000Z");
  });

  it("converts a summer start into a BST ring-walk time", () => {
    const summer = parsed.cards.find((card) => card.id === "bb:9001");
    expect(summer?.ringWalk?.label).toBe("Sat 18 Jul, 3:00am BST");
    expect(summer?.ringWalk?.zone).toBe("BST");
  });

  it("leaves the ring-walk empty when Boxerbook has no start time", () => {
    const club = parsed.cards.find((card) => card.id === "bb:9002");
    expect(club?.startUtc).toBeNull();
    expect(club?.ringWalk).toBeNull();
    expect(club?.ukBroadcasters).toEqual([]);
  });

  it("does not treat a US-only broadcast as a UK broadcaster", () => {
    const vegas = parsed.cards.find((card) => card.id === "bb:9003");
    expect(vegas?.ukBroadcasters).toEqual([]);
    expect(vegas?.ringWalk?.label).toBe("Sun 20 Dec, 2:00am GMT");
  });

  it("anchors the window on main_card_utc when prelims start earlier", () => {
    const result = parseSchedule({
      events: [
        {
          id: 7,
          date: "2026-12-20",
          start_utc: "2026-12-20T01:00:00Z",
          main_card_utc: "2026-12-20T03:00:00Z",
          broadcasts: [{ platform: "DAZN", region: "UK" }],
          bouts: [
            { id: 1, a: { name: "Main" }, b: { name: "Event" }, main_event: true, scheduled_rounds: 12 },
            { id: 2, a: { name: "Co" }, b: { name: "Main" }, scheduled_rounds: 4 },
          ],
        },
      ],
      attribution,
      as_of: "2026-12-13T00:00:00Z",
    });
    const card = result.cards[0];
    expect(card?.startUtc).toBe("2026-12-20T03:00:00Z");
    expect(card?.bouts.map((bout) => bout.role)).toEqual(["co-main", "main"]);
    expect(card?.ringWalk?.earliestUtc).toBe("2026-12-20T03:08:00.000Z");
  });

  it("uses a default distance when rounds are missing and marks them unlisted", () => {
    const result = parseSchedule({
      events: [
        {
          date: "2026-12-20",
          broadcasts: [],
          bouts: [
            { id: 1, a: { name: "A" }, b: { name: "B" }, main_event: true, scheduled_rounds: null },
            { id: 2, a: { name: "C" }, b: { name: "D" }, scheduled_rounds: null },
          ],
        },
      ],
      attribution,
      as_of: "2026-12-13T00:00:00Z",
    });
    expect(result.cards[0]?.bouts.map((bout) => `${bout.role}:${bout.scheduledRounds}:${bout.roundsListed}`)).toEqual([
      "co-main:12:false",
      "main:12:false",
    ]);
  });

  it("returns an empty schedule without inventing cards", () => {
    const result = parseSchedule({ events: [], attribution, as_of: "2026-12-13T00:00:00Z", from: "2026-12-13", to: "2027-01-11" });
    expect(result.ok).toBe(true);
    expect(result.empty).toBe(true);
    expect(result.cards).toEqual([]);
  });

  it("refuses a payload that omits Boxerbook attribution", () => {
    const result = parseSchedule({ events: fixture.events });
    expect(result.ok).toBe(false);
    expect(result.cards).toEqual([]);
    expect(result.error).toMatch(/attribution/i);
  });

  it("keeps a card through a 30-minute grace after the late ring-walk edge", () => {
    const haney = parsed.cards.find((card) => card.id === "bb:21043");
    const club = parsed.cards.find((card) => card.id === "bb:9002");
    expect(haney?.ringWalk).toBeTruthy();
    expect(club?.ringWalk).toBeNull();
    if (!haney?.ringWalk || !club) return;
    const latest = new Date(haney.ringWalk.latestUtc).getTime();
    expect(isCurrentCard(haney, new Date(latest - 60_000))).toBe(true);
    expect(isCurrentCard(haney, new Date(latest + 20 * 60_000))).toBe(true);
    expect(isCurrentCard(haney, new Date(latest + 31 * 60_000))).toBe(false);
    expect(isCurrentCard(club, new Date("2030-01-01T00:00:00Z"))).toBe(true);
  });

  it("sorts cards that have a UK broadcaster ahead of the rest", () => {
    const cards = [...parsed.cards].sort(compareCards);
    const uk = cards.filter((card: FightCard) => card.ukBroadcasters.length > 0).length;
    expect(cards.slice(0, uk).every((card) => card.ukBroadcasters.length > 0)).toBe(true);
    expect(cards[0]?.id).toBe("bb:9001");
  });
});

describe("Boxerbook client failures", () => {
  it("reports a network failure without a fake card", async () => {
    const fetchImpl = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const result = await fetchBoxerbookSchedule("https://boxerbook.com/v1/schedule?when=30d", fetchImpl);
    expect(result.ok).toBe(false);
    expect(result.cards).toEqual([]);
    expect(result.error).toMatch(/Couldn't reach Boxerbook/);
  });

  it("reports a rate limit", async () => {
    const fetchImpl = (async () => new Response("slow down", { status: 429 })) as typeof fetch;
    const result = await fetchBoxerbookSchedule("https://boxerbook.com/v1/schedule", fetchImpl);
    expect(result.error).toMatch(/rate limit/i);
    expect(result.cards).toEqual([]);
  });

  it("reports a non-JSON body as an unexpected shape", async () => {
    const fetchImpl = (async () => new Response("nope", { status: 200 })) as typeof fetch;
    const result = await fetchBoxerbookSchedule("https://boxerbook.com/v1/schedule", fetchImpl);
    expect(result.error).toMatch(/unexpected shape/i);
  });
});
