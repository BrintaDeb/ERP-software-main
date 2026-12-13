export type CounterDirection = 'up' | 'down' | 'none';

export interface CounterDeltaState {
  delta: number;
  direction: CounterDirection;
  formattedDelta: string | null;
}

/**
 * Pure helper calculating the directional change and Indian-formatted delta badge
 * when a billing total or folio balance updates.
 */
export function computeCounterDelta(
  previous: number,
  next: number,
  formatFn: (amount: number) => string
): CounterDeltaState {
  const prevRounded = Math.round(Number.isFinite(previous) ? previous : 0);
  const nextRounded = Math.round(Number.isFinite(next) ? next : 0);
  const delta = nextRounded - prevRounded;

  if (delta === 0) {
    return { delta: 0, direction: 'none', formattedDelta: null };
  }

  const direction: CounterDirection = delta > 0 ? 'up' : 'down';
  const sign = delta > 0 ? '+' : '-';
  return {
    delta,
    direction,
    formattedDelta: `${sign}${formatFn(Math.abs(delta))}`,
  };
}

/**
 * Computes responsive spring parameters scaled lightly to the magnitude of change
 * so small POS increments feel crisp (<= 220ms) and large folio settlements glide smoothly.
 */
export function getBillingSpringConfig(deltaMagnitude: number): {
  stiffness: number;
  damping: number;
  mass: number;
} {
  const abs = Math.abs(Number.isFinite(deltaMagnitude) ? deltaMagnitude : 0);
  if (abs >= 15000) {
    return { stiffness: 190, damping: 26, mass: 0.9 };
  }
  if (abs >= 2000) {
    return { stiffness: 230, damping: 27, mass: 0.8 };
  }
  return { stiffness: 280, damping: 28, mass: 0.65 };
}
