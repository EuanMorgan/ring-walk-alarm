import {
  SIMULATOR_CARD,
  SIMULATOR_CARD_ID,
  advanceRound,
  finishCoMain,
  initialBouts,
  type BoutState,
  type LiveSignal,
  type LiveSignalProvider,
} from "@ringwalk/shared";
import type { Store } from "./store.js";

export class SimulatorProvider implements LiveSignalProvider {
  readonly id = "simulator";

  constructor(private readonly store: Store) {}

  getSignal(cardId: string): LiveSignal | null {
    if (cardId !== SIMULATOR_CARD_ID) return null;
    return {
      cardId,
      bouts: this.current(),
      updatedAt: new Date().toISOString(),
    };
  }

  advance(): BoutState[] {
    const next = advanceRound(this.current());
    this.store.saveSimulatorBouts(next);
    return next;
  }

  knockOut(): BoutState[] {
    const next = finishCoMain(this.current(), "ko");
    this.store.saveSimulatorBouts(next);
    return next;
  }

  reset(): void {
    this.store.saveSimulatorBouts(null);
    this.store.clearFired(SIMULATOR_CARD_ID);
  }

  private current(): BoutState[] {
    return this.store.simulatorBouts() ?? initialBouts(SIMULATOR_CARD.bouts);
  }
}
