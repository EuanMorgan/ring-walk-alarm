import type { FightCard, NtfyAlert, ProgressionSnapshot } from "./types.js";

const TOPIC_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function assertNtfyBaseUrl(baseUrl: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    throw new Error("ntfy server must be an http(s) URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("ntfy server must be an http(s) URL.");
  }
  return baseUrl.trim().replace(/\/$/, "");
}

export function assertNtfyTopic(topic: string): string {
  const trimmed = topic.trim();
  if (!trimmed) throw new Error("Add an ntfy topic first.");
  if (!TOPIC_PATTERN.test(trimmed)) {
    throw new Error("Topic can use letters, numbers, dashes and underscores (up to 64 characters).");
  }
  return trimmed;
}

export function normalizeSettings(baseUrl: string, topic: string): { ntfyBaseUrl: string; ntfyTopic: string } {
  const ntfyBaseUrl = assertNtfyBaseUrl(baseUrl);
  const trimmed = topic.trim();
  if (trimmed) assertNtfyTopic(trimmed);
  return { ntfyBaseUrl, ntfyTopic: trimmed };
}

export function ntfyTopicUrl(baseUrl: string, topic: string): string {
  return `${assertNtfyBaseUrl(baseUrl)}/${encodeURIComponent(assertNtfyTopic(topic))}`;
}

function ukLine(card: FightCard): string {
  if (card.ukBroadcasters.length > 0) {
    return card.ukBroadcasters.map((row) => row.platform).join(", ");
  }
  if (card.source === "simulator") return "none listed (simulator card)";
  return "not listed";
}

export function buildWakeAlert(input: {
  baseUrl: string;
  topic: string;
  card: FightCard;
  snapshot: ProgressionSnapshot;
}): NtfyAlert {
  const walk = input.card.ringWalk?.label ?? "estimated from the undercard";
  return {
    url: ntfyTopicUrl(input.baseUrl, input.topic),
    priority: "5",
    title: `Ring walk soon: ${input.card.mainEvent}`,
    tags: "rotating_light,bell",
    body: [
      input.card.mainEvent,
      input.snapshot.statusLine,
      `UK: ${ukLine(input.card)}`,
      `Ring walk: ${walk}`,
    ].join("\n"),
  };
}

export function buildTestAlert(baseUrl: string, topic: string): NtfyAlert {
  return {
    url: ntfyTopicUrl(baseUrl, topic),
    priority: "5",
    title: "Ring-walk alarm test",
    tags: "bell",
    body: [
      "Test wake-up from Ring-Walk Alarm.",
      "If your phone sounded, fight night is wired.",
      "Priority 5 is the urgent level ntfy uses for critical alerts.",
    ].join("\n"),
  };
}

export async function deliverNtfy(alert: NtfyAlert, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(alert.url, {
    method: "POST",
    headers: {
      Priority: alert.priority,
      Title: alert.title,
      Tags: alert.tags,
      "Content-Type": "text/plain; charset=utf-8",
    },
    body: alert.body,
  });
  if (!response.ok) {
    throw new Error(`ntfy returned ${response.status}.`);
  }
}
