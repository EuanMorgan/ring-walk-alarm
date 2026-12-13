/**
 * Fight-clock used for ring-walk estimates.
 *
 * A round is 3 minutes with a 1 minute rest, and 5 minutes between the final
 * bell and the next walkout. Co-main round 9 of 12 therefore leaves
 * 4×3 + 3×1 + 5 = 20 minutes, which is the "est. walk ~20m" line.
 * The wake-up fires at <= 15 minutes, or as soon as the co-main is over.
 */
export const ROUND_MINUTES = 3;
export const REST_MINUTES = 1;
export const INTER_BOUT_MINUTES = 5;
export const WAKE_LEAD_MINUTES = 15;

export function distanceMinutes(rounds: number): number {
  const n = Math.max(0, Math.round(rounds));
  if (n === 0) return 0;
  return n * ROUND_MINUTES + (n - 1) * REST_MINUTES;
}

/** Earliest block: round-1 stoppage plus the gap before the next walk. */
export function minimumBoutBlock(): number {
  return ROUND_MINUTES + INTER_BOUT_MINUTES;
}

/** Distance fight plus the gap before the next walk. */
export function maximumBoutBlock(rounds: number): number {
  const n = Math.max(1, Math.round(rounds));
  return distanceMinutes(n) + INTER_BOUT_MINUTES;
}
