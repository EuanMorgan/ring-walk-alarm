import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BoutState } from "@ringwalk/shared";

export interface AlarmSettings {
  ntfyBaseUrl: string;
  ntfyTopic: string;
}

export interface FiredRecord {
  status: "claimed" | "sent";
  at: string;
  title: string;
}

interface FileShape {
  version: 1;
  settings: AlarmSettings;
  alarms: Record<string, { armed: boolean; updatedAt: string }>;
  fired: Record<string, FiredRecord>;
  simulatorBouts: BoutState[] | null;
}

export interface Store {
  path: string;
  settings(): AlarmSettings;
  saveSettings(settings: AlarmSettings): void;
  isArmed(cardId: string): boolean;
  setArmed(cardId: string, armed: boolean): void;
  armedIds(): string[];
  fired(cardId: string): FiredRecord | null;
  claim(cardId: string, title: string): void;
  markSent(cardId: string): void;
  clearFired(cardId: string): void;
  simulatorBouts(): BoutState[] | null;
  saveSimulatorBouts(bouts: BoutState[] | null): void;
}

const DEFAULT_SETTINGS: AlarmSettings = {
  ntfyBaseUrl: "https://ntfy.sh",
  ntfyTopic: "",
};

function emptyFile(settings: AlarmSettings): FileShape {
  return {
    version: 1,
    settings,
    alarms: {},
    fired: {},
    simulatorBouts: null,
  };
}

function isBoutState(value: unknown): value is BoutState {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Partial<BoutState>;
  return typeof row.id === "string"
    && (row.role === "undercard" || row.role === "co-main" || row.role === "main")
    && typeof row.fighters === "string"
    && typeof row.scheduledRounds === "number"
    && (row.phase === "pending" || row.phase === "active" || row.phase === "finished")
    && typeof row.currentRound === "number";
}

function readShape(file: string, seed: AlarmSettings): FileShape {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
    if (code === "ENOENT") return emptyFile(seed);
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Alarm store at ${file} is not valid JSON. Refusing to overwrite it.`);
  }
  if (typeof parsed !== "object" || parsed === null || (parsed as { version?: unknown }).version !== 1) {
    throw new Error(`Alarm store at ${file} is an unknown version. Refusing to overwrite it.`);
  }
  const data = parsed as Partial<FileShape>;
  const settings = data.settings;
  const base = typeof settings?.ntfyBaseUrl === "string" ? settings.ntfyBaseUrl : seed.ntfyBaseUrl;
  const topic = typeof settings?.ntfyTopic === "string" ? settings.ntfyTopic : seed.ntfyTopic;
  const simulatorBouts = Array.isArray(data.simulatorBouts) && data.simulatorBouts.every(isBoutState)
    ? data.simulatorBouts
    : null;
  return {
    version: 1,
    settings: { ntfyBaseUrl: base, ntfyTopic: topic },
    alarms: data.alarms && typeof data.alarms === "object" ? data.alarms : {},
    fired: data.fired && typeof data.fired === "object" ? data.fired : {},
    simulatorBouts,
  };
}

export function openStore(file: string, seed: AlarmSettings = DEFAULT_SETTINGS): Store {
  const data = readShape(file, seed);

  const flush = () => {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, file);
  };

  if (!existsSync(file)) flush();

  return {
    path: file,
    settings: () => ({ ...data.settings }),
    saveSettings: (settings) => {
      data.settings = { ...settings };
      flush();
    },
    isArmed: (cardId) => data.alarms[cardId]?.armed === true,
    setArmed: (cardId, armed) => {
      data.alarms[cardId] = { armed, updatedAt: new Date().toISOString() };
      flush();
    },
    armedIds: () => Object.entries(data.alarms).filter(([, row]) => row.armed).map(([id]) => id),
    fired: (cardId) => {
      const row = data.fired[cardId];
      return row ? { ...row } : null;
    },
    claim: (cardId, title) => {
      if (data.fired[cardId]) return;
      data.fired[cardId] = { status: "claimed", at: new Date().toISOString(), title };
      flush();
    },
    markSent: (cardId) => {
      const row = data.fired[cardId];
      if (!row) return;
      row.status = "sent";
      flush();
    },
    clearFired: (cardId) => {
      delete data.fired[cardId];
      flush();
    },
    simulatorBouts: () => data.simulatorBouts ? data.simulatorBouts.map((bout) => ({ ...bout })) : null,
    saveSimulatorBouts: (bouts) => {
      data.simulatorBouts = bouts ? bouts.map((bout) => ({ ...bout })) : null;
      flush();
    },
  };
}
