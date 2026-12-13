import {
  SIMULATOR_CARD,
  buildTestAlert,
  buildWakeAlert,
  compareCards,
  isCurrentCard,
  formatLondonInstant,
  normalizeSettings,
  projectProgress,
  shouldDispatchAlert,
  type BootstrapResponse,
  type FightCard,
  type LiveSignalProvider,
  type NtfyAlert,
  type PublicCard,
  type ScheduleLoad,
} from "@ringwalk/shared";
import { SimulatorProvider } from "./simulator.js";
import type { Store } from "./store.js";

export interface MonitorDeps {
  store: Store;
  loadSchedule: () => Promise<ScheduleLoad>;
  deliver: (alert: NtfyAlert) => Promise<void>;
  providers?: LiveSignalProvider[];
  now?: () => Date;
}

export interface Monitor {
  tick(): Promise<string[]>;
  bootstrap(force?: boolean): Promise<BootstrapResponse>;
  setAlarm(cardId: string, armed: boolean): Promise<BootstrapResponse>;
  advanceSimulator(): Promise<BootstrapResponse>;
  knockOutCoMain(): Promise<BootstrapResponse>;
  resetSimulator(): Promise<BootstrapResponse>;
  saveSettings(baseUrl: string, topic: string): Promise<BootstrapResponse>;
  sendTest(): Promise<string>;
}

interface CacheEntry {
  load: ScheduleLoad;
  expires: number;
}

export function createMonitor(deps: MonitorDeps): Monitor {
  const simulator = new SimulatorProvider(deps.store);
  const providers: LiveSignalProvider[] = [simulator, ...(deps.providers ?? [])];
  let cache: CacheEntry | null = null;
  let alarmError: string | null = null;

  const now = () => (deps.now ? deps.now() : new Date());

  async function schedule(force = false): Promise<ScheduleLoad> {
    const clock = now().getTime();
    if (!force && cache && cache.expires > clock) return cache.load;
    const load = await deps.loadSchedule();
    const ttl = load.ok ? 15 * 60_000 : 30_000;
    cache = { load, expires: clock + ttl };
    return load;
  }

  function signalFor(cardId: string) {
    for (const provider of providers) {
      const signal = provider.getSignal(cardId);
      if (signal) return signal;
    }
    return null;
  }

  function present(card: FightCard): PublicCard {
    const signal = signalFor(card.id);
    const fired = deps.store.fired(card.id);
    return {
      ...card,
      armed: deps.store.isArmed(card.id),
      live: signal ? projectProgress(signal.bouts) : null,
      firedAt: fired?.at ?? null,
    };
  }

  async function view(force = false): Promise<{ load: ScheduleLoad; real: FightCard[]; cards: FightCard[] }> {
    const load = await schedule(force);
    const real = load.cards.filter((card) => isCurrentCard(card, now())).sort(compareCards);
    return { load, real, cards: [SIMULATOR_CARD, ...real] };
  }

  async function bootstrap(force = false): Promise<BootstrapResponse> {
    const { load, real, cards } = await view(force);
    const settings = deps.store.settings();
    let asOfLabel: string | null = null;
    if (load.asOf) {
      const parsed = new Date(load.asOf);
      if (!Number.isNaN(parsed.getTime())) asOfLabel = formatLondonInstant(parsed);
    }
    return {
      cards: cards.map((card) => present(card)),
      schedule: {
        ok: load.ok,
        error: load.error,
        empty: load.ok && real.length === 0,
        truncated: load.truncated,
        attribution: load.attribution,
        asOf: load.asOf,
        asOfLabel,
        from: load.from,
        to: load.to,
      },
      settings,
      alarmError,
    };
  }

  async function tick(): Promise<string[]> {
    const { cards } = await view();
    const sent: string[] = [];
    let failure: string | null = null;
    for (const cardId of deps.store.armedIds()) {
      const card = cards.find((item) => item.id === cardId);
      if (!card) continue;
      const signal = signalFor(card.id);
      if (!signal) continue;
      const snapshot = projectProgress(signal.bouts);
      if (!shouldDispatchAlert({
        armed: true,
        alreadyFired: deps.store.fired(card.id) !== null,
        snapshot,
      })) continue;

      let alert: NtfyAlert;
      try {
        const settings = deps.store.settings();
        alert = buildWakeAlert({
          baseUrl: settings.ntfyBaseUrl,
          topic: settings.ntfyTopic,
          card,
          snapshot,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not build the alert.";
        failure = message;
        console.error(`Wake-up not sent for ${card.id}: ${message}`);
        continue;
      }

      // Persist the claim before the request so a restart cannot send a second alert.
      deps.store.claim(card.id, alert.title);
      try {
        await deps.deliver(alert);
        deps.store.markSent(card.id);
        sent.push(card.id);
        console.log(`Wake-up sent for ${card.mainEvent}.`);
      } catch (error) {
        deps.store.clearFired(card.id);
        const message = error instanceof Error ? error.message : "ntfy request failed.";
        failure = message;
        console.error(`Wake-up failed for ${card.id}: ${message}`);
      }
    }
    alarmError = failure;
    return sent;
  }

  return {
    tick,
    bootstrap,
    async setAlarm(cardId, armed) {
      const { cards } = await view();
      if (!cards.some((card) => card.id === cardId)) {
        throw new HttpError(404, "That card is not on the schedule.");
      }
      deps.store.setArmed(cardId, armed);
      if (armed) await tick();
      return bootstrap();
    },
    async advanceSimulator() {
      simulator.advance();
      await tick();
      return bootstrap();
    },
    async knockOutCoMain() {
      simulator.knockOut();
      await tick();
      return bootstrap();
    },
    async resetSimulator() {
      simulator.reset();
      return bootstrap();
    },
    async saveSettings(baseUrl, topic) {
      try {
        deps.store.saveSettings(normalizeSettings(baseUrl, topic));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid settings.";
        throw new HttpError(400, message);
      }
      return bootstrap();
    },
    async sendTest() {
      const settings = deps.store.settings();
      let alert: NtfyAlert;
      try {
        alert = buildTestAlert(settings.ntfyBaseUrl, settings.ntfyTopic);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid settings.";
        throw new HttpError(400, message);
      }
      try {
        await deps.deliver(alert);
      } catch (error) {
        const message = error instanceof Error ? error.message : "ntfy request failed.";
        throw new HttpError(502, message);
      }
      return `Sent a Priority 5 test to topic ${settings.ntfyTopic}.`;
    },
  };
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}
