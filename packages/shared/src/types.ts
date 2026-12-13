export type CardSource = "boxerbook" | "simulator";

export type BoutRole = "undercard" | "co-main" | "main";

export type FinishMethod = "ko" | "tko" | "distance";

export interface UkBroadcaster {
  platform: string;
  region: string;
  url: string | null;
}

export interface CardBout {
  id: string;
  fighters: string;
  role: BoutRole;
  scheduledRounds: number;
  /** False when Boxerbook omitted scheduled_rounds and a default was used. */
  roundsListed: boolean;
  division: string | null;
  titleText: string | null;
}

export interface RingWalkWindow {
  earliestUtc: string;
  latestUtc: string;
  /** Europe/London label, e.g. "Sun 20 Dec, 3:16–4:20am GMT". */
  label: string;
  zone: string;
}

export interface FightCard {
  id: string;
  source: CardSource;
  eventTitle: string;
  mainEvent: string;
  titleText: string | null;
  date: string;
  city: string | null;
  venue: string | null;
  country: string | null;
  startUtc: string | null;
  ukBroadcasters: UkBroadcaster[];
  /** Fight order: undercard, then co-main, then main event. */
  bouts: CardBout[];
  ringWalk: RingWalkWindow | null;
  boxerbookUrl: string | null;
}

export interface Attribution {
  source: string;
  license: string;
  terms: string | null;
  url: string;
}

export interface ScheduleLoad {
  ok: boolean;
  error: string | null;
  cards: FightCard[];
  attribution: Attribution | null;
  asOf: string | null;
  from: string | null;
  to: string | null;
  empty: boolean;
  truncated: boolean;
}

export interface BoutState {
  id: string;
  role: BoutRole;
  fighters: string;
  scheduledRounds: number;
  phase: "pending" | "active" | "finished";
  currentRound: number;
  finishMethod?: FinishMethod;
  finishedInRound?: number;
}

export interface ProgressionSnapshot {
  inProgress: boolean;
  mainStarted: boolean;
  coMainFinished: boolean;
  coMainFinishMethod: FinishMethod | null;
  coMainFinishedInRound: number | null;
  activeRole: BoutRole | null;
  activeFighters: string | null;
  activeRound: number | null;
  activeScheduledRounds: number | null;
  /** Fight-clock minutes until the main-event ring walk. Null once the main has started. */
  minutesUntilWalk: number | null;
  wakeDue: boolean;
  statusLine: string;
}

export interface LiveSignal {
  cardId: string;
  bouts: BoutState[];
  updatedAt: string;
}

export interface LiveSignalProvider {
  readonly id: string;
  getSignal(cardId: string): LiveSignal | null;
}

export interface NtfyAlert {
  url: string;
  priority: "5";
  title: string;
  tags: string;
  body: string;
}

export interface PublicCard extends FightCard {
  armed: boolean;
  live: ProgressionSnapshot | null;
  firedAt: string | null;
}

export interface BootstrapResponse {
  cards: PublicCard[];
  schedule: {
    ok: boolean;
    error: string | null;
    empty: boolean;
    truncated: boolean;
    attribution: Attribution | null;
    asOf: string | null;
    asOfLabel: string | null;
    from: string | null;
    to: string | null;
  };
  settings: {
    ntfyBaseUrl: string;
    ntfyTopic: string;
  };
  /** Set when an armed card was due and the wake-up could not be sent. */
  alarmError: string | null;
}
