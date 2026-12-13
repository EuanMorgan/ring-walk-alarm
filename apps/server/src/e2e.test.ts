import fixture from "../../../packages/shared/fixtures/schedule.json" with { type: "json" };
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SIMULATOR_CARD_ID,
  deliverNtfy,
  parseSchedule,
  type BootstrapResponse,
  type NtfyAlert,
  type ScheduleLoad,
} from "@ringwalk/shared";
import { createHttpServer } from "./http.js";
import { createMonitor } from "./monitor.js";
import { openStore } from "./store.js";

interface Captured {
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

const emptySchedule: ScheduleLoad = parseSchedule({
  events: [],
  from: "2026-12-13",
  to: "2027-01-11",
  as_of: "2026-12-13T01:08:45Z",
  attribution: {
    source: "Boxerbook",
    license: "Boxerbook data terms",
    url: "https://boxerbook.com/schedule",
  },
});

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("server did not bind");
      resolve(address.port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function startSink(): Promise<{ origin: string; requests: Captured[]; close: () => Promise<void> }> {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({ url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      res.writeHead(200);
      res.end("ok");
    });
  });
  const port = await listen(server);
  return { origin: `http://127.0.0.1:${port}`, requests, close: () => closeServer(server) };
}

async function post(url: string, body?: unknown): Promise<BootstrapResponse & { notice?: string }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const payload = await response.json() as BootstrapResponse & { notice?: string; error?: string };
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}

describe("fight-night simulator end to end", () => {
  it("arms the simulator, finishes the co-main, and delivers one Priority 5 alert", async () => {
    const sink = await startSink();
    const dir = mkdtempSync(path.join(tmpdir(), "ringwalk-"));
    const storePath = path.join(dir, "store.json");
    const store = openStore(storePath, { ntfyBaseUrl: sink.origin, ntfyTopic: "fightnight" });
    const monitor = createMonitor({
      store,
      loadSchedule: async () => emptySchedule,
      deliver: deliverNtfy,
    });
    const api = createHttpServer(monitor, path.join(dir, "missing-dist"));
    const port = await listen(api);
    const base = `http://127.0.0.1:${port}`;

    try {
      const armed = await post(`${base}/api/alarms/${encodeURIComponent(SIMULATOR_CARD_ID)}`, { armed: true });
      expect(armed.cards[0]?.armed).toBe(true);
      expect(armed.cards[0]?.source).toBe("simulator");
      expect(sink.requests).toHaveLength(0);

      const knocked = await post(`${base}/api/simulator/ko`);
      expect(knocked.cards[0]?.live?.statusLine).toBe("Co-main ended by KO Rd 4 — triggering wake-up");
      expect(knocked.cards[0]?.firedAt).toBeTruthy();
      expect(sink.requests).toHaveLength(1);
      expect(sink.requests[0]?.headers.priority).toBe("5");
      expect(sink.requests[0]?.headers.title).toBe("Ring walk soon: Alex North vs Jordan South");
      expect(sink.requests[0]?.headers.tags).toBe("rotating_light,bell");
      expect(sink.requests[0]?.url).toBe("/fightnight");
      expect(sink.requests[0]?.body).toContain("Co-main ended by KO Rd 4 — triggering wake-up");

      await post(`${base}/api/simulator/ko`);
      expect(sink.requests).toHaveLength(1);

      const tested = await post(`${base}/api/alerts/test`);
      expect(tested.notice).toMatch(/Priority 5/);
      expect(sink.requests).toHaveLength(2);
      expect(sink.requests[1]?.headers.priority).toBe("5");
      expect(sink.requests[1]?.headers.title).toBe("Ring-walk alarm test");
    } finally {
      await closeServer(api);
    }

    const restarted = createMonitor({
      store: openStore(storePath),
      loadSchedule: async () => emptySchedule,
      deliver: deliverNtfy,
    });
    await restarted.tick();
    expect(sink.requests).toHaveLength(2);
    const state = await restarted.bootstrap();
    expect(state.cards.find((card) => card.id === SIMULATOR_CARD_ID)?.firedAt).toBeTruthy();
    expect(state.cards.filter((card) => card.source === "boxerbook")).toEqual([]);
    expect(state.schedule.empty).toBe(true);

    await sink.close();
  });

  it("retries a failed delivery once, then stays quiet", async () => {
    const sink = await startSink();
    const dir = mkdtempSync(path.join(tmpdir(), "ringwalk-"));
    const store = openStore(path.join(dir, "store.json"), { ntfyBaseUrl: sink.origin, ntfyTopic: "retry" });
    let fail = true;
    const monitor = createMonitor({
      store,
      loadSchedule: async () => emptySchedule,
      deliver: async (alert: NtfyAlert) => {
        if (fail) {
          fail = false;
          throw new Error("ntfy down");
        }
        await deliverNtfy(alert);
      },
    });
    try {
      await monitor.setAlarm(SIMULATOR_CARD_ID, true);
      const failed = await monitor.knockOutCoMain();
      expect(failed.alarmError).toMatch(/ntfy down/);
      expect(failed.cards[0]?.firedAt).toBeNull();
      expect(sink.requests).toHaveLength(0);

      const sent = await monitor.tick();
      expect(sent).toEqual([SIMULATOR_CARD_ID]);
      expect(sink.requests).toHaveLength(1);
      expect(sink.requests[0]?.headers.priority).toBe("5");

      await monitor.tick();
      expect(sink.requests).toHaveLength(1);
    } finally {
      await sink.close();
    }
  });

  it("hides cards whose ring-walk window has already passed", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ringwalk-"));
    const monitor = createMonitor({
      store: openStore(path.join(dir, "store.json")),
      loadSchedule: async () => parseSchedule(fixture),
      deliver: async () => {
        throw new Error("should not send");
      },
      now: () => new Date("2030-01-01T00:00:00Z"),
    });
    const state = await monitor.bootstrap();
    const real = state.cards.filter((card) => card.source === "boxerbook");
    expect(real.map((card) => card.id)).toEqual(["bb:9002"]);
    expect(real[0]?.ringWalk).toBeNull();
    expect(state.schedule.empty).toBe(false);
  });

  it("keeps the simulator available when Boxerbook cannot be reached", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ringwalk-"));
    const monitor = createMonitor({
      store: openStore(path.join(dir, "store.json")),
      loadSchedule: async () => ({
        ok: false,
        error: "Couldn't reach Boxerbook. The schedule will show here when the connection is back.",
        cards: [],
        attribution: null,
        asOf: null,
        from: null,
        to: null,
        empty: false,
        truncated: false,
      }),
      deliver: async () => {
        throw new Error("should not send");
      },
    });
    const state = await monitor.bootstrap();
    expect(state.schedule.ok).toBe(false);
    expect(state.schedule.error).toMatch(/Couldn't reach Boxerbook/);
    expect(state.cards.map((card) => card.id)).toEqual([SIMULATOR_CARD_ID]);
    expect(state.cards[0]?.eventTitle).toBe("Fight-Night Simulator");
  });

  it("reset clears the simulator alert so the wake-up can be tried again", async () => {
    const sink = await startSink();
    const dir = mkdtempSync(path.join(tmpdir(), "ringwalk-"));
    const monitor = createMonitor({
      store: openStore(path.join(dir, "store.json"), { ntfyBaseUrl: sink.origin, ntfyTopic: "again" }),
      loadSchedule: async () => emptySchedule,
      deliver: deliverNtfy,
    });
    try {
      await monitor.setAlarm(SIMULATOR_CARD_ID, true);
      await monitor.knockOutCoMain();
      expect(sink.requests).toHaveLength(1);
      const reset = await monitor.resetSimulator();
      expect(reset.cards[0]?.firedAt).toBeNull();
      expect(reset.cards[0]?.live?.statusLine).toBe("Not started — est. walk ~72m");
      await monitor.knockOutCoMain();
      expect(sink.requests).toHaveLength(2);
      expect(sink.requests[1]?.headers.priority).toBe("5");
    } finally {
      await sink.close();
    }
  });
});
