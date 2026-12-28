/** What everybody had before all this happened, worked out from what they have now. Nothing here draws. */
import { STEP } from '../../games/gate/gate.ts';

/** What the games say about points. Each uses some of these. */
interface Moved {
  type: string;
  seat?: number;
  from?: number | null;
  to?: number;
  points?: number;
  change?: number;
  changes?: readonly number[];
  result?: { changes?: readonly number[] };
}

/** `events`: what has happened, in any game. `after`: what every seat has now. */
export function pointsBefore(events: readonly unknown[], after: readonly number[]): number[] {
  const points = [...after];
  for (const { type, seat, from, to, points: moved = 0, change, changes, result } of events as readonly Moved[]) {
    // Card games pay one by one, and then say once more what it came to: that must not count twice.
    const all = type === 'pay' || type === 'points' ? changes : type === 'end' ? result?.changes : undefined;
    if (all) all.forEach((by, i) => (points[i]! -= by));
    // Everybody puts the same into the tin.
    else if (type === 'fill') points.forEach((_, i) => (points[i]! += STEP));
    else if (change !== undefined && seat !== undefined) points[seat]! -= change;
    else if (type === 'pay') {
      if (typeof to === 'number') points[to]! -= moved;
      if (typeof from === 'number') points[from]! += moved;
    } else if (seat !== undefined && (type === 'put' || type === 'back')) points[seat]! += type === 'put' ? moved : -moved;
  }
  return points;
}
/** In-Between: what lay in the tin. Whatever somebody won came out of it, and whatever they lost went in. */
export const tinBefore = (events: readonly unknown[], after: number, seats: number): number =>
  (events as readonly Moved[]).reduce((pot, { type, change = 0 }) => (type === 'fill' ? pot - STEP * seats : type === 'shot' ? pot + change : pot), after);
