import { fileURLToPath } from "node:url";
import path from "node:path";
import { deliverNtfy, fetchBoxerbookSchedule } from "@ringwalk/shared";
import { createHttpServer } from "./http.js";
import { createMonitor } from "./monitor.js";
import { openStore } from "./store.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// src/index.ts and dist/index.js both sit three levels below the repo root.
const repoRoot = path.resolve(here, "../../..");

const storePath = process.env.STORE_PATH
  ? path.resolve(process.env.STORE_PATH)
  : path.join(repoRoot, "data", "store.json");
const webDist = process.env.WEB_DIST
  ? path.resolve(process.env.WEB_DIST)
  : path.join(repoRoot, "apps", "web", "dist");
const scheduleUrl = process.env.BOXERBOOK_SCHEDULE_URL ?? "https://boxerbook.com/v1/schedule?when=30d";
const port = Number(process.env.PORT ?? 8787);
const intervalMs = Number(process.env.MONITOR_MS ?? 10_000);

const store = openStore(storePath, {
  ntfyBaseUrl: process.env.NTFY_BASE_URL?.trim() || "https://ntfy.sh",
  ntfyTopic: process.env.NTFY_TOPIC?.trim() || "",
});

const monitor = createMonitor({
  store,
  loadSchedule: () => fetchBoxerbookSchedule(scheduleUrl),
  deliver: deliverNtfy,
});

const server = createHttpServer(monitor, webDist);
server.listen(port, "0.0.0.0", () => {
  console.log(`Ring-Walk Alarm listening on http://127.0.0.1:${port}`);
});

const timer = setInterval(() => {
  void monitor.tick().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "monitor tick failed";
    console.error(message);
  });
}, intervalMs);
timer.unref?.();
