import type { FightCard } from "./types.js";

/** Fictional card. Never presented as a real Boxerbook listing. */
export const SIMULATOR_CARD: FightCard = {
  id: "simulator:night-card",
  source: "simulator",
  eventTitle: "Fight-Night Simulator",
  mainEvent: "Alex North vs Jordan South",
  titleText: "Simulated main event",
  date: "simulator",
  city: null,
  venue: null,
  country: null,
  startUtc: null,
  ukBroadcasters: [],
  bouts: [
    {
      id: "sim-under",
      fighters: "Sam Keel vs Mo Harris",
      role: "undercard",
      scheduledRounds: 4,
      roundsListed: true,
      division: null,
      titleText: null,
    },
    {
      id: "sim-comain",
      fighters: "Rae Quinn vs Luis Ortega",
      role: "co-main",
      scheduledRounds: 12,
      roundsListed: true,
      division: null,
      titleText: null,
    },
    {
      id: "sim-main",
      fighters: "Alex North vs Jordan South",
      role: "main",
      scheduledRounds: 12,
      roundsListed: true,
      division: null,
      titleText: null,
    },
  ],
  ringWalk: null,
  boxerbookUrl: null,
};

export const SIMULATOR_CARD_ID = SIMULATOR_CARD.id;
