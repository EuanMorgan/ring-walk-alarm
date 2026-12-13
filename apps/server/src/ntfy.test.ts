import { createServer, type IncomingMessage, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import {
  SIMULATOR_CARD,
  buildTestAlert,
  buildWakeAlert,
  deliverNtfy,
  finishCoMain,
  initialBouts,
  projectProgress,
} from "@ringwalk/shared";

interface Captured {
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

async function startSink(): Promise<{ origin: string; requests: Captured[]; close: () => Promise<void> }> {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({
        url: req.url ?? "",
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });
  });
  const port = await listen(server);
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    close: () => closeServer(server),
  };
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("sink did not bind");
      resolve(address.port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

describe("ntfy payload", () => {
  const snapshot = projectProgress(finishCoMain(initialBouts(SIMULATOR_CARD.bouts), "ko"));

  it("builds a Priority 5 wake-up with the main event, status, and UK line", () => {
    const alert = buildWakeAlert({
      baseUrl: "https://ntfy.sh/",
      topic: "ring-walk",
      card: SIMULATOR_CARD,
      snapshot,
    });
    expect(alert.priority).toBe("5");
    expect(alert.url).toBe("https://ntfy.sh/ring-walk");
    expect(alert.title).toBe("Ring walk soon: Alex North vs Jordan South");
    expect(alert.tags).toBe("rotating_light,bell");
    expect(alert.body).toContain("Alex North vs Jordan South");
    expect(alert.body).toContain("Co-main ended by KO Rd 4 — triggering wake-up");
    expect(alert.body).toContain("UK: none listed (simulator card)");
  });

  it("builds a Priority 5 test alert", () => {
    const alert = buildTestAlert("https://ntfy.example", "my_topic");
    expect(alert.priority).toBe("5");
    expect(alert.url).toBe("https://ntfy.example/my_topic");
    expect(alert.title).toBe("Ring-walk alarm test");
  });

  it("rejects a topic or server that could escape the ntfy URL", () => {
    expect(() => buildTestAlert("https://ntfy.sh", "../other")).toThrow(/Topic/);
    expect(() => buildTestAlert("file:///tmp", "ring")).toThrow(/http/);
    expect(() => buildTestAlert("https://ntfy.sh", "")).toThrow(/topic/i);
  });

  it("POSTs Priority, Title, and Tags to a local ntfy server", async () => {
    const sink = await startSink();
    try {
      const alert = buildWakeAlert({
        baseUrl: sink.origin,
        topic: "fightnight",
        card: {
          ...SIMULATOR_CARD,
          ukBroadcasters: [{ platform: "DAZN", region: "UK", url: null }],
          ringWalk: {
            earliestUtc: "2026-12-20T03:16:00.000Z",
            latestUtc: "2026-12-20T04:20:00.000Z",
            label: "Sun 20 Dec, 3:16–4:20am GMT",
            zone: "GMT",
          },
        },
        snapshot,
      });
      await deliverNtfy(alert);
      expect(sink.requests).toHaveLength(1);
      const request = sink.requests[0];
      expect(request?.url).toBe("/fightnight");
      expect(request?.headers.priority).toBe("5");
      expect(request?.headers.title).toBe("Ring walk soon: Alex North vs Jordan South");
      expect(request?.headers.tags).toBe("rotating_light,bell");
      expect(request?.body).toContain("UK: DAZN");
      expect(request?.body).toContain("Sun 20 Dec, 3:16–4:20am GMT");
    } finally {
      await sink.close();
    }
  });
});
