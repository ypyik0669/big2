import { capOf, isPair, oddsOf, sideToCall, STEP, type GateMove, type GateState } from './gate.ts';

/** From so many cards in ten that go in, a gate is wide: hardly anything can go wrong, and the whole tin is risked. */
const WIDE = 0.8;
/** How much of the tin a gate is good for, by what one point risked brings on average. */
const SHARES: [worth: number, share: number][] = [
  [0.3, 0.5],
  [0.1, 0.3],
  [-0.1, 0.15],
];

/** Rounds to what may be risked now. */
const stakeOf = (points: number, cap: number) => Math.min(cap, Math.max(STEP, Math.round(points / STEP) * STEP));

/**
 * Plays for a computer-controlled seat: counts what has been seen, takes good gates, and is tempted by some that are not.
 * The surer the gate, the more it risks. Everything that is in the tin only on a wide one: a post costs twice as much.
 */
export function chooseGateMove(state: GateState, seat: number, random: () => number = Math.random): GateMove {
  const side = sideToCall(state);
  const { goal, post, outside, unseen } = oddsOf(state, side);
  const cap = capOf(state);
  const chance = goal / unseen;
  const shoot = (points: number): GateMove => {
    const stake = stakeOf(points, cap);
    return side ? { t: 'shoot', stake, side } : { t: 'shoot', stake };
  };

  const behind = Math.max(...state.points) - state.points[seat]!;
  const isLast = state.lap === state.laps && state.at === state.order.length - 1;
  if (isLast && behind > 0 && chance >= 0.3) return shoot(behind + STEP);

  if (chance >= WIDE) return shoot(cap);
  /** What one point risked brings on average. */
  const worth = (goal - outside - post * (isPair(state.gate!) ? 3 : 2)) / unseen;
  const share = SHARES.find(([least]) => worth > least)?.[1];
  // On a gate that is only good, no more than it holds: a miss must not put it in debt.
  if (share !== undefined) return shoot(Math.min(cap * share, Math.floor(state.points[seat]! / STEP) * STEP));
  if (chance >= 0.3 && random() < 0.45) return shoot(STEP);
  return { t: 'pass' };
}
