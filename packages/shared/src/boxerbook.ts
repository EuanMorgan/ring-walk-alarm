import { formatLondonWindow } from "./london.js";
import { maximumBoutBlock, minimumBoutBlock } from "./timing.js";
import type {
  Attribution,
  BoutRole,
  CardBout,
  FightCard,
  ScheduleLoad,
  UkBroadcaster,
} from "./types.js";

const UK_REGIONS = new Set(["UK", "GB", "GBR"]);

interface RawSide {
  name?: unknown;
}

interface RawBroadcast {
  platform?: unknown;
  region?: unknown;
  url?: unknown;
}

interface RawBout {
  id?: unknown;
  a?: RawSide;
  b?: RawSide;
  display?: unknown;
  scheduled_rounds?: unknown;
  title_text?: unknown;
  main_event?: unknown;
  division?: unknown;
}

interface RawEvent {
  id?: unknown;
  date?: unknown;
  start_utc?: unknown;
  main_card_utc?: unknown;
  venue?: unknown;
  city?: unknown;
  country?: unknown;
  promoter?: unknown;
  broadcasts?: unknown;
  url?: unknown;
  bouts?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function emptyLoad(error: string): ScheduleLoad {
  return {
    ok: false,
    error,
    cards: [],
    attribution: null,
    asOf: null,
    from: null,
    to: null,
    empty: false,
    truncated: false,
  };
}

function fighterName(side: RawSide | undefined): string | null {
  return asString(side?.name);
}

function boutFighters(bout: RawBout): string | null {
  const a = fighterName(bout.a);
  const b = fighterName(bout.b);
  if (!a || !b) return null;
  const display = Array.isArray(bout.display) && bout.display.length >= 2 ? bout.display : ["a", "b"];
  const firstKey = display[0] === "b" ? "b" : "a";
  const secondKey = display[1] === "a" ? "a" : "b";
  const first = firstKey === "a" ? a : b;
  const second = secondKey === "a" ? a : b;
  return `${first} vs ${second}`;
}

function ukBroadcasters(value: unknown): UkBroadcaster[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const found: UkBroadcaster[] = [];
  for (const row of value) {
    if (!isRecord(row)) continue;
    const broadcast = row as RawBroadcast;
    const platform = asString(broadcast.platform);
    const region = asString(broadcast.region);
    if (!platform || !region || !UK_REGIONS.has(region.toUpperCase())) continue;
    const key = `${platform.toLowerCase()}|${region.toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ platform, region: region.toUpperCase() === "GB" || region.toUpperCase() === "GBR" ? "UK" : region.toUpperCase(), url: asString(broadcast.url) });
  }
  return found;
}

function defaultRounds(role: BoutRole): number {
  return role === "undercard" ? 6 : 12;
}

function ringWalkFor(anchorIso: string | null, precedingRounds: number[]): FightCard["ringWalk"] {
  if (!anchorIso) return null;
  const anchor = new Date(anchorIso);
  if (Number.isNaN(anchor.getTime())) return null;
  const minMinutes = precedingRounds.length * minimumBoutBlock();
  const maxMinutes = precedingRounds.reduce((sum, rounds) => sum + maximumBoutBlock(rounds), 0);
  const earliest = new Date(anchor.getTime() + minMinutes * 60_000);
  const latest = new Date(anchor.getTime() + maxMinutes * 60_000);
  const formatted = formatLondonWindow(earliest, latest);
  return {
    earliestUtc: earliest.toISOString(),
    latestUtc: latest.toISOString(),
    label: formatted.label,
    zone: formatted.zone,
  };
}

function eventTitle(event: RawEvent, city: string | null): string {
  const promoter = asString(event.promoter);
  if (promoter && city) return `${promoter} · ${city}`;
  return promoter ?? city ?? "Boxing card";
}

function cardFromEvent(event: RawEvent): FightCard | null {
  if (!Array.isArray(event.bouts)) return null;
  const rawBouts = event.bouts.filter(isRecord) as RawBout[];
  const named = rawBouts
    .map((bout, index) => {
      const fighters = boutFighters(bout);
      if (!fighters) return null;
      return { bout, index, fighters };
    })
    .filter((row): row is { bout: RawBout; index: number; fighters: string } => row !== null);
  if (named.length === 0) return null;

  const explicitMain = named.find((row) => row.bout.main_event === true);
  const mainRow = explicitMain ?? named[0];
  if (!mainRow) return null;
  const rest = named.filter((row) => row !== mainRow);
  const fightOrder = [...rest].reverse().concat(mainRow);

  const coMainIndex = fightOrder.length >= 2 ? fightOrder.length - 2 : -1;
  const bouts: CardBout[] = fightOrder.map((row, index) => {
    const role: BoutRole = row === mainRow ? "main" : index === coMainIndex ? "co-main" : "undercard";
    const listed = asNumber(row.bout.scheduled_rounds);
    const roundsListed = listed !== null && listed > 0;
    return {
      id: String(asNumber(row.bout.id) ?? `${asString(event.date) ?? "card"}-${row.index}`),
      fighters: row.fighters,
      role,
      scheduledRounds: roundsListed && listed !== null ? Math.round(listed) : defaultRounds(role),
      roundsListed,
      division: asString(row.bout.division),
      titleText: asString(row.bout.title_text),
    };
  });

  const main = bouts.find((bout) => bout.role === "main");
  if (!main) return null;
  const preceding = bouts.filter((bout) => bout.role !== "main");
  const anchor = asString(event.main_card_utc) ?? asString(event.start_utc);
  const date = asString(event.date) ?? (anchor ? anchor.slice(0, 10) : "unscheduled");
  const city = asString(event.city);
  const idNumber = asNumber(event.id);
  const id = idNumber !== null ? `bb:${idNumber}` : `bb:${date}:${slug(main.fighters)}`;

  return {
    id,
    source: "boxerbook",
    eventTitle: eventTitle(event, city),
    mainEvent: main.fighters,
    titleText: main.titleText,
    date,
    city,
    venue: asString(event.venue),
    country: asString(event.country),
    startUtc: anchor,
    ukBroadcasters: ukBroadcasters(event.broadcasts),
    bouts,
    ringWalk: ringWalkFor(anchor, preceding.map((bout) => bout.scheduledRounds)),
    boxerbookUrl: asString(event.url),
  };
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function readAttribution(value: unknown): Attribution | null {
  if (!isRecord(value)) return null;
  const source = asString(value.source);
  const license = asString(value.license);
  const url = asString(value.url);
  if (!source || !license || !url) return null;
  return { source, license, terms: asString(value.terms), url };
}

export function parseSchedule(payload: unknown): ScheduleLoad {
  if (!isRecord(payload) || !Array.isArray(payload.events)) {
    return emptyLoad("Boxerbook replied in an unexpected shape.");
  }
  const attribution = readAttribution(payload.attribution);
  if (!attribution) {
    return emptyLoad("Boxerbook replied without attribution. The schedule was not shown.");
  }
  const cards = payload.events
    .filter(isRecord)
    .map((event) => cardFromEvent(event as RawEvent))
    .filter((card): card is FightCard => card !== null);

  return {
    ok: true,
    error: null,
    cards,
    attribution,
    asOf: asString(payload.as_of),
    from: asString(payload.from),
    to: asString(payload.to),
    empty: cards.length === 0,
    truncated: payload.truncated === true,
  };
}

/** Keep a card until 30 minutes after the late edge of its ring-walk window. */
export function isCurrentCard(card: FightCard, now: Date): boolean {
  if (!card.ringWalk) return true;
  const latest = new Date(card.ringWalk.latestUtc).getTime();
  if (Number.isNaN(latest)) return true;
  return latest >= now.getTime() - 30 * 60_000;
}

export function compareCards(a: FightCard, b: FightCard): number {
  const rank = (card: FightCard) => (card.ukBroadcasters.length > 0 ? 0 : 1);
  const byRank = rank(a) - rank(b);
  if (byRank !== 0) return byRank;
  const at = a.startUtc ?? "9999";
  const bt = b.startUtc ?? "9999";
  if (at !== bt) return at < bt ? -1 : 1;
  return a.mainEvent.localeCompare(b.mainEvent);
}

export async function fetchBoxerbookSchedule(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ScheduleLoad> {
  try {
    const response = await fetchImpl(url, {
      headers: {
        accept: "application/json",
        "user-agent": "RingWalkAlarm/0.1",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 429) return emptyLoad("Boxerbook rate limit. Try again shortly.");
    if (!response.ok) return emptyLoad(`Boxerbook returned ${response.status}.`);
    try {
      const body: unknown = await response.json();
      return parseSchedule(body);
    } catch {
      return emptyLoad("Boxerbook replied in an unexpected shape.");
    }
  } catch {
    return emptyLoad("Couldn't reach Boxerbook. The schedule will show here when the connection is back.");
  }
}
