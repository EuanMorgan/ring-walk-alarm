import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { HttpError, type Monitor } from "./monitor.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 100_000) throw new HttpError(413, "Body too large.");
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "Invalid JSON.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inside(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep);
}

async function serveStatic(res: ServerResponse, webDist: string, urlPath: string): Promise<boolean> {
  if (!existsSync(webDist)) return false;
  const decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  let file = path.resolve(webDist, relative);
  if (!inside(webDist, file)) {
    sendJson(res, 400, { error: "Bad path." });
    return true;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    file = path.join(webDist, "index.html");
  }
  if (!existsSync(file)) return false;
  const ext = path.extname(file);
  const cache = ext === ".html" ? "no-cache" : file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, {
    "content-type": TYPES[ext] ?? "application/octet-stream",
    "cache-control": cache,
  });
  await pipeline(createReadStream(file), res);
  return true;
}

export function createHttpServer(monitor: Monitor, webDist: string) {
  return createServer((req, res) => {
    void handle(req, res, monitor, webDist);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, monitor: Monitor, webDist: string): Promise<void> {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;

  try {
    if (method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "GET" && pathname === "/api/bootstrap") {
      sendJson(res, 200, await monitor.bootstrap(url.searchParams.get("refresh") === "1"));
      return;
    }
    if (method === "POST" && pathname === "/api/schedule/refresh") {
      sendJson(res, 200, await monitor.bootstrap(true));
      return;
    }
    if (method === "POST" && pathname === "/api/settings") {
      const body = await readJson(req);
      if (!isRecord(body) || typeof body.ntfyBaseUrl !== "string" || typeof body.ntfyTopic !== "string") {
        throw new HttpError(400, "Expected { ntfyBaseUrl, ntfyTopic }.");
      }
      sendJson(res, 200, { ...(await monitor.saveSettings(body.ntfyBaseUrl, body.ntfyTopic)), notice: "ntfy settings saved." });
      return;
    }
    if (method === "POST" && pathname === "/api/alerts/test") {
      const message = await monitor.sendTest();
      sendJson(res, 200, { ...(await monitor.bootstrap()), notice: message });
      return;
    }
    if (method === "POST" && pathname === "/api/simulator/advance") {
      sendJson(res, 200, await monitor.advanceSimulator());
      return;
    }
    if (method === "POST" && pathname === "/api/simulator/ko") {
      sendJson(res, 200, await monitor.knockOutCoMain());
      return;
    }
    if (method === "POST" && pathname === "/api/simulator/reset") {
      sendJson(res, 200, { ...(await monitor.resetSimulator()), notice: "Simulator reset. If the alarm is still on, the next ending sends another wake-up." });
      return;
    }
    if (method === "POST" && pathname.startsWith("/api/alarms/")) {
      const cardId = decodeURIComponent(pathname.slice("/api/alarms/".length));
      const body = await readJson(req);
      if (!isRecord(body) || typeof body.armed !== "boolean") {
        throw new HttpError(400, "Expected { armed: boolean }.");
      }
      const state = await monitor.setAlarm(cardId, body.armed);
      const notice = body.armed ? "Alarm armed. We'll send one wake-up for this main event." : "Alarm cancelled.";
      sendJson(res, 200, { ...state, notice });
      return;
    }
    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { error: "Not found." });
      return;
    }
    if (method === "GET" || method === "HEAD") {
      const served = await serveStatic(res, webDist, pathname);
      if (served) return;
    }
    sendJson(res, 404, { error: "Not found. Start the web app or run the production build." });
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof HttpError) {
      sendJson(res, error.status, { error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : "Request failed.";
    const status = /topic|ntfy server|http/i.test(message) ? 400 : 502;
    sendJson(res, status, { error: message });
  }
}
